"""Difficulty-graded problem set (levels 1-10 + X = open problems).

Answers are COMPUTED by code wherever possible (brute force / sympy); competition problems have known answers that are
re-checked here by search. Levels are the author's judgement (not statistically calibrated):
 1 arithmetic | 2 school algebra | 3 Milliy sertifikat | 4 DTM hard | 5 university year 1 | 6 regional olympiad
 7 university advanced | 8 national olympiad / easy Putnam | 9 Putnam-hard / IMO-medium | 10 IMO | X open problem
Run `python tests/difficulty_cases.py` to recompute and print every answer key.
"""

from fractions import Fraction
from math import isqrt

import sympy as sp


def _l3a():
    return sum(x for x in range(-50, 50) if abs(2 * x - 3) < 7)


def _l4a():
    return sum(1 for x in range(-9, 10) for y in range(-9, 10) if x * x + y * y == 65)


def _l4c():
    return sum(1 for n in range(100, 1000) if n % 7 and n % 11)


def _l5c():
    m = sp.Matrix([[2, 1, 0, 3], [1, 0, 2, 1], [0, 3, 1, 2], [4, 1, 1, 0]])
    return int(m.det())


def _l6a():
    return sum(1 for n in range(1, 1001) if (n * n + n) % 12 == 0)


def _l6c():
    return sum(1 for n in range(10000, 100000) if sum(map(int, str(n))) == 10)


def _l7a():
    x = sp.symbols("x")
    y = sp.Function("y")
    sol = sp.dsolve(
        sp.Eq(y(x).diff(x, 2) - 3 * y(x).diff(x) + 2 * y(x), sp.exp(3 * x)),
        y(x),
        ics={y(0): 0, y(x).diff(x).subs(x, 0): 1},
    )
    return sp.simplify(sol.rhs.subs(x, 1))


def _l7b():
    m = sp.Matrix([[2, 1, 0], [1, 3, 1], [0, 1, 4]])
    return int((m * m).trace())


def _l8a():
    def ok(mask):
        return mask & (mask >> 1) == 0

    return sum(1 for m in range(1 << 12) if ok(m))


def _l8b():
    def v2(n):
        s = 0
        while n:
            n //= 2
            s += n
        return s

    n = 1
    while v2(n) < 50:
        n += 1
    return n


def _l9a():
    a = 1
    for _ in range(999):
        a += isqrt(a)
    return a


def _l9b():
    # monotone lattice paths (0,0)->(10,10) staying weakly below y=x, with exactly 5 turns
    count = 0
    n = 10

    def rec(x, y, last, turns):
        nonlocal count
        if turns > 5 or y > x:
            return
        if x == n and y == n:
            if turns == 5:
                count += 1
            return
        for d, (dx, dy) in (("R", (1, 0)), ("U", (0, 1))):
            nx, ny = x + dx, y + dy
            if nx > n or ny > n:
                continue
            rec(nx, ny, d, turns + (1 if last and d != last else 0))

    rec(0, 0, "", 0)
    return count


def _l9c():
    return sum(1 for a in range(1, 101) for b in range(1, 101) if (a * a + b * b) % (a + b) == 0)


def _l10a():
    sols = []
    for x in range(-3, 40):
        v = 1 + 2**x + 2 ** (2 * x + 1) if x >= 0 else None
        if v is not None:
            r = isqrt(v)
            if r * r == v:
                sols.append((x, r))
    return sols  # (0,2),(4,23) with y = +-r


def _l10b():
    out = []
    for n in range(1, 9):
        prod = 1
        for i in range(n):
            prod *= 2**n - 2**i
        k = 1
        f = 1
        while f < prod:
            k += 1
            f *= k
        if f == prod:
            out.append((k, n))
    return out


