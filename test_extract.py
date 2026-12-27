from __future__ import annotations

import unittest

from engine import evaluate
from extract import parse


class ExtractUnitTests(unittest.TestCase):
    def test_lakh_and_lac_convert_to_crore(self) -> None:
        cases = [
            ("investment 5 lakh", "investment_cr", 0.05),
            ("turnover 30 lakh", "turnover_cr", 0.3),
            ("investment 30 lac", "investment_cr", 0.3),
            ("investment 5 लाख", "investment_cr", 0.05),
        ]
        for text, key, expected in cases:
            with self.subTest(text=text):
                result = parse(text)
                self.assertEqual(result["facts"][key], expected)
                unit_key = "investment_unit" if key == "investment_cr" else "turnover_unit"
                self.assertEqual(result["facts"][unit_key], "lakh")
                self.assertEqual(result["missing_units"], [])

    def test_crore_and_cr_remain_crore(self) -> None:
        cases = [
            ("investment 5 crore", "investment_cr", 5),
            ("turnover 30 cr", "turnover_cr", 30),
            ("investment 5 करोड़", "investment_cr", 5),
        ]
        for text, key, expected in cases:
            with self.subTest(text=text):
                result = parse(text)
                self.assertEqual(result["facts"][key], expected)
                unit_key = "investment_unit" if key == "investment_cr" else "turnover_unit"
                self.assertEqual(result["facts"][unit_key], "crore")
                self.assertEqual(result["missing_units"], [])

    def test_missing_unit_is_reported_without_changing_fact(self) -> None:
        result = parse(
            "investment 5 and turnover 30",
            {"investment_cr": 1.2, "turnover_cr": 6},
        )

        self.assertEqual(result["facts"]["investment_cr"], 1.2)
        self.assertEqual(result["facts"]["turnover_cr"], 6)
        self.assertEqual(result["changes"], {})
        self.assertEqual(result["missing_units"], ["investment", "turnover"])

    def test_gst_context_fields_are_extracted(self) -> None:
        result = parse("services, special category state, compulsory registration")

        self.assertEqual(result["facts"]["supply_type"], "services")
        self.assertEqual(result["facts"]["state_category"], "special")
        self.assertTrue(result["facts"]["compulsory_registration"])

    def test_engine_uses_original_unit_in_reason(self) -> None:
        result = parse("turnover 30 lakh")
        pack = evaluate(result["facts"])

        turnover_requirement = next(
            item for item in pack["requirements"] if item["key"] == "turnover"
        )
        self.assertEqual(turnover_requirement["reason"], "Turnover supplied in lakh.")

    def test_exact_kurkure_message_uses_only_user_values(self) -> None:
        text = "kurkure business, investement 1 cr, turnover 15cr"
        result = parse(text)

        self.assertEqual(result["facts"]["investment_cr"], 1)
        self.assertEqual(result["facts"]["turnover_cr"], 15)
        self.assertNotIn("activity", result["facts"])
        self.assertNotIn("organisation_type", result["facts"])
        self.assertEqual(result["changes"], {
            "investment_cr": 1,
            "investment_unit": "crore",
            "turnover_cr": 15,
            "turnover_unit": "crore",
        })

        pack = evaluate(result["facts"])
        requirements = {
            item["key"]: item["status"] for item in pack["requirements"]
        }
        self.assertEqual(requirements["activity"], "Missing")
        self.assertEqual(requirements["organisation"], "Missing")
        self.assertEqual(requirements["investment"], "Applicable")
        self.assertEqual(requirements["turnover"], "Applicable")

    def test_sc_st_is_not_treated_as_special_category_state(self) -> None:
        result = parse("SC/ST")

        self.assertNotIn("state_category", result["facts"])


if __name__ == "__main__":
    unittest.main()
