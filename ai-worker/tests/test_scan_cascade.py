"""scan_task: Haiku first, Sonnet on doubt / scan-0 / altered math; solve language enforcement. Fake llm, no network."""

import contextlib
import io
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, product

COST = {"haiku": 0.0005, "sonnet": 0.006}


def scan_out(*titles, conf=0.95, unsure=False):
    return {
        "problems": [{"n": str(i + 1), "title": t} for i, t in enumerate(titles)],
        "subject": "math",
        "language": "uz-latn",
        "confidence": conf,
        "unsure": unsure,
    }


def run_scan(by_model, images=("a.jpg",), env=None, **kw):
    calls = []

    def fake(model, system, text, schema, imgs=(), timeout=0):
        calls.append(model)
        llm.last_usage = {"cost": COST.get(model, 0.05)}
        a = by_model[model]
        if isinstance(a, Exception):
            raise a
        return a

    clean = {k: "" for k in os.environ if k.startswith("AISOLVER_")}
    with (
        mock.patch.object(llm, "run", side_effect=fake),
        mock.patch.dict(os.environ, {**clean, **(env or {})}),
        contextlib.redirect_stderr(io.StringIO()),
    ):
        return product.scan_task(list(images), **kw), calls


class ScanCascade(unittest.TestCase):
    def test_haiku_alone_when_sure_and_no_formulas(self):
        r, calls = run_scan({"haiku": scan_out("Uchburchak yuzini toping")})
        self.assertEqual(calls, ["haiku"])
        self.assertEqual((r["status"], r["model"], r["cascaded"]), ("scan", "haiku", False))
        self.assertEqual(len(r["problems"]), 1)
        self.assertAlmostEqual(r["cost_usd"], 0.0005, places=4)

    def test_scan_zero_on_image_goes_to_sonnet(self):
        r, calls = run_scan({"haiku": scan_out(), "sonnet": scan_out("Tenglama ildizlari")})
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertEqual(
            (r["model"], r["cascaded"], r["cascade_reason"]), ("sonnet", True, "scan_0")
        )
        self.assertEqual(len(r["problems"]), 1)
        self.assertAlmostEqual(r["cost_usd"], 0.0065, places=4)

    def test_scan_zero_both_models_returns_empty_not_error(self):
        r, calls = run_scan({"haiku": scan_out(), "sonnet": scan_out()})
        self.assertEqual((calls, r["status"], r["problems"]), (["haiku", "sonnet"], "scan", []))

    def test_unsure_flag_alone_does_not_cascade_by_default_but_can(self):
        r, calls = run_scan(
            {
                "haiku": scan_out("Sodda masala", unsure=True),
                "sonnet": scan_out("Sodda masala", "Boshqa masala"),
            }
        )
        self.assertEqual((calls, len(r["problems"])), (["haiku"], 1))
        r, calls = run_scan(
            {
                "haiku": scan_out("Sodda masala", unsure=True),
                "sonnet": scan_out("Sodda masala", "Boshqa masala"),
            },
            env={"AISOLVER_SCAN_UNSURE_CASCADE": "1"},
        )
        self.assertEqual((calls, len(r["problems"])), (["haiku", "sonnet"], 2))

    def test_low_confidence_cascades(self):
        r, calls = run_scan(
            {"haiku": scan_out("Sodda masala", conf=0.4), "sonnet": scan_out("Sodda masala")}
        )
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertTrue(r["cascade_reason"].startswith("unsure"))

    def test_haiku_error_goes_to_sonnet(self):
        r, calls = run_scan({"haiku": llm.LLMError("timeout"), "sonnet": scan_out("Masala")})
        self.assertEqual((calls, r["status"], r["model"]), (["haiku", "sonnet"], "scan", "sonnet"))

    def test_both_error_is_error(self):
        r, _ = run_scan({"haiku": llm.LLMError("a"), "sonnet": llm.LLMError("b")})
        self.assertEqual(r["status"], "error")

    def test_sonnet_error_after_doubt_keeps_haiku(self):
        r, _ = run_scan({"haiku": scan_out("Masala", conf=0.4), "sonnet": llm.LLMError("b")})
        self.assertEqual((r["status"], r["model"], r["doubtful"]), ("scan", "haiku", True))
        self.assertEqual(len(r["problems"]), 1)


