from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from collections import deque

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from firebase_admin import exceptions as firebase_exceptions
from fastapi import FastAPI
from fastapi import Depends, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from openai import OpenAIError
from pydantic import BaseModel, Field

from engine import RULES, evaluate
from extract import parse


MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_MESSAGE_CHARS = 4000
CHAT_RATE_LIMIT = 10
CHAT_RATE_WINDOW_SECONDS = 60
VOICE_RATE_LIMIT = 5
VOICE_RATE_WINDOW_SECONDS = 60
CHAT_DAILY_LIMIT = 30
CHAT_DAILY_WINDOW_SECONDS = 24 * 60 * 60
VOICE_DAILY_LIMIT = 15
VOICE_DAILY_WINDOW_SECONDS = 24 * 60 * 60
TRANSCRIPTION_PROMPT = (
    "Indian accent, Hindi and Hinglish business speech. Output Roman Hinglish "
    "only, with Hindi words written in English letters. Use these business "
    "words when relevant: Udyam, MSME, turnover, investment, lakh, crore, "
    "proprietorship, partnership, GST, kirana."
)

SUPPORTED_AUDIO_FORMATS = {
    "audio/webm": "webm",
    "audio/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/mpeg": "mp3",
    "video/webm": "webm",
    "video/mp4": "mp4",
}


class RateLimiter:
    def __init__(self) -> None:
        self._timestamps: dict[str, deque[float]] = {}
        self._lock = threading.Lock()
        self._last_cleanup = 0.0

    def check(self, key: str, limit: int, window_seconds: int) -> bool:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if now - self._last_cleanup >= window_seconds:
                for key, timestamps in list(self._timestamps.items()):
                    while timestamps and timestamps[0] <= cutoff:
                        timestamps.popleft()
                    if not timestamps:
                        del self._timestamps[key]
                self._last_cleanup = now
            timestamps = self._timestamps.setdefault(key, deque())
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if len(timestamps) >= limit:
                return False
            timestamps.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._timestamps.clear()


CHAT_RATE_LIMITER = RateLimiter()
VOICE_RATE_LIMITER = RateLimiter()
CHAT_DAILY_LIMITER = RateLimiter()
VOICE_DAILY_LIMITER = RateLimiter()


