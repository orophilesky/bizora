from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


RULES_PATH = Path(__file__).with_name("rules.json")
RULES = json.loads(RULES_PATH.read_text(encoding="utf-8"))


def _number(value: Any) -> float | None:
    if value in (None, "", "unknown"):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < 0:
        return None
    return number


def _tier(investment: float | None, turnover: float | None) -> tuple[str, str]:
    limits = RULES["category_limits"]
    tiers = ["Micro", "Small", "Medium"]
    investment_tier = "Unresolved"
    turnover_tier = "Unresolved"

    if investment is not None:
        investment_tier = "Medium" if investment <= limits["Medium"]["investment_cr"] else "Out of MSME"
        if investment <= limits["Micro"]["investment_cr"]:
            investment_tier = "Micro"
        elif investment <= limits["Small"]["investment_cr"]:
            investment_tier = "Small"

    if turnover is not None:
        turnover_tier = "Medium" if turnover <= limits["Medium"]["turnover_cr"] else "Out of MSME"
        if turnover <= limits["Micro"]["turnover_cr"]:
            turnover_tier = "Micro"
        elif turnover <= limits["Small"]["turnover_cr"]:
            turnover_tier = "Small"

    if investment_tier == "Out of MSME" or turnover_tier == "Out of MSME":
        return "Out of MSME", "One or both values exceed the Medium limit"

    resolved = [tier for tier in (investment_tier, turnover_tier) if tier in tiers]
    if not resolved:
        return "Unresolved", "Investment and turnover need confirmation"
    rank = {"Micro": 0, "Small": 1, "Medium": 2}
    category = max(resolved, key=lambda tier: rank[tier])
    basis = "higher of investment and turnover tiers"
    return category, basis


def _gst_threshold(facts: dict[str, Any]) -> float | None:
    gst_rules = RULES["gst_registration"]
    if facts.get("state_category") == "special":
        return None

    supply_type = facts.get("supply_type", "goods")
    if supply_type == "services":
        return gst_rules["normal_states"]["services_lakh"] / 100
    if supply_type == "goods":
        return gst_rules["normal_states"]["goods_lakh"] / 100
    return None


def evaluate(facts: dict[str, Any]) -> dict[str, Any]:
    investment = _number(facts.get("investment_cr"))
    turnover = _number(facts.get("turnover_cr"))
    category, category_basis = _tier(investment, turnover)
    source = RULES["rule_source"]
    gst_source = RULES["gst_registration"]["rule_source"]

    requirements = []

    def requirement(
        key: str,
        label: str,
        status: str,
        reason: str,
        verified: bool = True,
        rule_source: str = source,
    ) -> None:
        requirements.append({
            "key": key,
            "label": label,
            "status": status,
            "reason": reason,
            "source": rule_source,
            "verified": verified,
        })

    requirement("organisation", "Organisation type", "Applicable" if facts.get("organisation_type") else "Unresolved",
                "Organisation type is needed for the Udyam form." if not facts.get("organisation_type") else "Organisation type supplied.")
    requirement("activity", "Business activity", "Applicable" if facts.get("activity") else "Unresolved",
                "Activity is needed to describe the enterprise." if not facts.get("activity") else "Activity supplied.")
    investment_unit = facts.get("investment_unit", "crore")
    turnover_unit = facts.get("turnover_unit", "crore")
    requirement("investment", "Investment basis", "Applicable" if investment is not None else "Unresolved",
                "Investment basis is unresolved." if investment is None else f"Investment supplied in {investment_unit}.")
    requirement("turnover", "Turnover basis", "Applicable" if turnover is not None else "Unresolved",
                "Turnover basis is unresolved." if turnover is None else f"Turnover supplied in {turnover_unit}.")

    gst_status = "Unresolved"
    gst_reason = "GSTIN status needs confirmation."
    gst_verified = bool(facts.get("gst_verified", False))
    gst_threshold = _gst_threshold(facts)
    if facts.get("gstin"):
        gst_status = "Applicable"
        gst_reason = "GSTIN supplied."
    elif facts.get("compulsory_registration"):
        gst_status = "Conditional"
        gst_reason = "Compulsory registration applies independently of the turnover threshold."
    elif facts.get("state_category") == "special":
        gst_status = "Unresolved"
        gst_reason = "Special-category state threshold needs state-specific confirmation."
    elif turnover is not None and gst_threshold is not None and turnover > gst_threshold:
        gst_status = "Conditional"
        gst_reason = "Turnover is above the GST threshold; confirm GSTIN."
    elif turnover is not None and gst_threshold is not None:
        gst_status = "Not applicable"
        gst_reason = "Turnover is below the GST threshold."
    requirement(
        "gst",
        "GSTIN",
        gst_status,
        gst_reason,
        gst_verified,
        gst_source,
    )

    pan_status = "Applicable" if facts.get("pan") else "Unresolved"
    requirement("pan", "PAN", pan_status, "PAN is missing." if not facts.get("pan") else "PAN supplied.", bool(facts.get("pan_verified", False)))
    aadhaar_status = "Applicable" if facts.get("aadhaar") else "Unresolved"
    requirement("aadhaar", "Aadhaar", aadhaar_status, "Aadhaar confirmation is missing." if not facts.get("aadhaar") else "Aadhaar confirmation supplied.", bool(facts.get("aadhaar_verified", False)))

    documents = []
    document_labels = RULES["documents"]
    for key, label in document_labels.items():
        present = bool(facts.get(key))
        status = "ready" if present else "missing"
        if key == "gstin" and gst_status == "Not applicable":
            status = "not-needed"
        document_source = gst_source if key == "gstin" else source
        documents.append({
            "key": key,
            "label": label,
            "status": status,
            "source": document_source,
        })

    escalation: list[dict[str, str]] = []
    if facts.get("already_registered"):
        escalation.append({
            "note": "Already registered: confirm whether this is a correction or a fresh application.",
            "source": source,
        })
    if turnover is not None and gst_threshold is not None and turnover > gst_threshold and not facts.get("gstin"):
        escalation.append({
            "note": "GST conflict: turnover exceeds the GST threshold but no GSTIN is present.",
            "source": gst_source,
        })
    if investment is None:
        escalation.append({
            "note": "Investment basis unclear: confirm the basis used for the amount.",
            "source": source,
        })
    if category == "Out of MSME":
        escalation.append({
            "note": "Out of MSME limits: a human should confirm the amounts and classification.",
            "source": source,
        })
    if category == "Unresolved":
        escalation.append({
            "note": "Category unresolved: confirm missing investment or turnover.",
            "source": source,
        })

    audit = [
        {"event": "facts_received", "source": "session", "rule": "No personal data persisted"},
        {"event": "category_classified", "value": category, "source": source, "rule": category_basis},
        {"event": "requirements_evaluated", "source": source, "rule": "Four-state labels"},
    ]

    return {
        "category": category,
        "category_basis": category_basis,
        "rule_source": source,
        "requirements": requirements,
        "documents": documents,
        "escalation": escalation,
        "mock_submission": {
            "status": "Draft only",
            "notice": "Guidance only. Not submitted to any government portal.",
            "category": category,
            "source": source,
        },
        "audit": audit,
    }
