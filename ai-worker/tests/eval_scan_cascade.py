"""Scan-cascade measurement (workstream H): Sonnet-only vs Haiku-only vs Haiku+Sonnet cascade, live `claude -p`.

    python tests/eval_scan_cascade.py raw   --raw  <private raw.jsonl>             # one look per (case, model); resumable
    python tests/eval_scan_cascade.py live  --live <private live.jsonl>            # real scan_task() cascade, default env
    python tests/eval_scan_cascade.py report --raw ... --live ... --out <public aggregates.jsonl> --md <table.md>

Cases: the 15 hand-labelled eval pictures (EXPECT) + the picture batches of the real group history (gold = Opus n_problems
from group_eval.py, first 3 pictures per batch, the same view the gold labeller had). The raw file contains problem titles of
private group pictures, so it lives under data-private/ (not in git); the public jsonl/markdown hold aggregates only.
Cascade variants (MIN_CONF, MATH_CHECK, scan-0) are replayed OFFLINE from the stored raw looks with the production decision
logic, and the live run checks that the replay reproduces what scan_task() really did.
"""

import argparse
import json
import os
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for _k in [k for k in os.environ if k.startswith(("ANTHROPIC_", "CLAUDE_"))]:
    del os.environ[_k]
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from aisolver import llm, product  # noqa: E402
from aisolver.product import SCAN_PROMPT, SCAN_SCHEMA, math_signature, scan_task  # noqa: E402

PRIVATE = Path(r"D:\Linux\Projects\oliy-matematika-tv\data-private")
CAP = 10  # scan_task keeps at most 10 problems
TAGS = {
    "haiku": ("haiku", "haiku"),
    "haiku2": ("haiku", "haiku"),
    "sonnet": ("sonnet", "sonnet"),
    "opus": ("opus", "opus"),
}


DOCS_EVAL = Path(r"D:\Linux\Projects\oliy-matematika-tv\docs\qa\product-eval")


def _fix(p):
    """eval_models resolves docs/ relative to its own location; in a worktree that is the wrong place."""
    p = Path(p)
    return str(p) if p.exists() else str(DOCS_EVAL / p.parent.name / p.name)


