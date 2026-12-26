from __future__ import annotations

import json
import logging
import os

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from fastapi import FastAPI
from fastapi import Depends, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from openai import OpenAIError
from pydantic import BaseModel, Field

from engine import RULES, evaluate
from extract import parse


app = FastAPI(title="Bizora deterministic guidance API")
logger = logging.getLogger(__name__)

frontend_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
cors_origins = [frontend_url] if frontend_url else []

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_AUDIO_BYTES = 10 * 1024 * 1024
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
        return {}

    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Bearer Firebase ID token required.")

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Firebase ID token is missing.")

    try:
        initialize_firebase()
    except RuntimeError as caught:
        raise HTTPException(status_code=503, detail=str(caught)) from caught

    try:
        decoded_token = firebase_auth.verify_id_token(token)
    except (
        firebase_auth.InvalidIdTokenError,
        firebase_auth.ExpiredIdTokenError,
        firebase_auth.RevokedIdTokenError,
    ) as caught:
        raise HTTPException(status_code=401, detail="Invalid Firebase ID token.") from caught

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


class ParseRequest(BaseModel):
    text: str
    current_facts: dict = Field(default_factory=dict)


class EvaluateRequest(BaseModel):
    facts: dict


class ChatRequest(BaseModel):
    text: str
    current_facts: dict = Field(default_factory=dict)
    provided_facts: dict = Field(default_factory=dict)


@app.post("/api/parse")
def parse_endpoint(
    request: ParseRequest,
) -> dict:
    return parse(request.text, request.current_facts)


@app.post("/api/evaluate")
def evaluate_endpoint(
    request: EvaluateRequest,
) -> dict:
    return evaluate(request.facts)


@app.post("/api/transcribe")
async def transcribe_endpoint(
    file: UploadFile = File(...),
    _: dict = Depends(verify_firebase_token),
) -> dict:
    received_content_type = file.content_type
    normalized_content_type = (
        received_content_type.split(";", 1)[0].strip().lower()
        if received_content_type
        else ""
    )
    recording_extension = SUPPORTED_AUDIO_FORMATS.get(normalized_content_type)
    if recording_extension is None:
        logger.warning(
            "Unsupported audio format: received content-type %r",
            received_content_type,
        )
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
    except OpenAIError as caught:
        raise HTTPException(
            status_code=502,
            detail=f"Transcription request failed: {caught}",
        ) from caught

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
                        "GST thresholds. Use only the GST rules context supplied "
                        "below. For special-category states and compulsory "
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
                    "role": "user",
                    "content": request.text,
                },
            ],
        )
    except OpenAIError as caught:
        raise HTTPException(
            status_code=502,
            detail=f"LLM request failed: {caught}",
        ) from caught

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
