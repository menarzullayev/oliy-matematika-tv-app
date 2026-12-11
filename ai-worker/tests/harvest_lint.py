"""Harvest the answers the SOLVER writes BEFORE any repair: which lint rules fire and how often (solve stage only, no verify/repair).

    python tests/harvest_lint.py --out ../../docs/qa/product-eval/lint_harvest.jsonl [--limit 100]
Inputs: difficulty cases (text, levels 1-10), the 16 eval cases, and real pictures from the tg-solver media archive.
Output line: case, style, n_problems, problems (strings), before (the raw message, only when it has problems), chars.
"""

import argparse
import glob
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
from eval_models import CASES as IMG  # noqa: E402

from aisolver import llm  # noqa: E402
from aisolver.lint import lint_reply  # noqa: E402
from aisolver.product import SOLVE_SCHEMA, _solve_system  # noqa: E402

CHAT = "<chat>\nNEW id=1 Student{cap} {img}\n</chat>\n\nMode: task (applies to the NEW message)."


def inputs(limit):
    out = []
    for lvl, cid, stmt, _ans, _how in DIFF:
        if isinstance(lvl, int):
            out.append((cid, [], stmt))
    for name, (imgs, text, _kind, _pats) in IMG.items():
        out.append((name, [str(p) for p in imgs], text))
    for p in sorted(glob.glob(os.path.expanduser("~/.tg-solver/media/*.jpg")))[:60]:
        out.append(("tg_" + Path(p).stem[:30], [p], ""))
    return out[:limit]


def one(a):
    name, imgs, text = a
    chat = CHAT.format(cap=(": " + text) if text else ":", img="[image 1]" if imgs else "")
    llm.last_usage = None
    try:
        r = llm.run("sonnet", _solve_system("short"), chat, SOLVE_SCHEMA, imgs, 300)
    except llm.LLMError as e:
        return {"case": name, "error": str(e)[:100]}
    cost = float((llm.last_usage or {}).get("cost", 0) or 0)
    if r.get("status") != "solved":
        return {"case": name, "status": r.get("status"), "cost": cost}
    msg = r["message"]
    p = lint_reply(msg, "uz")
    return {
        "case": name,
        "status": "solved",
        "n_problems": len(p),
        "problems": p[:12],
        "chars": len(msg),
        "cost": cost,
        "before": msg if p else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=100)
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    jobs = inputs(a.limit)
    print(len(jobs), "runs", flush=True)
    with ThreadPoolExecutor(a.workers) as ex, open(a.out, "w", encoding="utf-8") as f:
        for r in ex.map(one, jobs):
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
            f.flush()


if __name__ == "__main__":
    main()