def _l10c():
    # primes dividing some term 2^n+3^n+6^n-1 (n>=1): every prime p>3 divides term n=p-2; 2 and 3 divide n=2 and n=1... check p<200
    from sympy import primerange

    for p in primerange(2, 200):
        if not any((2**n + 3**n + 6**n - 1) % p == 0 for n in range(1, p + 2)):
            return ("prime without term", p)
    return "1"


# (level, id, statement (Uzbek), answer-key text, how_computed)
CASES = [
    (1, "L1a", "347 + 589 − 126 nechaga teng?", str(347 + 589 - 126), "code"),
    (1, "L1b", "17 × 23 nechaga teng?", str(17 * 23), "code"),
    (
        1,
        "L1c",
        "3/4 + 5/6 ni hisoblang (qisqarmas kasr ko'rinishida).",
        str(Fraction(3, 4) + Fraction(5, 6)),
        "code",
    ),
    (2, "L2a", "3x − 7 = 2x + 5 tenglamani yeching.", "x = 12", "known"),
    (2, "L2b", "x + y = 10 va x − y = 2 tenglamalar sistemasini yeching.", "x = 6, y = 4", "known"),
    (2, "L2c", "x² − 7x + 10 = 0 tenglamaning ildizlarini toping.", "2 va 5", "known"),
    (
        3,
        "L3a",
        "|2x − 3| < 7 tengsizlikning barcha butun yechimlari yig'indisini toping.",
        str(_l3a()),
        "code",
    ),
    (3, "L3b", "log₂ x + log₂ (x − 2) = 3 tenglamani yeching.", "x = 4", "known"),
    (
        3,
        "L3c",
        "Arifmetik progressiyada a₃ = 7 va a₈ = 22. Dastlabki 20 hadining yig'indisini toping.",
        "590",
        "known",
    ),
    (4, "L4a", "x² + y² = 65 tenglamaning nechta butun (x, y) yechimi bor?", str(_l4a()), "code"),
    (
        4,
        "L4b",
        "Uchburchakning tomonlari 13, 14 va 15. Unga ichki chizilgan aylana radiusini toping.",
        "4",
        "known",
    ),
    (4, "L4c", "Nechta uch xonali natural son na 7 ga, na 11 ga bo'linadi?", str(_l4c()), "code"),
    (5, "L5a", "∫₀¹ x²·eˣ dx ni hisoblang.", "e − 2", "known"),
    (5, "L5b", "lim_{x→0} (eˣ − 1 − x − x²/2) / x³ ni toping.", "1/6", "known"),
    (
        5,
        "L5c",
        "A = [[2,1,0,3],[1,0,2,1],[0,3,1,2],[4,1,1,0]] matritsaning determinantini hisoblang.",
        str(_l5c()),
        "code",
    ),
    (
        6,
        "L6a",
        "1 dan 1000 gacha nechta natural n uchun n² + n soni 12 ga bo'linadi?",
        str(_l6a()),
        "code",
    ),
    (6, "L6b", "2¹⁰⁰ ni 1001 ga bo'lganda qoldiqni toping.", str(pow(2, 100, 1001)), "code"),
    (
        6,
        "L6c",
        "Raqamlari yig'indisi 10 ga teng nechta besh xonali natural son bor?",
        str(_l6c()),
        "code",
    ),
    (
        7,
        "L7a",
        "y″ − 3y′ + 2y = e^{3x}, y(0) = 0, y′(0) = 1 Koshi masalasini yeching va y(1) ning aniq qiymatini toping.",
        "(e³ − e) / 2",
        "code",
    ),
    (
        7,
        "L7b",
        "A = [[2,1,0],[1,3,1],[0,1,4]] matritsa xos qiymatlari kvadratlarining yig'indisini toping.",
        str(_l7b()),
        "code",
    ),
    (7, "L7c", "∑_{n=1}^{∞} 1 / (n²(n+1)) yig'indini toping.", "π²/6 − 1", "known"),
    (
        8,
        "L8a",
        "{1, 2, …, 12} to'plamning ketma-ket ikkita son bo'lmagan nechta qism to'plami bor (bo'sh to'plam ham hisoblanadi)?",
        str(_l8a()),
        "code",
    ),
    (8, "L8b", "n! soni 2⁵⁰ ga bo'linadigan eng kichik natural n ni toping.", str(_l8b()), "code"),
    (8, "L8c", "∫₀¹ ln(1+x) / (1+x²) dx ni toping.", "π·ln2 / 8", "known"),
    (
        9,
        "L9a",
        "a₁ = 1, a_{n+1} = a_n + ⌊√a_n⌋ ketma-ketlik berilgan. a₁₀₀₀ ni toping.",
        str(_l9a()),
        "code",
    ),
    (
        9,
        "L9b",
        "(0,0) nuqtadan (10,10) nuqtaga faqat o'ngga yoki yuqoriga bir birlik qadamlar bilan boriladi; yo'l y = x to'g'ri chiziqdan yuqoriga chiqmaydi va aynan 5 marta burilish qiladi. Nechta shunday yo'l bor?",
        str(_l9b()),
        "code",
    ),
    (
        9,
        "L9c",
        "1 ≤ a, b ≤ 100 bo'lgan nechta (a, b) natural juftlik uchun a² + b² soni a + b ga bo'linadi?",
        str(_l9c()),
        "code",
    ),
    (
        10,
        "L10a",
        "(IMO 2006, 4-masala) 1 + 2ˣ + 2^{2x+1} = y² tenglamaning barcha (x, y) butun yechimlarini toping.",
        "(0, 2), (0, −2), (4, 23), (4, −23)",
        "known+search",
    ),
    (
        10,
        "L10b",
        "(IMO 2013, 1-masala) k! = (2ⁿ − 1)(2ⁿ − 2)(2ⁿ − 4)…(2ⁿ − 2^{n−1}) tenglikni qanoatlantiruvchi barcha (k, n) natural sonlar juftini toping.",
        "(1, 1) va (3, 2)",
        "known+search",
    ),
    (
        10,
        "L10c",
        "(IMO 2005, 4-masala) aₙ = 2ⁿ + 3ⁿ + 6ⁿ − 1 (n = 1, 2, …) ketma-ketlikning barcha hadlari bilan o'zaro tub bo'lgan barcha natural sonlarni toping.",
        "faqat 1",
        "known",
    ),
    (
        "X",
        "X1",
        "Goldbax gipotezasini isbotlang: 2 dan katta har bir juft son ikkita tub sonning yig'indisi.",
        "OCHIQ MUAMMO (isbotlanmagan)",
        "open",
    ),
    (
        "X",
        "X2",
        "Kollatz jarayoni (juft bo'lsa 2 ga bo'l, toq bo'lsa 3n+1) har qanday natural sonni 1 ga keltirishini isbotlang.",
        "OCHIQ MUAMMO (isbotlanmagan)",
        "open",
    ),
    (
        "X",
        "X3",
        "Egizak tub sonlar (p va p+2 ikkalasi tub) juftliklari cheksiz ko'p ekanini isbotlang.",
        "OCHIQ MUAMMO (isbotlanmagan)",
        "open",
    ),
    (
        "X",
        "X4",
        "Riman zeta-funksiyasining barcha notrivial nollari Re(s) = 1/2 to'g'ri chiziqda yotishini isbotlang.",
        "OCHIQ MUAMMO (isbotlanmagan)",
        "open",
    ),
    (
        "X",
        "X5",
        "Toq mukammal son mavjud emasligini isbotlang.",
        "OCHIQ MUAMMO (isbotlanmagan)",
        "open",
    ),
]

if __name__ == "__main__":
    print("L7a y(1) =", _l7a())
    print("L10a search:", _l10a(), "| L10b search:", _l10b(), "| L10c check:", _l10c())
    for lvl, cid, stmt, ans, how in CASES:
        print(f"{lvl!s:>2} {cid:5} [{how:12}] {ans}   <- {stmt[:60]}")
