from __future__ import annotations

import unittest

from engine import RULES, evaluate


class GstRulesTests(unittest.TestCase):
    def test_normal_state_thresholds_come_from_rules_json(self) -> None:
        rules = RULES["gst_registration"]["normal_states"]
        self.assertEqual(rules["goods_lakh"], 40)
        self.assertEqual(rules["services_lakh"], 20)

        goods = evaluate({
            "turnover_cr": rules["goods_lakh"] / 100 + 0.01,
            "supply_type": "goods",
        })
        services = evaluate({
            "turnover_cr": rules["services_lakh"] / 100 + 0.01,
            "supply_type": "services",
        })

        self.assertEqual(goods["requirements"][4]["status"], "Conditional")
        self.assertEqual(services["requirements"][4]["status"], "Conditional")

    def test_special_state_and_compulsory_cases_are_separate(self) -> None:
        special = evaluate({
            "turnover_cr": 0.5,
            "supply_type": "goods",
            "state_category": "special",
        })
        compulsory = evaluate({
            "turnover_cr": 0.1,
            "supply_type": "goods",
            "compulsory_registration": True,
        })

        self.assertEqual(special["requirements"][4]["status"], "Unresolved")
        self.assertEqual(compulsory["requirements"][4]["status"], "Conditional")


if __name__ == "__main__":
    unittest.main()
