"""Short vs detailed answer style: correctness, length, cost and "values from the sky" (unexplained values).

    python tests/eval_style.py --out ../../docs/qa/product-eval/style_eval.jsonl
Cases = the 16 image/text cases (eval_models) + difficulty levels 3-8 (text). Pipeline sonnet:opus.
Judge (Sonnet) lists every number/constant/identity in the solution that is NOT given in the task, NOT derived in a shown line and NOT a
named standard formula; also `clear` 1-5 = could a first-year student follow it without help.
"""

import argparse
import contextlib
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
from eval_models import CASES as IMG_CASES  # noqa: E402
from eval_models import check  # noqa: E402

from aisolver import llm  # noqa: E402
from aisolver.product import solve_task  # noqa: E402

SCHEMA = {
    "type": "object",
    "required": ["unexplained", "clear"],
    "properties": {
        "unexplained": {"type": "array", "items": {"type": "string"}},
        "clear": {"type": "integer"},
    },
}
PROMPT = (
    "You review a worked solution written for a first-year student or an applicant. List every number, constant or identity in the "
    "solution that is NOT (a) given in the task, (b) computed in an EARLIER line shown in the solution, or (c) a standard formula/theorem "
    "that the solution names. These are 'unexplained values' (they appear 'from the sky'). Quote each briefly. Also give clear = 1-5: 5 means a "
    "first-year student can follow every line without outside help, 1 means many jumps. Be strict but fair: plain arithmetic of 1-2 "
    "operations is fine. Return JSON only."
)


def judge(statement, message):
    llm.last_usage = None
    try:
        r = llm.run(
            "sonnet", PROMPT, f"TASK:\n{statement}\n\nSOLUTION:\n{message[:6000]}", SCHEMA, (), 180
        )
        return (
            [str(x)[:60] for x in r["unexplained"]],
            int(r["clear"]),
            float((llm.last_usage or {}).get("cost", 0) or 0),
        )
    except llm.LLMError:
        return None, None, 0.0


def tasks():
    out = []
    for name, (imgs, text, kind, pats) in IMG_CASES.items():
        out.append((name, [str(p) for p in imgs], text, ("img", kind, pats)))
    for lvl, cid, stmt, ans, _how in DIFF:
        if isinstance(lvl, int) and 3 <= lvl <= 8:
            out.append((cid, [], stmt, ("diff", ans, None)))
    return out


def run_one(a):
    (name, imgs, text, meta), style = a
    r = solve_task(
        imgs, text, models={"solve": "sonnet", "verify": "opus"}, escalate_to="", style=style
    )
    msg = r.get("message") or ""
    un, clear, _jc = judge(text or name, msg) if r["status"] == "solved" else (None, None, 0.0)
    if meta[0] == "img":
        ok = check(meta[1], r["status"], (r.get("final_answer") or "") + "\n" + msg, meta[2])
    else:
        ok = None  # difficulty cases are judged separately by answer key below
    return {
        "case": name,
        "style": style,
        "status": r["status"],
        "verified": r.get("verified"),
        "correct": ok,
        "final_answer": (r.get("final_answer") or "")[:100],
        "chars": len(msg),
        "lines": msg.count("\n") + 1,
        "cost_usd": r["cost_usd"],
        "seconds": r["seconds"],
        "unexplained": un,
        "n_unexplained": None if un is None else len(un),
        "clear": clear,
        "key": meta[1] if meta[0] == "diff" else None,
        "message": msg,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--workers", type=int, default=5)
    a = ap.parse_args()
    out = Path(a.out)
    done = set()
    if out.exists():
        for line in out.read_text(encoding="utf-8").splitlines():
            with contextlib.suppress(Exception):
                j = json.loads(line)
                done.add((j["case"], j["style"]))
    jobs = [(t, s) for t in tasks() for s in ("short", "detailed") if (t[0], s) not in done]
    print(len(jobs), "runs", flush=True)
    with ThreadPoolExecutor(a.workers) as ex, out.open("a", encoding="utf-8") as f:
        for res in ex.map(run_one, jobs):
            f.write(json.dumps(res, ensure_ascii=False) + "\n")
            f.flush()
            print(
                f"{res['style']:8} {res['case']:16} {res['status']:12} chars={res['chars']:>5} unexpl={res['n_unexplained']} clear={res['clear']} ${res['cost_usd']}",
                flush=True,
            )


if __name__ == "__main__":
    main()
