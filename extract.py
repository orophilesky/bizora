from __future__ import annotations

import re
from typing import Any


def _cr(text: str, word: str) -> tuple[float | None, bool, str | None] | None:
    word_pattern = rf"(?:{word}|investement)" if word == "investment" else word
    pattern = (
        rf"(?:{word_pattern}|{word}s?)\s*(?:ka|ki|of)?\s*"
        rf"(?:is|hai|=|:|now|changed?\s+to|to)?\s*"
        rf"(?:is|hai|=|:)?\s*(\d+(?:\.\d+)?)\s*"
        rf"(crore|करोड़|lakh|lac|cr|लाख)s?"
    )
    match = re.search(pattern, text, re.IGNORECASE)
    if not match:
        amount_pattern = (
            rf"(?:{word_pattern}|{word}s?)\s*(?:ka|ki|of)?\s*"
            rf"(?:is|hai|=|:|now|changed?\s+to|to)?\s*"
            rf"(?:is|hai|=|:)?\s*(\d+(?:\.\d+)?)"
        )
        amount_match = re.search(amount_pattern, text, re.IGNORECASE)
        if not amount_match:
            return None
        return None, True, None

    amount = float(match.group(1))
    unit = match.group(2).lower()
    if unit in {"lakh", "lac", "लाख"}:
        return amount / 100, False, "lakh"
    return amount, False, "crore"


def parse(text: str, current_facts: dict[str, Any] | None = None) -> dict[str, Any]:
    facts = dict(current_facts or {})
    changes: dict[str, Any] = {}
    missing_units: list[str] = []
    lowered = text.lower()

    def set_fact(key: str, value: Any) -> None:
        if facts.get(key) != value:
            facts[key] = value
            changes[key] = value

    activity_match = re.search(
        r"(?:activity|kaam)\s*(?:is|hai|=|:)?\s*([a-z ]{3,40})",
        lowered,
    )
    if activity_match:
        set_fact("activity", activity_match.group(1).strip())

    org_match = re.search(
        r"(?:organisation(?:\s+type)?|org|firm|company|proprietor|partnership|llp)"
        r"\s*(?:is|hai|=|:|type)?\s*"
        r"(proprietorship|partnership|llp|private limited|company)",
        lowered,
    )
    if org_match:
        set_fact("organisation_type", org_match.group(1).title())
    elif "proprietor" in lowered:
        set_fact("organisation_type", "Proprietorship")

    if "special category state" in lowered:
        set_fact("state_category", "special")
    elif "normal state" in lowered:
        set_fact("state_category", "normal")

    if "compulsory registration" in lowered:
        set_fact("compulsory_registration", True)

    if re.search(r"\bservices?\b", lowered):
        set_fact("supply_type", "services")
    elif re.search(r"\bgoods?\b", lowered):
        set_fact("supply_type", "goods")

    investment = _cr(lowered, "investment")
    if investment is not None and investment[1]:
        missing_units.append("investment")
    elif investment is not None and investment[0] is not None:
        set_fact("investment_cr", investment[0])
        set_fact("investment_unit", investment[2])
    elif re.search(r"\binvestment\b.*(?:unclear|unknown|pata nahi|not sure)", lowered):
        set_fact("investment_cr", None)
    turnover = _cr(lowered, "turnover")
    if turnover is not None and turnover[1]:
        missing_units.append("turnover")
    elif turnover is not None and turnover[0] is not None:
        set_fact("turnover_cr", turnover[0])
        set_fact("turnover_unit", turnover[2])
    elif re.search(r"\bturnover\b.*(?:unclear|unknown|pata nahi|not sure)", lowered):
        set_fact("turnover_cr", None)

    missing_pan = bool(
        re.search(r"(?:no|missing|nahi|without)\s+pan\b", lowered)
        or re.search(r"\bpan\s+(?:missing|nahi)\b", lowered)
    )
    if missing_pan:
        set_fact("pan", None)
        set_fact("pan_verified", False)
    elif re.search(r"\bpan\b", lowered):
        set_fact("pan", "provided")
        set_fact("pan_verified", "confirm" not in lowered)

    missing_aadhaar = bool(
        re.search(r"(?:no|missing|nahi|without)\s+aadhaar\b", lowered)
        or re.search(r"\baadhaar\s+(?:missing|nahi)\b", lowered)
    )
    if missing_aadhaar:
        set_fact("aadhaar", None)
        set_fact("aadhaar_verified", False)
    elif re.search(r"\baadhaar\b", lowered):
        set_fact("aadhaar", "provided")
        set_fact("aadhaar_verified", "confirm" not in lowered)
    gst_present = bool(
        re.search(r"\bgstin\b", lowered)
        or re.search(r"\bgst\b\s*(?:is|hai|provided|present|available|has|=|:)", lowered)
    )
    gst_missing = bool(
        re.search(r"(?:no|without|missing)\s+gst(?:in)?\b", lowered)
        or re.search(r"\bgst(?:in)?\s+(?:missing|nahi)\b", lowered)
    )
    if gst_present or gst_missing:
        if gst_missing:
            set_fact("gstin", None)
            set_fact("gst_verified", False)
        else:
            set_fact("gstin", "provided")
            set_fact("gst_verified", True)

    if "already registered" in lowered or "pehle se registered" in lowered:
        set_fact("already_registered", True)
    if "not registered" in lowered:
        set_fact("already_registered", False)

    return {
        "facts": facts,
        "changes": changes,
        "missing_units": missing_units,
    }
