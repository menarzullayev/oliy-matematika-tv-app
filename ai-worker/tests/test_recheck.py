"""aisolver.recheck: fake llm.run, no network, no claude binary."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, recheck

GOOD = {
    "verdict": "incorrect",
    "independent_answer": "x=2",
    "issues": "step 3 sign",
    "figure_ok": True,
    "bad_figures": [],
    "statement_matches": True,
    "contradicts_earlier": False,
    "issue_kind": "answer",
}


class Recheck(unittest.TestCase):
    def test_ok_passes_statement_and_solution_to_the_verifier_with_opus(self):
        def fake(model, system, text, schema, images=(), timeout=0):
            llm.last_usage = {"cost": 0.0421}
            fake.args = (model, text, schema)
            return GOOD

        with mock.patch.object(llm, "run", side_effect=fake):
            r = recheck.recheck_solution("x^2-4=0", "**Javob.** x=3")
        self.assertEqual(fake.args[0], "opus")
        self.assertIn("x^2-4=0", fake.args[1])
        self.assertIn("x=3", fake.args[1])
        self.assertEqual(
            (r["status"], r["verdict"], r["independent_answer"], r["cost_usd"]),
            ("ok", "incorrect", "x=2", 0.0421),
        )

    def test_empty_input_is_rejected_without_a_model_call(self):
        with mock.patch.object(llm, "run") as run:
            r = recheck.recheck_solution("  ", "m")
        run.assert_not_called()
        self.assertEqual((r["status"], r["error"], r["cost_usd"]), ("error", "empty_input", 0.0))

    def test_llm_error_is_reported_not_raised(self):
        with mock.patch.object(llm, "run", side_effect=llm.LLMError("opus: timeout")):
            r = recheck.recheck_solution("a", "b")
        self.assertEqual(r["status"], "error")
        self.assertIn("timeout", r["error"])

    def test_cli_writes_out_file_and_exit_code(self):
        with tempfile.TemporaryDirectory() as d:
            sf, mf, out = Path(d) / "s.txt", Path(d) / "m.md", Path(d) / "r.json"
            sf.write_text("task", encoding="utf-8")
            mf.write_text("sol", encoding="utf-8")
            with (
                mock.patch.object(
                    recheck,
                    "recheck_solution",
                    return_value={"status": "ok", "verdict": "correct", "cost_usd": 0.01},
                ),
                mock.patch.object(
                    sys,
                    "argv",
                    [
                        "recheck",
                        "--statement-file",
                        str(sf),
                        "--solution-file",
                        str(mf),
                        "--out",
                        str(out),
                    ],
                ),
                mock.patch("builtins.print"),
                mock.patch.object(sys, "stdout", mock.MagicMock()),
            ):
                rc = recheck.main()
            self.assertEqual(
                (rc, json.loads(out.read_text(encoding="utf-8"))["verdict"]), (0, "correct")
            )


if __name__ == "__main__":
    unittest.main()
