"""Daily problem generation with a fake llm: no network, no claude binary. [workstream K]"""

import sys
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import daily, llm

STATEMENT = "Agar $x^2-5x+6=0$ tenglamaning ildizlari $x_1$ va $x_2$ bo'lsa, $x_1+x_2$ ning qiymatini toping."
SOLUTION = (
    "# Kvadrat tenglama ildizlari yig'indisi\n\n**Shart.** $x^2-5x+6=0$ ning ildizlari yig'indisini toping.\n\n"
    "Viyet teoremasi bo'yicha (chunki $a=1$): $x_1+x_2=-b/a$.\n\n$$x_1+x_2=5$$\n\n## Javob\n\n==5=="
)


def solve_out(**over):
    return {
        "status": "solved",
        "problem_statement": STATEMENT,
        "final_answer": "5",
        "message": SOLUTION,
        "confidence": 0.95,
        "figures": [],
        "reading_changed": False,
        "disputed": False,
        "drawing_only": False,
        **over,
    }


def verify_out(verdict="correct"):
    return {
        "verdict": verdict,
        "independent_answer": "5",
        "issues": "",
        "figure_ok": True,
        "bad_figures": [],
        "statement_matches": True,
        "contradicts_earlier": False,
        "issue_kind": "none" if verdict == "correct" else "answer",
    }


def gen_out(statement=STATEMENT):
    return {"subject": "matematika", "topic": "kvadrat tenglama", "statement": statement}


def make_fake(script):
    """script: list of callables/values/exceptions consumed in call order. Each call is tagged by its schema."""
    calls = []

    def fake(model, system, text, schema, images=(), timeout=0):
        kind = (
            "gen"
            if "statement" in schema.get("properties", {})
            else "verify"
            if "verdict" in schema.get("properties", {})
            else "solve"
        )
        calls.append((kind, model, text))
        llm.last_usage = {"cost": 0.01}
        a = script[len(calls) - 1]
        if isinstance(a, Exception):
            raise a
        return a(text) if callable(a) else a

    return fake, calls


def run(script, previous=(), d="2026-11-16", **kw):
    fake, calls = make_fake(script)
    with mock.patch.object(llm, "run", side_effect=fake):
        return daily.generate_daily(d, list(previous), **kw), calls


class Topics(unittest.TestCase):
    def test_weekly_rotation_same_week_same_topic_next_week_next_topic(self):
        week = [
            daily.topic_for(date(2026, 11, 16 + i))[0] for i in range(7)
        ]  # Mon..Sun, ISO week 47
        self.assertEqual(len(set(week)), 1)
        nxt = daily.topic_for(date(2026, 11, 23))[0]
        self.assertNotEqual(nxt, week[0])
        keys = [daily.TOPICS[(daily.topic_index(date(2026, 1, 5)) + i) % 7][0] for i in range(7)]
        self.assertEqual(set(keys), {k for k, _l in daily.TOPICS})

    def test_all_seven_topics_covered_in_seven_weeks(self):
        seen = {
            daily.topic_for(date(2026, 11, 2) + __import__("datetime").timedelta(days=7 * i))[0]
            for i in range(7)
        }
        self.assertEqual(len(seen), 7)

    def test_retry_topic_differs(self):
        self.assertNotEqual(daily.topic_for("2026-11-16", 0), daily.topic_for("2026-11-16", 1))

    def test_bad_date_rejected(self):
        for bad in ("2026-13-01", "16.11.2026", "", None):
            with self.assertRaises(ValueError):
                daily.parse_date(bad)