def create_app(
    environment: str | None = None,
    frontend_origin: str | None = None,
) -> FastAPI:
    environment = (
        environment
        if environment is not None
        else os.getenv("ENVIRONMENT", "")
    ).strip().lower()
    frontend_origin = (
        frontend_origin
        if frontend_origin is not None
        else os.getenv("FRONTEND_URL", "")
    ).strip().rstrip("/")
    production = environment == "production"
    application = FastAPI(
        title="Bizora deterministic guidance API",
        docs_url=None if production else "/docs",
        redoc_url=None if production else "/redoc",
        openapi_url=None if production else "/openapi.json",
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[frontend_origin] if frontend_origin else [],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    return application


app = create_app()


def initialize_firebase() -> None:
    try:
        firebase_admin.get_app()
        return
    except ValueError:
        pass

    service_account_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if not service_account_json:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.")

    try:
        service_account = json.loads(service_account_json)
    except json.JSONDecodeError as caught:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON.") from caught

    firebase_admin.initialize_app(credentials.Certificate(service_account))


def verify_firebase_token(authorization: str = Header(default="")) -> dict:
    if not authorization:
        raise HTTPException(status_code=401, detail="Firebase ID token required.")

    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Bearer Firebase ID token required.")

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Firebase ID token is missing.")

    try:
        initialize_firebase()
    except (RuntimeError, ValueError, firebase_exceptions.FirebaseError):
        raise HTTPException(
            status_code=503,
            detail="Firebase authentication is unavailable.",
        ) from None

    try:
        decoded_token = firebase_auth.verify_id_token(token)
    except firebase_exceptions.FirebaseError:
        raise HTTPException(
            status_code=401,
            detail="Invalid Firebase ID token.",
        ) from None

    firebase_claims = decoded_token.get("firebase", {})
    if (
        firebase_claims.get("sign_in_provider") == "anonymous"
        or firebase_claims.get("sign_in_second_factor") == "anonymous"
    ):
        raise HTTPException(
            status_code=403,
            detail="Anonymous Firebase tokens are not allowed.",
        )

    return decoded_token


def _rate_limit_key(firebase_claims: dict) -> str:
    uid = firebase_claims.get("uid")
    if not isinstance(uid, str) or not uid:
        raise HTTPException(status_code=401, detail="Firebase ID token required.")
    return hashlib.sha256(uid.encode("utf-8")).hexdigest()


def _enforce_rate_limit(
    firebase_claims: dict,
    limiter: RateLimiter,
    limit: int,
    window_seconds: int,
    detail: str,
) -> None:
    if not limiter.check(
        _rate_limit_key(firebase_claims),
        limit,
        window_seconds,
    ):
        raise HTTPException(
            status_code=429,
            detail=detail,
        )


def enforce_chat_rate_limit(
    firebase_claims: dict = Depends(verify_firebase_token),
) -> None:
    _enforce_rate_limit(
        firebase_claims,
        CHAT_RATE_LIMITER,
        CHAT_RATE_LIMIT,
        CHAT_RATE_WINDOW_SECONDS,
        "Abhi bahut chat requests ho gayi. Thoda baad mein try karein.",
    )
    _enforce_rate_limit(
        firebase_claims,
        CHAT_DAILY_LIMITER,
        CHAT_DAILY_LIMIT,
        CHAT_DAILY_WINDOW_SECONDS,
        "Aaj ki chat limit khatam ho gayi. Kal phir try karein.",
    )


def enforce_voice_rate_limit(
    firebase_claims: dict = Depends(verify_firebase_token),
) -> None:
    _enforce_rate_limit(
        firebase_claims,
        VOICE_RATE_LIMITER,
        VOICE_RATE_LIMIT,
        VOICE_RATE_WINDOW_SECONDS,
        "Abhi bahut voice requests ho gayi. Thoda baad mein try karein.",
    )
    _enforce_rate_limit(
        firebase_claims,
        VOICE_DAILY_LIMITER,
        VOICE_DAILY_LIMIT,
        VOICE_DAILY_WINDOW_SECONDS,
        "Aaj ki voice limit khatam ho gayi. Kal phir try karein.",
    )


class ParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    current_facts: dict = Field(default_factory=dict)


class EvaluateRequest(BaseModel):
    facts: dict


class ChatRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    current_facts: dict = Field(default_factory=dict)
    provided_facts: dict = Field(default_factory=dict)


@app.post("/api/parse")
def parse_endpoint(
    request: ParseRequest,
    _: dict = Depends(verify_firebase_token),
) -> dict:
    return parse(request.text, request.current_facts)


@app.post("/api/evaluate")
def evaluate_endpoint(
    request: EvaluateRequest,
    _: dict = Depends(verify_firebase_token),
) -> dict:
    return evaluate(request.facts)


@app.post("/api/transcribe")
async def transcribe_endpoint(
    file: UploadFile = File(...),
    _: None = Depends(enforce_voice_rate_limit),
) -> dict:
    received_content_type = file.content_type
    normalized_content_type = (
        received_content_type.split(";", 1)[0].strip().lower()
        if received_content_type
        else ""
    )
    recording_extension = SUPPORTED_AUDIO_FORMATS.get(normalized_content_type)
    if recording_extension is None:
        raise HTTPException(status_code=415, detail="Unsupported audio format.")

    try:
        audio = await file.read(MAX_AUDIO_BYTES + 1)
    finally:
        await file.close()

    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Audio file exceeds the 10 MB limit.",
        )
    if not audio:
        raise HTTPException(status_code=400, detail="Audio file is empty.")

    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="OPENAI_API_KEY is not configured on the FastAPI server.",
        )

    filename = f"recording.{recording_extension}"
    try:
        client = OpenAI(
            api_key=api_key,
            base_url="https://api.groq.com/openai/v1",
        )
        response = client.audio.transcriptions.create(
            model="whisper-large-v3",
            file=(filename, audio, normalized_content_type),
            prompt=TRANSCRIPTION_PROMPT,
            response_format="json",
            language="hi",
        )
    except OpenAIError:
        raise HTTPException(
            status_code=502,
            detail="Transcription request failed.",
        ) from None

    transcript = response.text.strip()
    if not transcript:
        raise HTTPException(
            status_code=502,
            detail="Transcription returned an empty result.",
        )

    return {"transcript": transcript}


