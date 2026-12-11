"""warm_cache must reuse the EXACT system prompts and schemas of the real calls (that is what forms the cache prefix)."""

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, product


class Warm(unittest.TestCase):
    def test_same_system_and_schema_as_real_calls(self):
        seen = []

        def fake(model, system, text, schema, images=(), timeout=0):
            seen.append((model, system, schema, text, tuple(images)))
            llm.last_usage = {
                "input": 2,
                "cache_create": 0,
                "cache_read": 8000,
                "output": 40,
                "cost": 0.004,
            }
            return {}

        with (
            mock.patch.object(llm, "run", side_effect=fake),
            mock.patch.dict("os.environ", {"AISOLVER_WARM_ESCALATION": "1"}, clear=False),
        ):
            r = product.warm_cache(
                models={"solve": "sonnet", "verify": "opus", "escalate": "opus"}, style="short"
            )
        self.assertEqual([c["stage"] for c in r["calls"]], ["solve", "verify", "solve_escalation"])
        self.assertEqual(seen[0][1], product._solve_system("short"))
        self.assertIs(seen[0][2], product.SOLVE_SCHEMA)
        self.assertEqual(seen[1][1], product._verify_system())
        self.assertIs(seen[1][2], product.VERIFY_SCHEMA)
        self.assertEqual((seen[2][0], seen[2][1]), ("opus", product._solve_system("short")))
        self.assertTrue(all(s[4] == () for s in seen), "warm-up sends no images")
        self.assertAlmostEqual(r["cost_usd"], 0.012, places=4)

    def test_no_escalation_call_when_same_model(self):
        with (
            mock.patch.object(llm, "run", return_value={}),
            mock.patch.dict("os.environ", {}, clear=False),
        ):
            llm.last_usage = {"cost": 0.001}
            r = product.warm_cache(models={"solve": "opus", "verify": "opus", "escalate": "opus"})
        self.assertEqual([c["stage"] for c in r["calls"]], ["solve", "verify"])

    def test_llm_error_does_not_raise(self):
        with mock.patch.object(llm, "run", side_effect=llm.LLMError("schema")):
            llm.last_usage = None
            r = product.warm_cache(models={"solve": "sonnet", "verify": "opus", "escalate": ""})
        self.assertTrue(all(c["ok"] is False for c in r["calls"]))

    def test_solve_pipeline_still_uses_the_shared_system(self):
        calls = []

        def fake(model, system, text, schema, images=(), timeout=0):
            calls.append((model, system))
            llm.last_usage = {"cost": 0.0}
            if schema is product.REPAIR_SCHEMA:
                return {"message": "m"}
            if schema is product.SOLVE_SCHEMA:
                return {
                    "status": "solved",
                    "problem_statement": "x",
                    "final_answer": "1",
                    "message": "m",
                    "confidence": 0.9,
                    "figures": [],
                    "reading_changed": False,
                    "disputed": False,
                    "drawing_only": False,
                }
            return {
                "verdict": "correct",
                "independent_answer": "1",
                "issues": "",
                "figure_ok": True,
                "bad_figures": [],
                "statement_matches": True,
                "contradicts_earlier": False,
                "issue_kind": "none",
            }

        with mock.patch.object(llm, "run", side_effect=fake):
            product._solve_once(
                [], "2+2", models={"solve": "sonnet", "verify": "opus"}, style="short"
            )
        self.assertEqual(calls[0][1], product._solve_system("short"))
        self.assertEqual(calls[-1][1], product._verify_system(), "the last call is the verifier")


class WarmCost(unittest.TestCase):
    def test_escalation_not_warmed_by_default_and_effort_low_restored(self):
        efforts = []

        def fake(model, system, text, schema, images=(), timeout=0):
            import os

            efforts.append(os.environ.get("AISOLVER_EFFORT"))
            llm.last_usage = {"cost": 0.001}
            return {}

        with (
            mock.patch.object(llm, "run", side_effect=fake),
            mock.patch.dict("os.environ", {"AISOLVER_EFFORT": "medium"}, clear=False),
        ):
            r = product.warm_cache(models={"solve": "sonnet", "verify": "opus", "escalate": "opus"})
            import os

            self.assertEqual(os.environ["AISOLVER_EFFORT"], "medium", "caller's effort restored")
        self.assertEqual(
            [c["stage"] for c in r["calls"]],
            ["solve", "verify"],
            "Opus escalation prefix is NOT warmed by default",
        )
        self.assertEqual(efforts, ["low", "low"], "warm-up runs at low effort")


if __name__ == "__main__":
    unittest.main()
