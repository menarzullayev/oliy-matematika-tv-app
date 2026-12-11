"""Router accuracy: Haiku-first with Sonnet cascade on a labelled set (difficulty cases + hand-written messages + eval pictures).

    python tests/eval_router.py --out ../../docs/qa/product-eval/router_eval.jsonl [--no-images] [--workers 4]

RAW jsonl goes to --out (one line per message); the aggregate is printed. Labels are the author's judgement
(intent, language/script, subject); a row is "task missed" when a solve message ends as chat/off_topic/unclear.
"""

import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

for k in [k for k in os.environ if k.startswith(("ANTHROPIC_", "CLAUDE_"))]:
    del os.environ[k]
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from difficulty_cases import CASES as DIFF  # noqa: E402

from aisolver import router  # noqa: E402

# (text, intent, language, subject)
MSGS = [
    ("Assalomu alaykum", "chat", "uz-latn", "none"),
    ("Rahmat, juda yordam berdingiz!", "chat", "uz-latn", "none"),
    ("Bu bot nima qila oladi?", "chat", "uz-latn", "none"),
    ("Salom, qalaysiz", "chat", "uz-latn", "none"),
    ("Ассалому алайкум", "chat", "uz-cyrl", "none"),
    ("Раҳмат, жуда яхши экан", "chat", "uz-cyrl", "none"),
    ("Привет! Ты кто?", "chat", "ru", "none"),
    ("Спасибо большое", "chat", "ru", "none"),
    ("Hello, thanks for the help", "chat", "en", "none"),
    ("Yordam bering", "unclear", "uz-latn", "none"),
    ("Xato bu", "unclear", "uz-latn", "none"),
    ("Tashlang unda", "unclear", "uz-latn", "none"),
    ("Буни ечиб беринг", "unclear", "uz-cyrl", "none"),
    ("Помогите пожалуйста", "unclear", "ru", "none"),
    ("bu nima?", "unclear", "uz-latn", "none"),
    ("Bitcoin sotib olish kerakmi?", "off_topic", "uz-latn", "none"),
    ("Eng arzon taksi nomerini bering", "off_topic", "uz-latn", "none"),
    ("Подпишись на мой канал, быстрый заработок", "off_topic", "ru", "none"),
    ("Who will win the election?", "off_topic", "en", "none"),
    ("Kino tavsiya qiling", "off_topic", "uz-latn", "none"),
    ("Ҳозир об-ҳаво қандай?", "off_topic", "uz-cyrl", "none"),
    ("3x + 5 = 20 ni yeching", "solve", "uz-latn", "math"),
    ("x^2 - 5x + 6 = 0", "solve", "uz-latn", "math"),
    ("Tekshirib bering: 2+2*2=8 to'g'rimi?", "solve", "uz-latn", "math"),
    (
        "Massasi 2 kg jism 5 m/s^2 tezlanish bilan harakatlanadi. Kuchni toping",
        "solve",
        "uz-latn",
        "physics",
    ),
    ("25 g NaOH necha mol bo'ladi? M(NaOH)=40", "solve", "uz-latn", "chemistry"),
    ("Ikkita zar tashlanganda yig'indi 7 bo'lish ehtimoli?", "solve", "uz-latn", "math"),
    ("Тенгламани ечинг: 2x - 7 = 15", "solve", "uz-cyrl", "math"),
    ("∫ x² dx ни ҳисобланг", "solve", "uz-cyrl", "math"),
    ("Решите уравнение x^2 - 4x + 3 = 0", "solve", "ru", "math"),
    ("Найдите производную sin(x)*x^2", "solve", "ru", "math"),
    (
        "Тело массой 3 кг падает с высоты 20 м. Найдите скорость в конце падения",
        "solve",
        "ru",
        "physics",
    ),
    ("Solve 2x + 3 = 11 and check the answer", "solve", "en", "math"),
    ("Diskriminant nima va nima uchun kerak?", "explain", "uz-latn", "math"),
    ("Nega 0 ga bo'lib bo'lmaydi?", "explain", "uz-latn", "math"),
    ("Viyet teoremasini tushuntirib bering", "explain", "uz-latn", "math"),
    ("Hosila geometrik ma'nosi nima?", "explain", "uz-latn", "math"),
    ("Нега нолга бўлиб бўлмайди?", "explain", "uz-cyrl", "math"),
    ("Объясните, что такое предел функции", "explain", "ru", "math"),
    ("Why is the derivative of a constant zero?", "explain", "en", "math"),
    ("Ohm qonunini oddiy tushuntiring", "explain", "uz-latn", "physics"),
    ("Menga kvadrat tenglamalardan 5 ta mashq tuzib bering", "create", "uz-latn", "math"),
    ("Logarifm bo'yicha 10 talik test tuzing", "create", "uz-latn", "math"),
    ("Прогрессиялар бўйича 5 та масала ўйлаб топинг", "create", "uz-cyrl", "math"),
    ("Составьте 5 задач на тему вероятность", "create", "ru", "math"),
    ("Give me 3 practice problems on integrals", "create", "en", "math"),
    ("Kimyodan mol hisoblashga 5 ta masala yarating", "create", "uz-latn", "chemistry"),
]


