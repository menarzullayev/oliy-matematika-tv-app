"""Compare the cost `claude -p` reports with the official per-token prices.

For each model alias: run the same real solve+verify pipeline on one picture, capture the token usage of every
call (llm.last_usage) and recompute the cost from the OFFICIAL price table below. Also asks the CLI which exact
model ids the aliases resolve to (modelUsage keys).
    python tests/price_check.py
"""

import json
import os
import subprocess
import sys
from pathlib import Path

for k in [k for k in os.environ if k.startswith(("ANTHROPIC_", "CLAUDE_"))]:
    del os.environ[k]
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import (  # noqa: E402  (the script adds its package folder to sys.path first)
    llm,
    product,
)

# USD per million tokens (https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-11-14)
OFFICIAL = {
    "opus": {
        "name": "Claude Opus 5.5",
        "in": 4.0,
        "out": 20.0,
        "w5m": 5.0,
        "w1h": 8.0,
        "hit": 0.20,
    },
    "sonnet": {
        "name": "Claude Sonnet 5.5",
        "in": 2.0,
        "out": 10.0,
        "w5m": 2.5,
        "w1h": 4.0,
        "hit": 0.10,
    },
    "haiku": {
        "name": "Claude Haiku 5.5",
        "in": 0.10,
        "out": 0.50,
        "w5m": 0.125,
        "w1h": 0.20,
        "hit": 0.01,
    },
}
IMG = (
    Path(__file__).resolve().parents[3] / "docs" / "qa" / "product-eval" / "evalset" / "e3_det.png"
)


def recompute(model, u, write="w5m"):
    p = OFFICIAL[model]
    return (
        u["input"] * p["in"]
        + u["output"] * p["out"]
        + u["cache_create"] * p[write]
        + u["cache_read"] * p["hit"]
    ) / 1e6


calls = []
_orig = llm.run


def spy(model, *a, **k):
    llm.last_usage = None
    try:
        return _orig(model, *a, **k)
    finally:
        if llm.last_usage:
            calls.append((model, dict(llm.last_usage)))


llm.run = spy

report = {"model_ids": {}, "runs": {}}
for alias in OFFICIAL:
    # which model ids does the alias use?
    # S603/S607: fixed argv for the claude CLI on PATH (the operator runs this script); the prompt goes via stdin.
    p = subprocess.run(  # noqa: S603
        [  # noqa: S607
            "claude",
            "-p",
            "--model",
            alias,
            "--tools",
            "",
            "--setting-sources",
            "",
            "--no-session-persistence",
            "--output-format",
            "json",
        ],
        input="Reply with the single word: ok",
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=180,
    )
    try:
        j = json.loads(p.stdout)
        report["model_ids"][alias] = list((j.get("modelUsage") or {}).keys())
    except Exception:
        report["model_ids"][alias] = ["?"]
    calls.clear()
    r = product._solve_once([str(IMG)], "", models={"solve": alias, "verify": alias})
    rows = []
    for (m, u), st in zip(calls, r["stages"], strict=False):
        rows.append(
            {
                "stage": st["stage"],
                "model": m,
                "tokens": {k: u[k] for k in ("input", "cache_create", "cache_read", "output")},
                "reported": round(u["cost"], 5),
                "official_5m": round(recompute(m, u, "w5m"), 5),
                "official_1h": round(recompute(m, u, "w1h"), 5),
            }
        )
    report["runs"][alias] = {"status": r["status"], "rows": rows}
    print(alias, json.dumps(report["model_ids"][alias]), flush=True)

out = Path(__file__).resolve().parents[3] / "docs" / "qa" / "product-eval" / "price_check.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
print("saved", out)
