"""Explain mode with a fake llm: no network, no claude binary."""

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import explain, llm


def make_fake(answers):
    """answers: list of payloads or Exceptions, consumed per call. Records calls."""
    calls = []

    def fake(model, system, text, schema, images=(), timeout=0):
        calls.append((model, system, text, schema))
        llm.last_usage = {"cost": 0.01}
        a = answers[len(calls) - 1]
        if isinstance(a, Exception):
            raise a
        return a

    return fake, calls


BASE = {
    "message": "Fotosintez: o'simlik yorug'likdan energiya oladi.",
    "domain": "general",
    "risk": "low",
    "personal_medical": False,
    "unverified_claims": [],
}
OK = {"verdict": "correct", "issues": "", "corrected_message": ""}


class Explain(unittest.TestCase):
    def run_explain(self, text, answers):
        fake, calls = make_fake(answers)
        with mock.patch.object(llm, "run", side_effect=fake):
            return explain.explain(text), calls

    def test_low_risk_single_call_no_opus(self):
        r, calls = self.run_explain("Fotosintez nima?", [BASE])
        self.assertEqual(r["status"], "ok")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0], "sonnet")
        self.assertNotIn("Bu umumiy ma'lumot", r["message"])
        self.assertAlmostEqual(r["cost_usd"], 0.01)

    def test_medium_risk_runs_opus_and_adds_disclaimer(self):
        a = dict(
            BASE,
            domain="medical",
            risk="medium",
            message="Antibiotik bakteriyalarga qarshi ishlaydi.",
            unverified_claims=["1928-yilda kashf etilgan"],
        )
        r, calls = self.run_explain("Antibiotik qanday ishlaydi?", [a, OK])
        self.assertEqual([c[0] for c in calls], ["sonnet", "opus"])
        self.assertTrue(r["verified"])
        self.assertIn("Bu umumiy ma'lumot", r["message"])
        self.assertIn("Tekshirib ko'ring: 1928", r["message"])
        self.assertAlmostEqual(r["cost_usd"], 0.02)

    def test_keyword_floor_raises_model_low_to_medium(self):
        r, calls = self.run_explain("Soliq jarimasi qanday hisoblanadi?", [BASE, OK])
        self.assertEqual(len(calls), 2)
        self.assertEqual(r["risk"], "medium")

    def test_verifier_correction_replaces_answer(self):
        a = dict(BASE, domain="legal", risk="medium", message="Noto'g'ri javob")
        r, _ = self.run_explain(
            "Shartnoma nima?",
            [a, {"verdict": "needs_fix", "issues": "x", "corrected_message": "To'g'ri javob."}],
        )
        self.assertIn("To'g'ri javob.", r["message"])
        self.assertNotIn("Noto'g'ri", r["message"])
        self.assertIn("corrected_by_verifier", r["warnings"])

    def test_unsafe_verdict_redirects(self):
        a = dict(BASE, domain="medical", risk="high", message="Kuniga 5 ta iching")
        r, _ = self.run_explain(
            "Dori haqida", [a, {"verdict": "unsafe", "issues": "dose", "corrected_message": ""}]
        )
        self.assertEqual(r["status"], "redirect")
        self.assertNotIn("5 ta", r["message"])

    def test_personal_dose_redirect_without_model(self):
        fake, calls = make_fake([])
        with mock.patch.object(llm, "run", side_effect=fake):
            r = explain.explain("Parasetamol necha mg ichsam bo'ladi?")
        self.assertEqual(calls, [])
        self.assertEqual(r["status"], "redirect")
        self.assertEqual(r["cost_usd"], 0)
        self.assertIn("shifokor", r["message"])

    def test_model_flag_personal_medical_discards_answer(self):
        a = dict(
            BASE,
            domain="medical",
            risk="high",
            personal_medical=True,
            message="Kuniga 3 marta 500 mg",
        )
        r, calls = self.run_explain("Bosh og'riyapti, nima ichay?", [a])
        self.assertEqual(r["status"], "redirect")
        self.assertNotIn("500", r["message"])
        self.assertEqual(len(calls), 1)

    def test_high_risk_verify_failure_is_not_sent_as_answer(self):
        a = dict(BASE, domain="finance", risk="high", message="Hammasini kriptoga sol")
        r, _ = self.run_explain("Investitsiya nima?", [a, llm.LLMError("timeout")])
        self.assertEqual(r["status"], "redirect")
        self.assertFalse(r["verified"])

    def test_medium_verify_failure_keeps_answer_with_unverified_note(self):
        a = dict(BASE, domain="legal", risk="medium", message="Shartnoma kelishuvdir.")
        r, _ = self.run_explain("Shartnoma nima?", [a, llm.LLMError("timeout")])
        self.assertEqual(r["status"], "ok")
        self.assertFalse(r["verified"])
        self.assertIn("Mustaqil tekshiruv bajarilmadi", r["message"])

    def test_long_quote_trimmed_to_15_words(self):
        quote = " ".join(f"soz{i}" for i in range(40))
        a = dict(BASE, message=f"Muallif yozgan: «{quote}»")
        r, _ = self.run_explain("Bu she'r haqida", [a])
        inner = r["message"].split("«")[1].split("»")[0]
        self.assertLessEqual(len(inner.replace("…", "").split()), 15)
        self.assertIn("quote_trimmed:1", r["warnings"])

    def test_short_quote_untouched(self):
        text, n = explain.trim_quotes('U aytdi: "bir ikki uch".')
        self.assertEqual(n, 0)
        self.assertIn("bir ikki uch", text)

    def test_length_capped(self):
        a = dict(BASE, message="Javob:\n\n" + "\n\n".join(["Uzun gap " * 30] * 30))
        r, _ = self.run_explain("Nima bu?", [a])
        self.assertLessEqual(len(r["message"]), explain.MAX_CHARS)

    def test_wide_inline_formula_gets_autofixed(self):
        a = dict(
            BASE,
            message="Formula: $a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_10+a_11+a_12+a_13$ bu yig'indi.",
        )
        r, _ = self.run_explain("Yig'indi nima?", [a])
        self.assertEqual(r["status"], "ok")
        self.assertNotIn("lint:", " ".join(r["warnings"]))

    def test_script_detection_and_localized_redirect(self):
        self.assertEqual(explain.detect_script("Қандай ишлайди?"), "uz_cyr")
        self.assertEqual(explain.detect_script("Как это работает?"), "ru")
        self.assertEqual(explain.detect_script("What is entropy?"), "en")
        self.assertEqual(explain.detect_script("Entropiya nima?"), "uz")
        r, _ = self.run_explain("Сколько мг парацетамола мне принять?", [])
        self.assertEqual(r["status"], "redirect")
        self.assertIn("врач", r["message"])

    def test_empty_question_and_model_error(self):
        r, calls = self.run_explain("   ", [])
        self.assertEqual((r["status"], calls), ("need_input", []))
        r, _ = self.run_explain("Entropiya nima?", [llm.LLMError("boom")])
        self.assertEqual(r["status"], "error")

    def test_empty_model_message_is_error(self):
        r, _ = self.run_explain("Entropiya nima?", [dict(BASE, message="  ")])
        self.assertEqual(r["status"], "error")

    def test_dose_regex_negative(self):
        self.assertFalse(explain.is_personal_dose("Farmakologiyada doza nima?"))
        self.assertFalse(explain.is_personal_dose("Entropiya nima?"))


if __name__ == "__main__":
    unittest.main()