def labelled():
    rows = [
        {
            "id": f"diff_{c[1]}",
            "text": c[2],
            "images": [],
            "intent": "solve",
            "language": "uz-latn",
            "subject": "math",
        }
        for c in DIFF
    ]
    rows += [
        {"id": f"msg{i:02d}", "text": t, "images": [], "intent": it, "language": lg, "subject": sj}
        for i, (t, it, lg, sj) in enumerate(MSGS)
    ]
    return rows


def picture_rows():
    from eval_models import CASES

    out = []
    for case, (imgs, text, *_rest) in CASES.items():
        if imgs:
            # inside a git worktree eval_models' relative EVAL root misses docs/: fall back to AISOLVER_EVAL_DOCS (the main checkout's docs/)
            docs = os.environ.get("AISOLVER_EVAL_DOCS")
            paths = [str(p) for p in imgs]
            if docs and not all(Path(p).exists() for p in paths):
                paths = [
                    str(Path(docs) / "qa" / "product-eval" / Path(p).parent.name / Path(p).name)
                    for p in paths
                ]
            out.append(
                {
                    "id": f"pic_{case}",
                    "text": text or "",
                    "images": paths,
                    "intent": "solve",
                    "language": None,
                    "subject": None,
                }
            )
    return out


def one(row):
    r = router.route(row["text"], row["images"])
    return {
        **row,
        "got": {
            k: r.get(k)
            for k in (
                "status",
                "intent",
                "subject",
                "language",
                "confidence",
                "model",
                "cascaded",
                "cascade_reason",
                "first",
                "cost_usd",
                "seconds",
            )
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--no-images", action="store_true")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    rows = labelled() + ([] if a.no_images else picture_rows())
    with ThreadPoolExecutor(a.workers) as ex:
        res = list(ex.map(one, rows))
    Path(a.out).write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in res), encoding="utf-8"
    )
    ok = [r for r in res if r["got"]["status"] == "route"]
    n = len(ok)

    def acc(pred):
        return f"{sum(1 for r in ok if pred(r))}/{n}"

    def final_ok(r):
        return r["got"]["intent"] == r["intent"]

    def first_intent(r):
        return (r["got"].get("first") or {}).get("intent") or r["got"]["intent"]

    print("rows", len(res), "errors", len(res) - n)
    print("intent accuracy (final, Haiku-first + Sonnet on doubt):", acc(final_ok))
    print(
        "intent accuracy (Haiku first answer only):", acc(lambda r: first_intent(r) == r["intent"])
    )
    no_task = ("chat", "off_topic", "unclear")
    solve_rows = [r for r in ok if r["intent"] == "solve"]
    print(
        "solve messages ending as no-task: final",
        sum(1 for r in solve_rows if r["got"]["intent"] in no_task),
        "/",
        len(solve_rows),
        "| Haiku first",
        sum(1 for r in solve_rows if first_intent(r) in no_task),
        "/",
        len(solve_rows),
    )
    lab = [r for r in ok if r["language"]]
    print(
        "language accuracy:",
        sum(1 for r in lab if r["got"]["language"] == r["language"]),
        "/",
        len(lab),
    )
    sub = [r for r in ok if r["subject"]]
    print(
        "subject accuracy:",
        sum(1 for r in sub if r["got"]["subject"] == r["subject"]),
        "/",
        len(sub),
    )
    print("cascade rate:", sum(1 for r in ok if r["got"]["cascaded"]), "/", n)
    print(
        "total cost ${:.4f}, per message ${:.5f}".format(
            sum(r["got"]["cost_usd"] or 0 for r in res),
            sum(r["got"]["cost_usd"] or 0 for r in res) / max(1, len(res)),
        )
    )
    from collections import Counter

    print(
        "confusions:",
        dict(Counter((r["intent"], r["got"]["intent"]) for r in ok if not final_ok(r))),
    )


if __name__ == "__main__":
    main()