@app.post("/api/chat")
def chat_endpoint(
    request: ChatRequest,
    _: None = Depends(enforce_chat_rate_limit),
) -> dict:
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="OPENAI_API_KEY is not configured on the FastAPI server.",
        )

    model = os.getenv("OPENAI_MODEL")
    if not model:
        raise HTTPException(
            status_code=503,
            detail="OPENAI_MODEL is not configured on the FastAPI server.",
        )

    facts = request.current_facts
    provided_facts = request.provided_facts
    deterministic_pack = evaluate(facts)
    gst_rules = json.dumps(
        RULES["gst_registration"],
        ensure_ascii=False,
        sort_keys=True,
    )

    try:
        client = OpenAI(
            api_key=api_key,
            base_url="https://api.groq.com/openai/v1",
        )
        response = client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are Bizora's friendly assistant. Always reply in Roman "
                        "script Hinglish: Hindi words written with English letters "
                        "(for example, 'aap', 'kaam', 'samajh'). Never use Devanagari "
                        "script. Never use gendered forms such as 'karta' or 'karti'; "
                        "use gender-neutral wording such as 'kar sakte hain'. Help "
                        "users understand business activity, organisation type, "
                        "investment, turnover and Udyam readiness. Only answer "
                        "business and Udyam-related questions. If a user asks "
                        "something outside this scope, politely say that you can "
                        "only help with business and Udyam questions, then offer "
                        "to help with one of those topics. Ask short, clear "
                        "follow-up questions. Never ask users to enter Aadhaar, "
                        "PAN or passwords. If they share such details, do not "
                        "repeat or process them; ask them to remove those details "
                        "and use only the required confirmation. Do not claim "
                        "official eligibility, approval or submission. Reply in "
                        "plain text only: no markdown tables, "
                        "no bold text, no headings, and no code formatting. Never "
                        "call a detail 'Provided' unless it appears in the facts "
                        "explicitly provided by the user. If a detail is absent, ask "
                        "for it instead of inventing it. Never calculate or infer "
                        "GST thresholds. Use only the deterministic pack and GST "
                        "rules context supplied below. Never calculate or infer "
                        "the MSME category or GST status; use the backend values "
                        "as authoritative. "
                        "When the user gives only a business name, do not guess "
                        "whether it is manufacturing or trading; ask which one "
                        "it is. "
                        "For special-category states and compulsory "
                        "registration cases, explain that they are separate and ask "
                        "for the required confirmation."
                    ),
                },
                {
                    "role": "system",
                    "content": f"Current facts (demo context): {facts}",
                },
                {
                    "role": "system",
                    "content": f"Facts explicitly provided by user: {provided_facts}",
                },
                {
                    "role": "system",
                    "content": f"GST rules context: {gst_rules}",
                },
                {
                    "role": "system",
                    "content": f"Deterministic backend pack: {deterministic_pack}",
                },
                {
                    "role": "user",
                    "content": request.text,
                },
            ],
        )
    except OpenAIError:
        raise HTTPException(
            status_code=502,
            detail="LLM request failed.",
        ) from None

    if not response.choices:
        raise HTTPException(
            status_code=502,
            detail="LLM returned no choices.",
        )

    reply = response.choices[0].message.content
    if not reply:
        raise HTTPException(
            status_code=502,
            detail="LLM returned an empty response.",
        )

    return {"reply": reply}