MATH_ON = {"AISOLVER_SCAN_MATH_CHECK": "1"}


class ScanMathSafety(unittest.TestCase):
    def test_math_check_is_off_by_default(self):
        r, calls = run_scan(
            {"haiku": scan_out("x²−5x+6=0 ildizlari"), "sonnet": scan_out("x²−5x+9=0 ildizlari")}
        )
        self.assertEqual((calls, r["cascaded"], r["model"]), (["haiku"], False, "haiku"))

    def test_formula_titles_get_a_sonnet_cross_check_and_equal_readings_keep_haiku(self):
        r, calls = run_scan(
            {"haiku": scan_out("x²−5x+6=0 ildizlari"), "sonnet": scan_out("x^2-5x+6=0 ildizlari")},
            env=MATH_ON,
        )
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertEqual(
            (r["cascade_reason"], r["math_differs"], r["model"]), ("math_check", False, "haiku")
        )

    def test_altered_formula_prefers_sonnet(self):
        r, _calls = run_scan(
            {"haiku": scan_out("x²−5x+8=0 ildizlari"), "sonnet": scan_out("x²−5x+6=0 ildizlari")},
            env=MATH_ON,
        )
        self.assertEqual((r["model"], r["math_differs"]), ("sonnet", True))
        self.assertIn("+6=0", r["problems"][0]["title"])

    def test_altered_sign_prefers_sonnet(self):
        r, _ = run_scan(
            {
                "haiku": scan_out("sin x = 1/2 ni yeching"),
                "sonnet": scan_out("sin x = -1/2 ni yeching"),
            },
            env=MATH_ON,
        )
        self.assertEqual((r["model"], r["math_differs"]), ("sonnet", True))

    def test_different_count_prefers_sonnet(self):
        r, _ = run_scan(
            {"haiku": scan_out("2+3=?"), "sonnet": scan_out("2+3=?", "4*5=?")}, env=MATH_ON
        )
        self.assertEqual((r["model"], len(r["problems"])), ("sonnet", 2))

    def test_math_check_can_be_switched_off(self):
        r, calls = run_scan({"haiku": scan_out("x²−5x+6=0")}, env={"AISOLVER_SCAN_MATH_CHECK": "0"})
        self.assertEqual((calls, r["cascaded"]), (["haiku"], False))

    def test_signature_helper(self):
        a = product.math_signature([{"title": "x² − 5x + 6 = 0"}])
        b = product.math_signature([{"title": "x^2-5x+6=0"}])
        self.assertEqual(a, b)
        self.assertNotEqual(a, product.math_signature([{"title": "x^2-5x+9=0"}]))


class ScanKnobs(unittest.TestCase):
    def test_env_scan_model_and_forced_models(self):
        _r, calls = run_scan({"sonnet": scan_out("Masala")}, env={"AISOLVER_SCAN_MODEL": "sonnet"})
        self.assertEqual(calls, ["sonnet"], "first == fallback means one call")
        _r, calls = run_scan({"sonnet": scan_out("Masala")}, models={"scan": "sonnet"})
        self.assertEqual(calls, ["sonnet"])

    def test_no_cascade_flag(self):
        r, calls = run_scan({"haiku": scan_out()}, cascade=False)
        self.assertEqual((calls, r["problems"]), (["haiku"], []))

    def test_text_only_scan_zero_is_not_a_miss(self):
        _r, calls = run_scan({"haiku": scan_out()}, images=())
        self.assertEqual(calls, ["haiku"])


def solved(message, **kw):
    return {
        "status": "solved",
        "problem_statement": "x",
        "final_answer": "2",
        "message": message,
        "confidence": 0.9,
        "figures": [],
        "reading_changed": False,
        "disputed": False,
        "drawing_only": False,
        **kw,
    }