class Checks(unittest.TestCase):
    def test_valid_statement(self):
        self.assertEqual(daily.check_statement(STATEMENT, []), [])

    def test_duplicate_exact_and_reworded(self):
        self.assertIn("duplicate", daily.check_statement(STATEMENT, [STATEMENT]))
        self.assertIn("duplicate", daily.check_statement(STATEMENT.upper(), [STATEMENT]))
        self.assertIn(
            "duplicate", daily.check_statement(STATEMENT + " Javobni yozing.", [STATEMENT])
        )
        other = "Arifmetik progressiyada $a_1=3$, $d=4$. Dastlabki 10 hadning yig'indisini toping."
        self.assertEqual(daily.check_statement(other, [STATEMENT]), [])

    def test_same_numbers_mostly_same_words_is_duplicate(self):
        a = "Arifmetik progressiyada $a_1=3$, $d=4$. Dastlabki 10 hadning yig'indisini toping."
        b = "Arifmetik progressiyada $a_1=3$, $d=4$. Dastlabki 10 hadning yig'indisi nechaga teng?"
        self.assertIn("duplicate", daily.check_statement(b, [a]))

    def test_negative_cases(self):
        has = lambda s, code: self.assertIn(code, daily.check_statement(s, []), code)  # noqa: E731
        has("", "statement_empty")
        has("2+2?", "statement_too_short")
        has("a " * 300, "statement_too_long")
        has("Hisoblang $2+3$. Javob: 5 ekanini tekshiring, shunday.", "answer_leak")
        has(
            "Jadvaldan foydalaning:\n<table compact>\n<tr><td>1</td></tr>\n</table> va toping.",
            "markup",
        )
        has("| a | b |\n| 1 | 2 |\n qiymatini toping hozir", "markdown_table")
        has("Chizmaga qarang {{figure 1}} va hisoblang.", "figure")
        has("Hisoblang: $$x^2+1=0$$ tenglamani yeching.", "display_block")
        has("Решите уравнение $x^2-5x+6=0$ пожалуйста.", "cyrillic")

    def test_post_has_problem_only_and_is_lint_clean(self):
        post = daily.build_post(STATEMENT, "Algebra")
        self.assertIn(STATEMENT, post)
        self.assertNotIn("Javob:", post)
        text, problems = daily.fit_layout(post)
        self.assertEqual(problems, [])
        self.assertEqual(text, post)

    def test_long_formula_in_post_is_flagged_by_layout(self):
        long_f = "$" + "+".join(f"x_{i}" for i in range(1, 25)) + "=0$"
        fixed, problems = daily.fit_layout(daily.build_post(f"Yeching: {long_f}", "Algebra"))
        self.assertEqual(problems, [], "autofix splits a splittable long formula")
        self.assertIn("$$", fixed)
        _t, problems = daily.fit_layout(
            daily.build_post("Hisoblang: $" + "x" * 45 + "$", "Algebra")
        )
        self.assertTrue(problems, "an unsplittable long formula stays flagged")


