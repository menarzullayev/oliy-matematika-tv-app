"""How should the "Batafsil" button produce the full version? Three ways on 10 cases (pipeline sonnet:opus).

 A  expand : short solution -> Sonnet expands it when the button is pressed (no re-solve)
 B  both   : one solve call produces SHORT + ===BATAFSIL=== + FULL (always paid)
 C  scratch: a fresh solve with the FULL instructions
Metrics: extra cost of the button (A: expansion; B: both minus short; C: whole new solve), length, unexplained values and clarity
(Sonnet judge), and CONSISTENCY with the short answer (Sonnet judge: same values / same final answer?).
    python tests/eval_batafsil.py --out ../../docs/qa/product-eval/batafsil_eval.jsonl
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
from eval_models import CASES as IMG  # noqa: E402
from eval_style import judge  # noqa: E402

from aisolver import llm  # noqa: E402
from aisolver.product import expand_solution, solve_task  # noqa: E402

PICK = [
    "syn1_limit",
    "syn3_det",
    "real1_modul",
    "real3_aylana",
    "real4_param",
    "real7_tok",
    "L5c",
    "L7a",
    "L8a",
    "L6b",
]
CONS_SCHEMA = {
    "type": "object",
    "required": ["consistent", "issues"],
    "properties": {
        "consistent": {"type": "boolean"},
        "issues": {"type": "array", "items": {"type": "string"}},
    },
}
CONS_PROMPT = (
    "Two solutions of the same task are given: SHORT and FULL. Return consistent=true only if every intermediate value, every "
    "step result and the final answer agree (the full one may add explanations and algebra). List any disagreement in issues. JSON only."
)


def inputs(name):
    if name in IMG:
        imgs, text, _, _ = IMG[name]
        return [str(p) for p in imgs], text
    for _lvl, cid, stmt, _ans, _how in DIFF:
        if cid == name:
            return [], stmt
    raise KeyError(name)


def consistent(short, full):
    llm.last_usage = None
    try:
        r = llm.run(
            "sonnet",
            CONS_PROMPT,
            f"SHORT:\n{short[:4000]}\n\nFULL:\n{full[:7000]}",
            CONS_SCHEMA,
            (),
            180,
        )
        return (
            bool(r["consistent"]),
            [str(x)[:80] for x in r["issues"]],
            float((llm.last_usage or {}).get("cost", 0) or 0),
        )
    except llm.LLMError:
        return None, [], 0.0


def measure(kind, short_msg, full_msg, statement, extra_cost, secs):
    un, clear, _ = judge(statement, full_msg)
    ok, issues, _ = consistent(short_msg, full_msg)
    return {
        "kind": kind,
        "chars": len(full_msg),
        "extra_cost": round(extra_cost, 4),
        "seconds": secs,
        "n_unexplained": None if un is None else len(un),
        "clear": clear,
        "consistent": ok,
        "issues": issues,
    }


def one(name):
    imgs, text = inputs(name)
    models = {"solve": "sonnet", "verify": "opus"}
    s = solve_task(imgs, text, models=models, escalate_to="", style="short")
    if s["status"] != "solved":
        return {"case": name, "error": s["status"]}
    stmt = s.get("problem_statement") or text
    short = s["message"]
    out = {"case": name, "short_chars": len(short), "short_cost": s["cost_usd"], "variants": []}
    a = expand_solution(stmt, short)
    out["variants"].append(
        measure("A_expand", short, a["message"], stmt, a["cost_usd"], a["seconds"])
    )
    b = solve_task(imgs, text, models=models, escalate_to="", style="both")
    if b["status"] == "solved" and "===BATAFSIL===" in b["message"]:
        bs, bf = [x.strip() for x in b["message"].split("===BATAFSIL===", 1)]
        v = measure("B_both", bs, bf, stmt, b["cost_usd"] - s["cost_usd"], b["seconds"])
        v["short_part_chars"] = len(bs)
        out["variants"].append(v)
    else:
        out["variants"].append(
            {
                "kind": "B_both",
                "error": b["status"] + ("" if b["status"] != "solved" else " (marker missing)"),
            }
        )
    c = solve_task(imgs, text, models=models, escalate_to="", style="full")
    if c["status"] == "solved":
        out["variants"].append(
            measure("C_scratch", short, c["message"], stmt, c["cost_usd"], c["seconds"])
        )
    else:
        out["variants"].append({"kind": "C_scratch", "error": c["status"]})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    with ThreadPoolExecutor(5) as ex, open(a.out, "w", encoding="utf-8") as f:
        for r in ex.map(one, PICK):
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
            f.flush()
            print(
                r["case"],
                [
                    (v["kind"], v.get("chars"), v.get("extra_cost"), v.get("consistent"))
                    for v in r.get("variants", [])
                ]
                or r,
                flush=True,
            )


if __name__ == "__main__":
    main()
