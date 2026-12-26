from __future__ import annotations

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from engine import evaluate
from extract import parse


app = FastAPI(title="Bizora deterministic guidance API")

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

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


@app.post("/api/parse")
def parse_endpoint(request: ParseRequest) -> dict:
    return parse(request.text, request.current_facts)


@app.post("/api/evaluate")
def evaluate_endpoint(request: EvaluateRequest) -> dict:
    return evaluate(request.facts)