class Generate(unittest.TestCase):
    def test_happy_path(self):
        res, calls = run([gen_out(), solve_out(), verify_out()])
        self.assertEqual(res["status"], "ok")
        self.assertTrue(res["verified"])
        self.assertEqual([c[0] for c in calls], ["gen", "solve", "verify"])
        self.assertEqual(calls[0][1], "sonnet")
        self.assertEqual(calls[1][1], "sonnet")
        self.assertEqual(calls[2][1], "opus")
        self.assertIn(STATEMENT, res["post_text"])
        self.assertNotIn("Javob:", res["post_text"])
        self.assertNotIn("==5==", res["post_text"])
        self.assertIn("==5==", res["solution"])
        self.assertEqual(res["final_answer"], "5")
        self.assertAlmostEqual(res["cost_usd"], 0.03, places=4)
        self.assertEqual(res["date"], "2026-11-16")

    def test_unverified_retries_once_with_another_topic_then_succeeds(self):
        second = "Arifmetik progressiyada $a_1=3$, $d=4$. Dastlabki 10 hadning yig'indisini toping."
        res, calls = run(
            [
                gen_out(),
                solve_out(),
                verify_out("incorrect"),
                gen_out(second),
                solve_out(),
                verify_out(),
            ]
        )
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["statement"], second)
        self.assertEqual([a["outcome"] for a in res["attempts"]], ["unverified", "ok"])
        self.assertNotEqual(res["attempts"][0]["topic"], res["attempts"][1]["topic"])
        self.assertAlmostEqual(res["cost_usd"], 0.06, places=4, msg="failed attempt cost is kept")
        self.assertEqual(len(calls), 6)

    def test_two_unverified_returns_empty_never_a_post(self):
        res, calls = run(
            [
                gen_out(),
                solve_out(),
                verify_out("incorrect"),
                gen_out("Boshqa masala: $2x=8$ bo'lsa, $x$ ni toping."),
                solve_out(),
                verify_out("unsure"),
            ]
        )
        self.assertEqual(res["status"], "empty")
        self.assertNotIn("post_text", res)
        self.assertNotIn("solution", res)
        self.assertEqual(len(calls), 6, "bounded: exactly one retry, no escalation")
        self.assertGreater(res["cost_usd"], 0)

    def test_duplicate_of_previous_post_is_dropped_before_solving(self):
        fresh = "Arifmetik progressiyada $a_1=3$, $d=4$. Dastlabki 10 hadning yig'indisini toping."
        res, calls = run(
            [gen_out(), gen_out(fresh), solve_out(), verify_out()], previous=[STATEMENT]
        )
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["attempts"][0]["outcome"], "rejected")
        self.assertIn("duplicate", res["attempts"][0]["reasons"])
        self.assertEqual(
            [c[0] for c in calls],
            ["gen", "gen", "solve", "verify"],
            "a duplicate costs no solve/verify",
        )

    def test_previous_posts_are_shown_to_the_generator(self):
        _res, calls = run(
            [gen_out(), solve_out(), verify_out()], previous=["Oldingi masala: $x+1=2$ ni yeching."]
        )
        self.assertIn("Oldingi masala", calls[0][2])

    def test_duplicate_twice_is_empty_without_solve(self):
        res, calls = run([gen_out(), gen_out()], previous=[STATEMENT])
        self.assertEqual(res["status"], "empty")
        self.assertEqual([c[0] for c in calls], ["gen", "gen"])

    def test_generator_error_both_attempts_is_error(self):
        res, _c = run([llm.LLMError("boom"), llm.LLMError("boom2")])
        self.assertEqual(res["status"], "error")
        self.assertIn("boom", res["error"])

    def test_generator_error_then_success(self):
        res, _c = run([llm.LLMError("boom"), gen_out(), solve_out(), verify_out()])
        self.assertEqual(res["status"], "ok")

    def test_verifier_error_is_not_a_post(self):
        res, _c = run(
            [
                gen_out(),
                solve_out(),
                llm.LLMError("verify down"),
                gen_out("Boshqa masala: $2x=8$ bo'lsa, $x$ ni toping."),
                solve_out(),
                llm.LLMError("verify down"),
            ]
        )
        self.assertNotEqual(res["status"], "ok")
        self.assertNotIn("post_text", res)

    def test_solver_changed_the_reading_is_rejected(self):
        res, _c = run(
            [
                gen_out(),
                solve_out(reading_changed=True),
                verify_out(),
                gen_out("Boshqa masala: $2x=8$ bo'lsa, $x$ ni toping."),
                solve_out(reading_changed=True),
                verify_out(),
            ]
        )
        self.assertEqual(res["status"], "empty")

    def test_bad_layout_of_the_problem_is_rejected_before_solving(self):
        long_f = "$" + "x" * 45 + "$"
        res, calls = run(
            [gen_out(f"Hisoblang: {long_f}"), gen_out(f"Hisoblang: {long_f} qiymatini.")]
        )
        self.assertEqual(res["status"], "empty")
        self.assertTrue(all(c[0] == "gen" for c in calls))

    def test_solution_that_does_not_fit_a_phone_is_rejected(self):
        wide = SOLUTION + "\n\n$$" + "a" * 45 + "$$"
        kinds = []

        def fake(model, system, text, schema, images=(), timeout=0):
            props = schema.get("properties", {})
            kind = (
                "gen"
                if "statement" in props
                else "verify"
                if "verdict" in props
                else "solve"
                if "figures" in props
                else "repair"
            )
            kinds.append(kind)
            llm.last_usage = {"cost": 0.01}
            if kind == "gen":
                return gen_out(
                    STATEMENT if len(kinds) < 3 else "Boshqa masala: $2x=8$ bo'lsa, $x$ ni toping."
                )
            if kind == "verify":
                return verify_out()
            return solve_out(message=wide) if kind == "solve" else {"message": wide}

        with mock.patch.object(llm, "run", side_effect=fake):
            res = daily.generate_daily("2026-11-16", [])
        self.assertNotEqual(res["status"], "ok")
        self.assertNotIn("solution", res)
        self.assertIn("repair", kinds)

    def test_forced_topic(self):
        _res, calls = run([gen_out(), solve_out(), verify_out()], topic="probability")
        self.assertIn("probability", calls[0][2])


if __name__ == "__main__":
    unittest.main()