def load_cases():
    from eval_models import CASES
    from eval_scan import EXPECT

    cases = []
    for name, (imgs, *_rest) in CASES.items():
        if imgs:
            cases.append(
                {
                    "case": name,
                    "src": "eval",
                    "images": [_fix(p) for p in imgs],
                    "gold": EXPECT.get(name),
                }
            )
    units = [
        json.loads(line)
        for line in (PRIVATE / "omtv_units.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    gold = {}
    for line in (PRIVATE / "omtv_labels_opus.jsonl").read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        if r.get("label"):
            gold[r["unit"]] = r["label"]["n_problems"]
    for u in units:
        if u["photos"] and u["unit"] in gold:
            cases.append(
                {
                    "case": f"grp{u['unit']}",
                    "src": "group",
                    "images": u["photos"][:3],
                    "gold": gold[u["unit"]],
                }
            )
    return cases


def _look(job):
    case, tag = job
    model = TAGS[tag][0]
    llm.last_usage = None
    t0 = time.time()
    try:
        out = llm.run(model, SCAN_PROMPT, "List the problems.", SCAN_SCHEMA, case["images"], 180)
        err = None
    except llm.LLMError as e:
        out, err = None, str(e)[:120]
    cost = float((llm.last_usage or {}).get("cost", 0) or 0)
    return {
        "case": case["case"],
        "tag": tag,
        "model": model,
        "out": out,
        "error": err,
        "cost": cost,
        "seconds": round(time.time() - t0, 1),
    }


def _live(case):
    llm.last_usage = None
    t0 = time.time()
    r = scan_task(case["images"])
    return {
        "case": case["case"],
        "status": r["status"],
        "model": r.get("model"),
        "cascaded": r.get("cascaded"),
        "reason": r.get("cascade_reason"),
        "math_differs": r.get("math_differs"),
        "problems": r.get("problems"),
        "cost": r.get("cost_usd", 0),
        "seconds": round(time.time() - t0, 1),
    }


def _run_pool(fn, jobs, path, key, workers):
    done = set()
    if path.exists():
        done = {
            key(json.loads(line)) for line in path.read_text(encoding="utf-8").splitlines() if line
        }
    todo = [j for j in jobs if key_of(j, key) not in done]
    print(f"{len(todo)} to run ({len(done)} already done)", flush=True)
    tot = 0.0
    with ProcessPoolExecutor(workers) as ex, path.open("a", encoding="utf-8") as f:
        for i, r in enumerate(ex.map(fn, todo), 1):
            tot += r["cost"]
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
            f.flush()
            if i % 10 == 0:
                print(f"  {i}/{len(todo)} +${tot:.3f}", flush=True)
    print(f"done +${tot:.3f}")


def key_of(job, key):
    probe = (
        {"case": job[0]["case"], "tag": job[1]} if isinstance(job, tuple) else {"case": job["case"]}
    )
    return key(probe)


# ---- offline replay of the production decision logic ------------------------------------------------------------------


def probs_of(out):
    return product._scan_probs(out) if out else []


def titles_flag(probs):
    return any(product.has_math(p["title"]) or any(c.isdigit() for c in p["title"]) for p in probs)


def decide(
    h, s, min_conf=product.SCAN_MIN_CONFIDENCE, math_check=True, scan0=True, use_unsure=True
):
    """Mirror of scan_task(): returns (probs, cascaded, reason, cost, seconds, used_model). h/s are stored looks."""
    cost, secs = h["cost"], h["seconds"]
    if h["error"]:
        why = "first_model_error"
        p1, out1 = [], None
    else:
        out1 = h["out"]
        p1 = probs_of(out1)
        try:
            conf = float(out1.get("confidence", 1))
        except TypeError, ValueError:
            conf = 0.0
        why = None
        if scan0 and not p1:
            why = "scan_0"
        elif (use_unsure and out1.get("unsure") is True) or conf < min_conf:
            why = "unsure"
        elif math_check and titles_flag(p1):
            why = "math_check"
    if not why:
        return p1, False, None, cost, secs, "haiku"
    cost += s["cost"]
    secs += s["seconds"]
    if s["error"]:
        return p1, False, why, cost, secs, "haiku"
    p2 = probs_of(s["out"])
    if why == "math_check" and len(p2) == len(p1) and math_signature(p2) == math_signature(p1):
        return p1, True, why, cost, secs, "haiku"
    return p2, True, why, cost, secs, "sonnet"


def sig_of(probs):
    return tuple(sorted(math_signature(probs).items()))


def metrics(rows):
    """rows: dicts with n, gold, sig, ref_sig, cost, seconds, cascaded."""
    n = len(rows)
    ex = [r for r in rows if r["gold"] is not None]
    cg = lambda g: min(g, CAP)  # noqa: E731
    exact = sum(1 for r in ex if r["n"] == cg(r["gold"]))
    miss0 = sum(1 for r in ex if r["n"] == 0 and r["gold"] > 0)
    under = sum(1 for r in ex if 0 < r["n"] < cg(r["gold"]))
    over = sum(1 for r in ex if r["n"] > cg(r["gold"]))
    false_pos = sum(1 for r in ex if r["n"] > 0 and r["gold"] == 0)
    same_n = [r for r in rows if r["ref_n"] is not None and r["n"] == r["ref_n"] and r["n"] > 0]
    misread = sum(1 for r in same_n if r["sig"] != r["ref_sig"])
    secs = sorted(r["seconds"] for r in rows)
    return {
        "cases": n,
        "gold_cases": len(ex),
        "exact": exact,
        "miss0": miss0,
        "under": under,
        "over": over,
        "false_pos": false_pos,
        "cascaded": sum(1 for r in rows if r["cascaded"]),
        "cost_avg": sum(r["cost"] for r in rows) / n,
        "cost_total": sum(r["cost"] for r in rows),
        "sec_avg": sum(secs) / n,
        "sec_p95": secs[min(n - 1, int(0.95 * n))],
        "sec_max": secs[-1],
        "sig_cmp": len(same_n),
        "misread": misread,
    }


def load_raw(path):
    raw = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        raw[(r["case"], r["tag"])] = r
    return raw


def report(a):
    cases = {c["case"]: c for c in load_cases()}
    raw = load_raw(Path(a.raw))
    live = {}
    if a.live and Path(a.live).exists():
        for line in Path(a.live).read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            live[r["case"]] = r
    names = [n for n in cases if all((n, t) in raw for t in TAGS)]
    ref = {n: raw[(n, "opus")] for n in names}

    def row(n, probs, cascaded, cost, secs):
        r = ref[n]
        rp = probs_of(r["out"]) if r["out"] else None
        return {
            "n": len(probs),
            "gold": cases[n]["gold"],
            "sig": sig_of(probs),
            "ref_n": len(rp) if rp is not None else None,
            "ref_sig": sig_of(rp) if rp is not None else None,
            "cost": cost,
            "seconds": secs,
            "cascaded": cascaded,
        }

    def sub(select):
        return [n for n in names if select(cases[n])]

    def single(tag):
        return lambda n: row(
            n,
            probs_of(raw[(n, tag)]["out"]),
            False,
            raw[(n, tag)]["cost"],
            raw[(n, tag)]["seconds"],
        )

    def cascade(**kw):
        def f(n):
            p, c, _w, cost, secs, _m = decide(raw[(n, "haiku")], raw[(n, "sonnet")], **kw)
            return row(n, p, c, cost, secs)

        return f

    variants = {
        "Sonnet-only": single("sonnet"),
        "Haiku-only (run 1)": single("haiku"),
        "Haiku-only (run 2)": single("haiku2"),
        "Opus-scan (reference)": single("opus"),
        "Cascade default (conf 0.7, math-check on)": cascade(),
        "Cascade, math-check OFF": cascade(math_check=False),
        "Cascade, conf 0.6": cascade(min_conf=0.6),
        "Cascade, conf 0.8": cascade(min_conf=0.8),
        "Cascade, conf 0.9": cascade(min_conf=0.9),
        "Cascade, math-check OFF + conf 0.9": cascade(math_check=False, min_conf=0.9),
        "Cascade, unsure flag ignored (conf 0.7 + math-check)": cascade(use_unsure=False),
        "Cascade, unsure ignored + math-check OFF (conf 0.7)": cascade(
            use_unsure=False, math_check=False
        ),
        "Cascade, unsure ignored + math-check OFF (conf 0.6)": cascade(
            use_unsure=False, math_check=False, min_conf=0.6
        ),
        "Cascade, unsure ignored + math-check OFF (conf 0.5)": cascade(
            use_unsure=False, math_check=False, min_conf=0.5
        ),
        "Cascade, scan-0 only (conf 0, no unsure, no math)": cascade(
            use_unsure=False, math_check=False, min_conf=0.0
        ),
        "Cascade, scan-0 OFF (ablation)": cascade(scan0=False),
        "Cascade run 2 (haiku2 first look)": lambda n: (
            lambda p, c, _w, cost, secs, _m: row(n, p, c, cost, secs)
        )(*decide(raw[(n, "haiku2")], raw[(n, "sonnet")])),
    }
    groups = {
        "all": lambda c: True,
        "eval (hand-labelled)": lambda c: c["src"] == "eval",
        "group (Opus gold)": lambda c: c["src"] == "group",
    }
    out_rows = []
    for g, sel in groups.items():
        ns = sub(sel)
        for vname, fn in variants.items():
            m = metrics([fn(n) for n in ns])
            out_rows.append({"group": g, "variant": vname, **m})
    # replay check vs the live scan_task() run
    check = None
    if live:
        ok = tot = 0
        for n, lv in live.items():
            if n not in names or lv["status"] != "scan":
                continue
            p, c, _w, _cost, _s, _mdl = decide(raw[(n, "haiku")], raw[(n, "sonnet")])
            tot += 1
            ok += int(len(p) == len(lv["problems"]))
        lrows = []
        for n in names:
            if n in live and live[n]["status"] == "scan":
                lrows.append(
                    row(
                        n,
                        live[n]["problems"],
                        bool(live[n]["cascaded"]),
                        live[n]["cost"],
                        live[n]["seconds"],
                    )
                )
        for g, sel in groups.items():
            ns = [r for r in names if sel(cases[r]) and r in live and live[r]["status"] == "scan"]
            if ns:
                m = metrics(
                    [
                        row(
                            n,
                            live[n]["problems"],
                            bool(live[n]["cascaded"]),
                            live[n]["cost"],
                            live[n]["seconds"],
                        )
                        for n in ns
                    ]
                )
                out_rows.append({"group": g, "variant": "LIVE scan_task() default run", **m})
        reasons = Counter(
            live[n]["reason"] for n in live if live[n]["cascaded"] or live[n]["reason"]
        )
        check = {
            "live_cases": tot,
            "replay_count_matches_live": ok,
            "cascade_reasons_live": dict(reasons),
            "live_errors": sum(1 for v in live.values() if v["status"] != "scan"),
        }
    if a.live2 and Path(a.live2).exists():
        live2 = {}
        for line in Path(a.live2).read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            live2[r["case"]] = r
        for g, sel in groups.items():
            ns = [r for r in names if sel(cases[r]) and r in live2 and live2[r]["status"] == "scan"]
            if ns:
                m = metrics(
                    [
                        row(
                            n,
                            live2[n]["problems"],
                            bool(live2[n]["cascaded"]),
                            live2[n]["cost"],
                            live2[n]["seconds"],
                        )
                        for n in ns
                    ]
                )
                out_rows.append({"group": g, "variant": "LIVE scan_task() NEW defaults (H)", **m})
        check = dict(
            check or {},
            live_new_cascade_reasons=dict(
                Counter((v["reason"] or "").split(" (")[0] for v in live2.values() if v["cascaded"])
            ),
        )
    # why does the default cascade fire (haiku run 1)?
    why = Counter()
    for n in names:
        _p, c, w, *_ = decide(raw[(n, "haiku")], raw[(n, "sonnet")])
        why[w or "none"] += 1
    raw_cost = {t: round(sum(raw[(n, t)]["cost"] for n in names), 3) for t in TAGS}
    raw_err = {t: sum(1 for n in names if raw[(n, t)]["error"]) for t in TAGS}
    # accuracy of stored first looks when the decision logic does / does not trigger: where haiku is wrong, was it cascaded?
    wrong = []
    for n in names:
        g = cases[n]["gold"]
        if g is None:
            continue
        hp = probs_of(raw[(n, "haiku")]["out"])
        if len(hp) != min(g, CAP):
            _p, c, w, *_ = decide(raw[(n, "haiku")], raw[(n, "sonnet")])
            wrong.append({"haiku_wrong_cascaded": c, "reason": w})
    # who is right when haiku and sonnet disagree on the count (gold-labelled cases only)
    dis = Counter()
    for n in names:
        g = cases[n]["gold"]
        if g is None:
            continue
        hn, sn = len(probs_of(raw[(n, "haiku")]["out"])), len(probs_of(raw[(n, "sonnet")]["out"]))
        gg = min(g, CAP)
        dis[
            "both_right"
            if hn == gg and sn == gg
            else "haiku_right_sonnet_wrong"
            if hn == gg
            else "sonnet_right_haiku_wrong"
            if sn == gg
            else "both_wrong_same"
            if hn == sn
            else "both_wrong_differ"
        ] += 1
    meta = {
        "haiku_vs_sonnet_count_vs_gold": dict(dis),
        "cases": len(names),
        "by_src": dict(Counter(cases[n]["src"] for n in names)),
        "cascade_trigger_reasons_haiku_run1": dict(why),
        "raw_cost_usd_by_tag": raw_cost,
        "raw_errors_by_tag": raw_err,
        "haiku_wrong_cases": len(wrong),
        "haiku_wrong_and_cascaded": sum(1 for w in wrong if w["haiku_wrong_cascaded"]),
        "live_check": check,
    }
    Path(a.out).write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in [*out_rows, {"meta": meta}]) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(meta, ensure_ascii=False, indent=1))
    for r in out_rows:
        if r["group"] == "all":
            print(
                f"{r['variant']:46} exact {r['exact']}/{r['gold_cases']} miss0 {r['miss0']} casc {r['cascaded']}/{r['cases']} "
                f"${r['cost_avg']:.4f} {r['sec_avg']:.1f}s misread {r['misread']}/{r['sig_cmp']}"
            )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["raw", "live", "report"])
    ap.add_argument("--raw", default=str(PRIVATE / "scan_cascade_raw.jsonl"))
    ap.add_argument("--live", default=str(PRIVATE / "scan_cascade_live.jsonl"))
    ap.add_argument("--live2", default=str(PRIVATE / "scan_cascade_live_new.jsonl"))
    ap.add_argument("--out", default="")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--tags", nargs="+", default=list(TAGS))
    a = ap.parse_args()
    cases = load_cases()
    if a.limit:
        cases = cases[: a.limit]
    if a.cmd == "raw":
        jobs = [(c, t) for t in a.tags for c in cases]
        _run_pool(_look, jobs, Path(a.raw), lambda r: (r["case"], r["tag"]), a.workers)
    elif a.cmd == "live":
        _run_pool(_live, cases, Path(a.live), lambda r: (r["case"], None), a.workers)
    else:
        report(a)


if __name__ == "__main__":
    main()