OK_VERDICT = {
    "verdict": "correct",
    "independent_answer": "2",
    "issues": "",
    "figure_ok": True,
    "bad_figures": [],
    "statement_matches": True,
    "contradicts_earlier": False,
    "issue_kind": "none",
}
LAT = (
    "**Shart.** $x+1=3$\n\nTenglamani yechamiz, chunki noma'lum faqat bitta qo'shiluvchida turibdi. Ikkala tomondan birni ayiramiz "
    "va javobni olamiz.\n\n## Javob\n$x=2$"
)
CYR = (
    "**Шарт.** $x+1=3$\n\nТенгламани ечамиз, чунки номаълум фақат битта қўшилувчида турибди. Икқала томондан бирни айирамиз "
    "ва жавобни оламиз.\n\n## Жавоб\n$x=2$"
)


class SolveLanguage(unittest.TestCase):
    def run_solve(self, text, first_message, fix_message=None, language=None):
        seen = []

        def fake(model, system, user, schema, imgs=(), timeout=0):
            seen.append((model, schema, user, system))
            llm.last_usage = {"cost": 0.0}
            if schema is product.SOLVE_SCHEMA:
                return solved(first_message)
            if schema is product.REPAIR_SCHEMA:
                return {"message": fix_message if fix_message is not None else first_message}
            return OK_VERDICT

        with (
            mock.patch.object(llm, "run", side_effect=fake),
            contextlib.redirect_stderr(io.StringIO()),
        ):
            r = product._solve_once(
                [], text, models={"solve": "sonnet", "verify": "opus"}, language=language
            )
        return r, seen

    def test_cyrillic_input_gets_directive_and_stable_system_prompt(self):
        r, seen = self.run_solve("x+1=3 тенгламани ечинг", CYR)
        self.assertIn("CYRILLIC", seen[0][2])
        self.assertEqual(
            seen[0][3],
            product._solve_system("short"),
            "language goes in the user turn, the cached prefix is unchanged",
        )
        self.assertEqual((r["language"], r["verified"]), ("uz-cyrl", True))
        self.assertEqual(
            [s[1] is product.REPAIR_SCHEMA for s in seen].count(True),
            0,
            "no repair call when the script is right",
        )

    def test_cyrillic_input_answered_in_latin_is_rewritten(self):
        r, seen = self.run_solve("x+1=3 тенгламани ечинг", LAT, fix_message=CYR)
        self.assertEqual([s[1] is product.REPAIR_SCHEMA for s in seen].count(True), 1)
        self.assertEqual(r["message"], CYR)
        self.assertTrue(r["verified"])
        self.assertIn("lang_fix", [s["stage"] for s in r["stages"]])

    def test_failed_rewrite_makes_result_unverified(self):
        r, _ = self.run_solve("x+1=3 тенгламани ечинг", LAT, fix_message=LAT)
        self.assertFalse(r["verified"])
        self.assertTrue(any("yozuv" in x for x in r["reasons"]))

    def test_stored_language_beats_text_and_covers_image_only(self):
        r, _seen = self.run_solve("", LAT, fix_message=CYR, language="uz-cyrl")
        self.assertEqual(r["message"], CYR)
        self.assertEqual(r["language"], "uz-cyrl")

    def test_latin_input_answered_in_latin_has_no_extra_call(self):
        r, seen = self.run_solve("x+1=3 tenglamani yeching iltimos", LAT)
        self.assertEqual(len(seen), 2)
        self.assertEqual(r["language"], "uz-latn")

    def test_no_language_evidence_no_directive_no_check(self):
        _r, seen = self.run_solve("x+1=3", CYR)
        self.assertNotIn("Reply language", seen[0][2])
        self.assertEqual(len(seen), 2)

    def test_rewrite_llm_error_does_not_crash(self):
        def fake(model, system, user, schema, imgs=(), timeout=0):
            llm.last_usage = {"cost": 0.0}
            if schema is product.SOLVE_SCHEMA:
                return solved(LAT)
            if schema is product.REPAIR_SCHEMA:
                raise llm.LLMError("boom")
            return OK_VERDICT

        with (
            mock.patch.object(llm, "run", side_effect=fake),
            contextlib.redirect_stderr(io.StringIO()),
        ):
            r = product._solve_once(
                [], "x+1=3 тенгламани ечинг", models={"solve": "sonnet", "verify": "opus"}
            )
        self.assertEqual(r["status"], "solved")
        self.assertFalse(r["verified"])


if __name__ == "__main__":
    unittest.main()
