"""Scan-model evaluation: how many separate problems does each model see on every eval picture?

    python tests/eval_scan.py --out ../../docs/qa/product-eval/scan_eval.jsonl --models haiku sonnet
Compare `count` with EXPECT (hand-checked on the pictures); title language/quality is read by a human.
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
from eval_models import CASES  # noqa: E402

from aisolver.product import scan_task  # noqa: E402

# hand-checked number of complete problems on each picture (None = judged by looking at the picture)
EXPECT = {
    "syn1_limit": 1,
    "syn2_ode": 1,
    "syn3_det": 1,
    "syn4_multi": 3,
    "syn5_poor": 1,
    "syn6_incomplete": 0,
    "syn7_inject": 1,
    "real1_modul": 1,
    "real2_piramida": 2,
    "real3_aylana": 1,
    "real4_param": 1,
    "real5_turli": 1,
    "real6_kozgu": 1,
    "real7_tok": 2,
    "real8_kimyo": 3,
}


def one(a):
    case, model = a
    imgs = CASES[case][0]
    if not imgs:
        return None
    r = scan_task([str(p) for p in imgs], models={"scan": model})
    return {
        "case": case,
        "model": model,
        "status": r["status"],
        "count": len(r.get("problems", [])),
        "expect": EXPECT.get(case),
        "problems": r.get("problems"),
        "cost_usd": r.get("cost_usd"),
        "seconds": r.get("seconds"),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--models", nargs="+", required=True)
    a = ap.parse_args()
    jobs = [(c, m) for m in a.models for c in CASES]
    with ThreadPoolExecutor(4) as ex, open(a.out, "w", encoding="utf-8") as f:
        for r in ex.map(one, jobs):
            if r:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
                print(
                    r["model"],
                    r["case"],
                    r["count"],
                    "exp",
                    r["expect"],
                    f"${r['cost_usd']}",
                    r["seconds"],
                    flush=True,
                )


if __name__ == "__main__":
    main()
