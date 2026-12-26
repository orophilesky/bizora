from __future__ import annotations

import json
import os

from fastapi import FastAPI
from fastapi import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from openai import OpenAIError
from pydantic import BaseModel, Field

from engine import RULES, evaluate
from extract import parse


app = FastAPI(title="Bizora deterministic guidance API")

frontend_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
cors_origins = [frontend_url] if frontend_url else []

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
