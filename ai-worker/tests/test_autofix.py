"""Deterministic layout autofix: it must shorten wide formulas without ever changing a value."""

import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver.autofix import _norm, autofix, split_formula
from aisolver.lint import lint_reply, visible_len

HARVEST = (
    Path(__file__).resolve().parents[3] / "docs" / "qa" / "product-eval" / "lint_harvest.jsonl"
)
WIDE = r"x_1 = 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 = 75 \approx 74.9 \Rightarrow x = 7.5 \Rightarrow y = 15"


class SplitTests(unittest.TestCase):
    def test_wide_display_formula_is_split_and_every_piece_fits(self):
        pieces = split_formula(WIDE)
        self.assertIsNotNone(pieces)
        self.assertGreater(len(pieces), 1)
        self.assertTrue(all(visible_len(p) <= 30 for p in pieces))

    def test_nothing_lost_nothing_added(self):
        pieces = split_formula(WIDE)
        self.assertEqual(_norm("".join(pieces)), _norm(WIDE))

    def test_short_formula_untouched(self):
        self.assertIsNone(split_formula("a+b=c"))

    def test_matrix_is_never_cut(self):
        self.assertIsNone(
            split_formula(r"\begin{vmatrix} " + "1 & 2 \\\\ 3 & 4 " * 6 + r"\end{vmatrix}")
        )

    def test_no_cut_inside_braces_or_left_right(self):
        body = r"\frac{aaaaaaaaaa = bbbbbbbbbb}{cccccccccc = dddddddddd} + \left(eeeeeeeeee = ffffffffff\right) = g"
        pieces = split_formula(body)
        for p in pieces or []:
            self.assertEqual(p.count("{"), p.count("}"))
            self.assertEqual(p.count(r"\left"), p.count(r"\right"))

    def test_spacing_command_never_dangles_before_closing_dollars(self):
        body = r"(\pm1,\pm8),\ (\pm8,\pm1),\ (\pm4,\pm7),\ (\pm7,\pm4)"
        pieces = split_formula(body)
        self.assertIsNotNone(pieces)
        for p in pieces:
            self.assertEqual(len(re.search(r"\\*$", p).group(0)) % 2, 0, p)
        fixed, _ = autofix("**Shart.** Topilsin.\n\n$$" + body + "$$")
        self.assertEqual(lint_reply(fixed, "uz"), [])
        self.assertNotRegex(fixed, r"\\\$\$")

    def test_unbreakable_formula_returns_none(self):
        self.assertIsNone(split_formula(r"\sqrt{" + "a" * 60 + "}"))


class AutofixTests(unittest.TestCase):
    def test_clean_text_is_a_no_op(self):
        t = "**Shart.** $x^2=4$\n\n$$x=\\pm2$$"
        fixed, ch = autofix(t)
        self.assertEqual(fixed, t)
        self.assertEqual(ch, [])

    def test_long_inline_formula_is_lifted_to_display(self):
        t = f"Demak ${WIDE}$ bo'ladi."
        fixed, ch = autofix(t)
        self.assertTrue(ch)
        self.assertNotIn(f"${WIDE}$", fixed.replace("$$", ""))
        self.assertTrue(all(visible_len(m) <= 30 for m in re.findall(r"\$\$(.+?)\$\$", fixed)))

    def test_multiline_block_is_joined(self):
        fixed, _ = autofix("$$\nx=1\n$$")
        self.assertEqual(fixed, "$$x=1$$")

    def test_words_and_numbers_preserved(self):
        t = f"Natija: ${WIDE}$ shuning uchun 42 va 41.9."
        fixed, _ = autofix(t)

        def digits(s):
            return re.findall(r"\d+(?:\.\d+)?", s)

        self.assertEqual(digits(fixed), digits(t))

    def test_never_adds_lint_problems_on_harvested_answers(self):
        if not HARVEST.exists():
            self.skipTest("harvest file missing")

        def kinds(xs):
            return {re.sub(r"line \d+: ", "", x).split(":")[0][:45] for x in xs}

        checked = 0
        for line in HARVEST.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            if not r.get("before"):
                continue
            new, _ = autofix(r["before"])
            before, after = lint_reply(r["before"], "uz"), lint_reply(new, "uz")
            self.assertLessEqual(len(after), len(before), r["case"])
            self.assertLessEqual(kinds(after), kinds(before), r["case"])
            checked += 1
        self.assertGreater(checked, 10)


if __name__ == "__main__":
    unittest.main()
