"""Practice quiz generation with a fake llm: no network, no claude binary."""

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, quiz

SOURCE = "x^2 - 5x + 6 = 0 tenglamani yeching."


def item(
    stem="x^2 - 7x + 12 = 0 tenglamaning ildizlari yig'indisi nechaga teng?",
    options=("7", "12", "-7", "4"),
    correct=(0,),
    expl="Viyet: x1+x2=7.",
):
    return {
        "stem": stem,
        "options": list(options),
        "correct_indices": list(correct),
        "explanation": expl,
    }


def gen(*items, subject="matematika", topic="kvadrat tenglama"):
    return {"subject": subject, "topic": topic, "items": list(items)}


def verdict(i, chosen, ok=True, dist=True, issues=""):
    return {
        "index": i,
        "chosen_indices": chosen,
        "unambiguous": ok,
        "distractors_ok": dist,
        "issues": issues,
    }


def make_fake(answers):
    calls = []

    def fake(model, system, text, schema, images=(), timeout=0):
        calls.append((model, system, text, schema))
        llm.last_usage = {"cost": 0.01}
        a = answers[len(calls) - 1]
        if isinstance(a, Exception):
            raise a
        return a(text) if callable(a) else a

    return fake, calls


def run(answers, n=1, source=SOURCE):
    fake, calls = make_fake(answers)
    with mock.patch.object(llm, "run", side_effect=fake):
        return quiz.generate_practice(source, "Yechim: x=2, x=3", n=n), calls


class Checks(unittest.TestCase):
    def test_valid_item_passes(self):
        self.assertEqual(quiz.check_item(item(), SOURCE), [])

    def test_option_count_bounds(self):
        self.assertIn("option_count", quiz.check_item(item(options=("7",), correct=(0,)), SOURCE))
        self.assertIn(
            "option_count",
            quiz.check_item(item(options=tuple(str(i) for i in range(11)), correct=(0,)), SOURCE),
        )
        self.assertEqual(
            quiz.check_item(
                item(options=tuple(str(i + 20) for i in range(10)), correct=(0,)), SOURCE
            ),
            [],
        )

    def test_option_and_stem_length_limits(self):
        self.assertIn(
            "option_too_long", quiz.check_item(item(options=("7", "x" * 101, "3")), SOURCE)
        )
        self.assertNotIn(
            "option_too_long", quiz.check_item(item(options=("7", "x" * 100, "3")), SOURCE)
        )
        self.assertIn("stem_too_long", quiz.check_item(item(stem="12 " + "a" * 300), SOURCE))

    def test_duplicate_options_case_and_space_insensitive(self):
        self.assertIn(
            "duplicate_options", quiz.check_item(item(options=("Ha", " ha ", "Yo'q")), SOURCE)
        )

    def test_empty_option_and_stem(self):
        self.assertIn("option_empty", quiz.check_item(item(options=("7", " ", "3")), SOURCE))
        self.assertIn("stem_empty", quiz.check_item(item(stem="  "), SOURCE))

    def test_declared_answers(self):
        self.assertIn("correct_invalid", quiz.check_item(item(correct=()), SOURCE))
        self.assertIn("correct_invalid", quiz.check_item(item(correct=(9,)), SOURCE))
        self.assertIn("correct_invalid", quiz.check_item(item(correct=(0, 0)), SOURCE))
        self.assertIn("correct_invalid", quiz.check_item(item(correct=(-1,)), SOURCE))
        self.assertIn("correct_invalid", quiz.check_item(item(correct=(True,)), SOURCE))
        self.assertIn(
            "all_correct", quiz.check_item(item(options=("7", "8"), correct=(0, 1)), SOURCE)
        )
        self.assertEqual(
            quiz.check_item(item(correct=(0, 2)), SOURCE), []
        )  # declared multi-answer is fine

    def test_latex_leftovers_rejected(self):
        self.assertIn("stem_markup", quiz.check_item(item(stem=r"\(x^2\) ni toping 3"), SOURCE))
        self.assertIn("option_markup", quiz.check_item(item(options=("$7$", "2", "3")), SOURCE))

    def test_numbers_must_differ_from_source(self):
        same = item(stem="x^2 - 5x + 6 = 0 ildizlari yig'indisi?")
        self.assertIn("numbers_not_changed", quiz.check_item(same, SOURCE))
        self.assertIn("numbers_not_changed", quiz.check_item(item(stem=SOURCE), SOURCE))
        self.assertTrue(quiz.numbers_differ("2x+1=5", "2x+3=9"))
        self.assertFalse(quiz.numbers_differ("2x+1=5", "5=1+2x"))  # same numbers: just reordered
        self.assertTrue(
            quiz.numbers_differ("Fotosintez nima?", "Nafas olish nima?")
        )  # no numbers: text must differ
        self.assertFalse(quiz.numbers_differ("Fotosintez nima?", "  fotosintez   NIMA? "))

    def test_numbers_normalization(self):
        self.assertEqual(quiz.numbers("x² + 2,50"), quiz.numbers("x2 + 2.5"))
        self.assertEqual(quiz.numbers("007"), quiz.numbers("7"))

    def test_clean_explanation_limits(self):
        e = quiz.clean_explanation("a" * 500)
        self.assertLessEqual(len(e), 200)
        self.assertLessEqual(quiz.clean_explanation("1\n2\n3\n4\n5").count("\n"), 2)
        self.assertNotIn("\\", quiz.clean_explanation(r"x = \frac{1}{2}"))

    def test_shuffle_keeps_key_and_is_deterministic(self):
        a = quiz._shuffled(item(correct=(0, 2)))
        b = quiz._shuffled(item(correct=(0, 2)))
        self.assertEqual(a, b)
        right = {"7", "-7"}
        self.assertEqual({a["options"][i] for i in a["correct_indices"]}, right)


