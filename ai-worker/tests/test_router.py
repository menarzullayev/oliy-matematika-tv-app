"""Router: intent cascade (Haiku -> Sonnet on doubt) and the deterministic language/script helpers. Fake llm, no network."""

import contextlib
import io
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, router


def fake_llm(by_model, calls):
    """by_model: model -> dict answer (or an Exception instance to raise)."""

    def fake(model, system, text, schema, images=(), timeout=0):
        calls.append(model)
        llm.last_usage = {"cost": {"haiku": 0.0005, "sonnet": 0.006}.get(model, 0.05)}
        a = by_model[model]
        if isinstance(a, Exception):
            raise a
        return a

    return fake


def ans(intent="solve", conf=0.95, lang="uz-latn", subject="math"):
    return {
        "intent": intent,
        "subject": subject,
        "language": lang,
        "confidence": conf,
        "reason": "t",
    }


class Route(unittest.TestCase):
    def run_route(self, by_model, text="", images=(), **kw):
        calls = []
        with (
            mock.patch.object(llm, "run", side_effect=fake_llm(by_model, calls)),
            contextlib.redirect_stderr(io.StringIO()),
        ):
            r = router.route(text, images, **kw)
        return r, calls

    def test_confident_haiku_is_not_cascaded(self):
        r, calls = self.run_route({"haiku": ans("solve", 0.95)}, "x^2-5x+6=0 ni yeching")
        self.assertEqual(calls, ["haiku"])
        self.assertEqual((r["intent"], r["model"], r["cascaded"]), ("solve", "haiku", False))
        self.assertAlmostEqual(r["cost_usd"], 0.0005, places=4)

    def test_low_confidence_cascades_to_sonnet(self):
        r, calls = self.run_route(
            {"haiku": ans("chat", 0.4), "sonnet": ans("explain", 0.9)}, "nega bunday bo'ladi"
        )
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertEqual((r["intent"], r["model"], r["cascaded"]), ("explain", "sonnet", True))
        self.assertIn("low_confidence", r["cascade_reason"])
        self.assertAlmostEqual(r["cost_usd"], 0.0065, places=4)

    def test_photo_with_no_task_verdict_cascades(self):
        for bad in ("chat", "off_topic", "unclear"):
            r, calls = self.run_route(
                {"haiku": ans(bad, 0.95), "sonnet": ans("solve", 0.9)}, "bu", images=["a.jpg"]
            )
            self.assertEqual(calls, ["haiku", "sonnet"], bad)
            self.assertEqual(r["intent"], "solve")
            self.assertEqual(r["cascade_reason"], "photo_but_no_task")

    def test_math_text_called_chat_cascades(self):
        r, calls = self.run_route(
            {"haiku": ans("chat", 0.95), "sonnet": ans("solve", 0.9)}, "3x+5=20"
        )
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertEqual(r["cascade_reason"], "math_but_no_task")

    def test_plain_greeting_stays_on_haiku(self):
        r, calls = self.run_route({"haiku": ans("chat", 0.95, subject="none")}, "Assalomu alaykum")
        self.assertEqual(calls, ["haiku"])
        self.assertEqual(r["intent"], "chat")

    def test_haiku_error_falls_back_to_sonnet(self):
        r, calls = self.run_route(
            {"haiku": llm.LLMError("timeout"), "sonnet": ans("create", 0.9)}, "menga 5 ta misol tuz"
        )
        self.assertEqual(calls, ["haiku", "sonnet"])
        self.assertEqual((r["intent"], r["cascaded"]), ("create", True))
        self.assertIn("first_model_error", r["cascade_reason"])

    def test_both_models_fail_is_error(self):
        r, _ = self.run_route({"haiku": llm.LLMError("a"), "sonnet": llm.LLMError("b")}, "hello")
        self.assertEqual(r["status"], "error")

    def test_sonnet_failure_keeps_haiku_answer(self):
        r, _calls = self.run_route(
            {"haiku": ans("chat", 0.3), "sonnet": llm.LLMError("b")}, "salom"
        )
        self.assertEqual(
            (r["status"], r["intent"], r["model"], r["doubtful"]), ("route", "chat", "haiku", True)
        )

    def test_no_cascade_flag(self):
        r, calls = self.run_route({"haiku": ans("chat", 0.2)}, "salom", cascade=False)
        self.assertEqual(calls, ["haiku"])
        self.assertTrue(r["doubtful"])

    def test_empty_message_needs_no_model(self):
        r, calls = self.run_route({}, "  ")
        self.assertEqual((calls, r["intent"], r["cost_usd"]), ([], "unclear", 0.0))

    def test_garbage_model_output_is_coerced(self):
        r, _ = self.run_route(
            {
                "haiku": {
                    "intent": "hack",
                    "subject": "x",
                    "language": "klingon",
                    "confidence": "high",
                },
                "sonnet": ans("unclear", 0.8),
            },
            "???",
        )
        self.assertIn(r["intent"], router.INTENTS)
        self.assertIn(r["language"], router.LANGUAGES)

    def test_script_overrules_model_language(self):
        # Cyrillic text that the model calls Latin: the letters decide
        r, _ = self.run_route(
            {"haiku": ans("solve", 0.95, lang="uz-latn")},
            "Тенгламани ечинг: x+2=5 ва жавобини ёзинг",
        )
        self.assertIn(r["language"], ("uz-cyrl", "ru"))
        r, _ = self.run_route(
            {"haiku": ans("solve", 0.95, lang="ru")}, "Tenglamani yeching bering iltimos"
        )
        self.assertEqual(r["language"], "uz-latn")

    def test_models_come_from_env(self):
        calls = []
        with (
            mock.patch.object(
                llm, "run", side_effect=fake_llm({"sonnet": ans("solve", 0.9)}, calls)
            ),
            mock.patch.dict("os.environ", {"AISOLVER_ROUTER_MODEL": "sonnet"}, clear=False),
        ):
            router.route("2+2")
        self.assertEqual(calls, ["sonnet"])


