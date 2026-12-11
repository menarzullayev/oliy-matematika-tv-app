"""Opus re-check of ONE already delivered solution (a user pressed thumbs-down -> "Noto'g'ri javob").

Reuses the pipeline's independent verify stage (same prompt, same schema, same `llm.run`): the checker solves the task
itself and compares. No Telegram, no state: `api/scripts/ai-recheck.mjs` hands over the stored statement + solution and
gets a verdict plus the cost (the script adds the cost to the original job, so it stays under the existing job kind).

    python -m aisolver.recheck --statement-file s.txt --solution-file m.md --out r.json
"""

import argparse
import json
import os
import sys
from pathlib import Path

from . import llm
from .schemas import VERIFY_SCHEMA

ROOT = Path(__file__).resolve().parent.parent


def _verify_system() -> str:
    return (ROOT / "prompts" / "verify.md").read_text(encoding="utf-8")


def recheck_solution(
    statement: str, solution: str, model: str | None = None, timeout: int | None = None
) -> dict:
    """Never raises for model-side problems: {"status": "ok"|"error", "verdict", "issues", "independent_answer", "cost_usd"}."""
    model = (
        model
        or os.environ.get("AISOLVER_RECHECK_MODEL")
        or os.environ.get("AISOLVER_VERIFY_MODEL", "opus")
    )
    timeout = timeout or int(os.environ.get("AISOLVER_VERIFY_TIMEOUT", "150"))
    statement = (statement or "").strip()
    solution = (solution or "").strip()
    if not statement or not solution:
        return {"status": "error", "error": "empty_input", "cost_usd": 0.0}
    chat = "<chat>\nNEW id=1 Student: " + statement + "\n</chat>"
    user = (
        f"{chat}\n\nMode: task\n<solution>\nTask as read: {statement}\n\n{solution}\n</solution>\n\n"
        "No drawing accompanies this reply; set figure_ok to true and bad_figures to []."
    )
    llm.last_usage = None
    try:
        v = llm.run(model, _verify_system(), user, VERIFY_SCHEMA, (), timeout)
    except llm.LLMError as e:
        cost = float((llm.last_usage or {}).get("cost", 0) or 0)
        return {"status": "error", "error": str(e)[:300], "cost_usd": round(cost, 4)}
    cost = float((llm.last_usage or {}).get("cost", 0) or 0)
    return {
        "status": "ok",
        "verdict": v["verdict"],
        "issues": str(v.get("issues", ""))[:500],
        "independent_answer": str(v.get("independent_answer", ""))[:300],
        "statement_matches": bool(v.get("statement_matches", True)),
        "model": model,
        "cost_usd": round(cost, 4),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Opus re-check of one delivered solution")
    ap.add_argument("--statement-file", required=True)
    ap.add_argument("--solution-file", required=True)
    ap.add_argument("--out")
    a = ap.parse_args()
    res = recheck_solution(
        Path(a.statement_file).read_text(encoding="utf-8"),
        Path(a.solution_file).read_text(encoding="utf-8"),
    )
    out = json.dumps(res, ensure_ascii=False, indent=2)
    if a.out:
        Path(a.out).write_text(out, encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(out)
    return 0 if res["status"] == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