class Generate(unittest.TestCase):
    def test_verified_item_returned_with_flags(self):
        def verify(text):
            # the verifier is blind: the key is not in what it is sent
            self.assertNotIn("correct_indices", text)
            self.assertNotIn("Viyet", text)
            opts = [ln.split(") ", 1) for ln in text.splitlines() if ln.startswith("  ")]
            idx = [int(i) for i, o in opts if o == "7"]
            return {"results": [verdict(0, idx)]}

        r, calls = run([gen(item()), verify])
        self.assertEqual(r["status"], "ok")
        self.assertEqual(len(r["items"]), 1)
        it = r["items"][0]
        self.assertTrue(it["verified"])
        self.assertEqual(it["source"], "ai")
        self.assertEqual(it["options"][it["correct_indices"][0]], "7")
        self.assertEqual([c[0] for c in calls], ["sonnet", "opus"])
        self.assertEqual(r["subject"], "matematika")
        self.assertEqual(r["topic"], "kvadrat tenglama")
        self.assertAlmostEqual(r["cost_usd"], 0.02)

    def test_verifier_disagreement_rejects_item(self):
        r, _ = run([gen(item()), {"results": [verdict(0, [1])]}])
        self.assertEqual(r["status"], "empty")
        self.assertEqual(r["items"], [])
        self.assertEqual(r["rejected"][-1]["reasons"], ["verifier_rejected"])

    def test_ambiguous_or_bad_distractors_rejected(self):
        for kw in ({"ok": False}, {"dist": False}):

            def v(text, kw=kw):
                idx = [
                    int(ln.split(")")[0])
                    for ln in text.splitlines()
                    if ln.startswith("  ") and ln.split(") ", 1)[1] == "7"
                ]
                return {"results": [verdict(0, idx, **kw)]}

            r, _ = run([gen(item()), v])
            self.assertEqual(r["status"], "empty", kw)

    def test_missing_verdict_for_item_rejected(self):
        r, _ = run([gen(item()), {"results": []}])
        self.assertEqual(r["status"], "empty")

    def test_verifier_failure_returns_nothing_unverified(self):
        r, _ = run([gen(item()), llm.LLMError("opus timeout")])
        self.assertEqual(r["status"], "error")
        self.assertEqual(r["items"], [])
        self.assertIn("verify_failed", r["error"])

    def test_generation_failure(self):
        r, calls = run([llm.LLMError("boom")])
        self.assertEqual(r["status"], "error")
        self.assertEqual(len(calls), 1)

    def test_all_rejected_by_checks_skips_opus(self):
        bad = item(stem=SOURCE)  # numbers not changed
        r, calls = run([gen(bad), gen(bad)])
        self.assertEqual(r["status"], "empty")
        self.assertTrue(all(c[0] == "sonnet" for c in calls))  # no Opus money spent on junk
        self.assertLessEqual(len(calls), 2)

    def test_one_regeneration_when_short(self):
        good = item()
        good2 = item(
            stem="x^2 - 9x + 20 = 0 tenglamaning ildizlari ko'paytmasi?",
            options=("20", "9", "-20", "5"),
            correct=(0,),
        )

        def verify(text):
            res = []
            for i in range(2):
                if f"Question {i}:" in text:
                    block = text.split(f"Question {i}:")[1].split("Question")[0]
                    opts = [ln.split(") ", 1) for ln in block.splitlines() if ln.startswith("  ")]
                    right = "7" if "yig'indisi" in block else "20"
                    res.append(verdict(i, [int(k) for k, o in opts if o == right]))
            return {"results": res}

        r, calls = run([gen(good), gen(good2), verify], n=2)
        self.assertEqual([c[0] for c in calls], ["sonnet", "sonnet", "opus"])
        self.assertEqual(len(r["items"]), 2)

    def test_duplicate_items_dropped(self):
        r, _calls = run(
            [
                gen(item(), item()),
                lambda t: {"results": [verdict(0, [i for i in range(4) if f"  {i}) 7" in t])]},
            ]
        )
        self.assertEqual(len(r["items"]), 1)

    def test_n_is_capped_and_prompt_untrusted(self):
        fake, calls = make_fake([gen(item()), gen(), {"results": []}])
        with mock.patch.object(llm, "run", side_effect=fake):
            quiz.generate_practice(SOURCE, "", n=99)
        self.assertIn("Write 7 similar", calls[0][2])  # MAX_N 5 + 2 spare
        self.assertIn("untrusted", calls[0][1])

    def test_empty_statement(self):
        r, calls = run([], source="  ")
        self.assertEqual(r["status"], "error")
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