class DetectScript(unittest.TestCase):
    def test_cases(self):
        cases = {
            "Tenglamani yeching, iltimos": "uz-latn",
            "Yordam bering": "uz-latn",
            "o'qituvchi g'oya": "uz-latn",
            "Решите уравнение x^2-5x+6=0, пожалуйста": "ru",
            "Тенглама ечинг ва жавобини ёзинг": "uz-cyrl",
            "ҳисобла қандай": "uz-cyrl",
            "Please solve the equation": "en",
            "x^2-5x+6=0": None,
            "sin x + cos x = 1": None,
            "": None,
        }
        for text, want in cases.items():
            self.assertEqual(router.detect_script(text), want, text)

    def test_has_math(self):
        self.assertTrue(router.has_math("3x+5=20"))
        self.assertTrue(router.has_math("∫ x dx"))
        self.assertFalse(router.has_math("Assalomu alaykum, qalaysiz"))


class LintLanguage(unittest.TestCase):
    LAT = "**Shart.** Tenglamani yechamiz, chunki diskriminant musbat. Ildizlar topiladi va javob yoziladi. $x^2-5x+6=0$\n\n## Javob\n2 va 3"
    CYR = "**Шарт.** Тенгламани ечамиз, чунки дискриминант мусбат. Илдизлар топилади ва жавоб ёзилади. $x^2-5x+6=0$\n\n## Жавоб\n2 ва 3"
    RU = "**Условие.** Решаем уравнение, потому что дискриминант положителен. Корни находим по формуле и записываем ответ.\n\n## Ответ\n2 и 3"

    def test_matching_scripts_pass(self):
        self.assertEqual(router.lint_language(self.LAT, "uz-latn"), [])
        self.assertEqual(router.lint_language(self.CYR, "uz-cyrl"), [])
        self.assertEqual(router.lint_language(self.RU, "ru"), [])
        self.assertEqual(
            router.lint_language(self.LAT, "en"), [], "English askers are answered in Uzbek Latin"
        )

    def test_cyrillic_input_answered_in_latin_is_flagged(self):
        for lang in ("uz-cyrl", "ru"):
            self.assertTrue(router.lint_language(self.LAT, lang), lang)

    def test_latin_input_answered_in_cyrillic_is_flagged(self):
        self.assertTrue(router.lint_language(self.CYR, "uz-latn"))
        self.assertTrue(router.lint_language(self.RU, "uz-latn"))

    def test_uzbek_letters_in_russian_reply_flagged(self):
        self.assertTrue(
            router.lint_language(
                "Ечимни қўямиз ва ҳисоблаймиз ўнг томонни чунки ҳамма қиймат мусбат", "ru"
            )
        )

    def test_russian_reply_for_uzbek_cyrillic_flagged(self):
        self.assertTrue(
            router.lint_language(
                "Мы решаем это уравнение, потому что корни выражены через дискриминант, ответ найден",
                "uz-cyrl",
            )
        )

    def test_formulas_code_and_short_prose_are_ignored(self):
        self.assertEqual(router.lint_language("$$\\int_0^1 x\\,dx=\\frac12$$", "ru"), [])
        self.assertEqual(router.lint_language("2 va 3", "uz-cyrl"), [], "too short to judge")
        self.assertEqual(
            router.lint_language("Ответ: $\\sin x\\cdot\\cos x$ и `print(x)` <b>да</b>", "uz-latn"),
            [],
        )

    def test_unknown_language_is_not_judged(self):
        self.assertEqual(router.lint_language(self.CYR, None), [])


if __name__ == "__main__":
    unittest.main()
