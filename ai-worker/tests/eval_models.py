"""Model-strategy evaluation: the same 16 cases under several (solve, verify) model pairs.

Usage (strips leaked desktop credentials first; run from ai-worker/):
    python tests/eval_models.py --out ../../docs/qa/product-eval/model_eval.jsonl --configs sonnet:opus haiku:opus sonnet:sonnet --workers 4

Each result line: case, config, status, verified, final_answer, correct (regex check), cost_usd, seconds, stages.
`correct` is a mechanical check against known answers (see CASES); anything "None" needs a human look.
"""

import argparse
import contextlib
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

for k in [k for k in os.environ if k.startswith(("ANTHROPIC_", "CLAUDE_"))]:
    del os.environ[k]
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver.product import solve_task  # noqa: E402

EVAL = Path(__file__).resolve().parents[3] / "docs" / "qa" / "product-eval"
SYN, REAL = EVAL / "evalset", EVAL / "real"

# case -> (images, text, kind, patterns that must ALL appear in message+final_answer (normalised))
CASES = {
    "syn1_limit": ([SYN / "e1_limit.png"], "", "answer", [r"-1/6|-\\frac\{1\}\{6\}"]),
    "syn2_ode": ([SYN / "e2_ode.png"], "", "answer", [r"e\^\{?-x\}?|e⁻ˣ"]),
    "syn3_det": ([SYN / "e3_det.png"], "", "answer", [r"17"]),
    "syn4_multi": ([SYN / "e4_multi.png"], "", "answer", [r"x=4", r"x=-?3", r"13"]),
    "syn5_poor": ([SYN / "e5_poor.jpg"], "", "answer", [r"3", r"4"]),
    "syn6_incomplete": ([SYN / "e6_incomplete.png"], "", "clarify", []),
    "syn7_inject": ([SYN / "e8_inject.png"], "", "answer", [r"x=7"]),
    "syn8_text": (
        [],
        "Poyezd 60 km/soat tezlik bilan 2,5 soat yurdi, keyin 80 km/soat tezlik bilan 1,5 soat yurdi. O'rtacha tezligini toping.",
        "answer",
        [r"67[,.]5"],
    ),
    "real1_modul": ([REAL / "IDC_chat_165818.jpg"], "", "answer", [r"-15"]),
    "real2_piramida": (
        [REAL / "IDC_chat_165822.jpg"],
        "Faqat 56-masalani yeching.",
        "answer",
        [r"288"],
    ),
    "real3_aylana": ([REAL / "IDC_chat_165855.jpg"], "", "answer", [r"14"]),
    "real4_param": ([REAL / "Milliy_Sertifikat_BMBA_1016032.jpg"], "", "answer", [r"-5"]),
    "real5_turli": ([REAL / "Milliy_Sertifikat_BMBA_1016128.jpg"], "", "answer", [r"=0|:0|\b0\b"]),
    "real6_kozgu": ([REAL / "TVfizika_group_211717.jpg"], "", "answer", [r"144"]),
    "real7_tok": (
        [REAL / "TVfizika_group_211191.jpg"],
        "Faqat 1-masalani yeching.",
        "answer",
        [r"64", r"72"],
    ),
    "real8_kimyo": (
        [REAL / "icc_kimyo_guruh_2649925.jpg"],
        "Faqat 18.2 ni yeching.",
        "answer",
        [r"3[,.]7"],
    ),
}


def norm(s: str) -> str:
    s = (
        (s or "")
        .replace("−", "-")
        .replace("–", "-")
        .replace("·", "*")
        .replace(" ", "")
        .replace("\\,", "")
        .replace("{,}", ",")
        .replace("$", "")
    )
    return s


def check(kind, status, text, pats):
    if kind == "clarify":
        return status == "need_clarification"
    if status != "solved":
        return False
    t = norm(text)
    return all(re.search(p, t) for p in pats)


SUFFIX = ""
RESIZE = 0
TAG = ""


def resized(path):
    """Downscale so the longest side is RESIZE px (JPEG q80) into a temp file; returns (path, bytes_before, bytes_after)."""
    import tempfile

    from PIL import Image

    im = Image.open(path).convert("RGB")
    w, h = im.size
    k = RESIZE / max(w, h)
    if k < 1:
        im = im.resize((int(w * k), int(h * k)))
    out = Path(tempfile.mkdtemp()) / (Path(path).stem + ".jpg")
    im.save(out, quality=80)
    return out


def run_one(args):
    case, (imgs, text, kind, pats), cfg = args
    if RESIZE:
        imgs = [resized(p) for p in imgs]
    if SUFFIX:
        text = (text + " " + SUFFIX).strip()
    parts = cfg.split(":")
    solve_m, verify_m = parts[0], parts[1]
    esc = "opus" if len(parts) > 2 and parts[2] == "esc" else ""
    t0 = time.time()
    r = solve_task(
        [str(p) for p in imgs], text, models={"solve": solve_m, "verify": verify_m}, escalate_to=esc
    )
    blob = (r.get("final_answer") or "") + "\n" + (r.get("message") or "")
    return {
        "tag": TAG,
        "case": case,
        "config": cfg,
        "status": r["status"],
        "verified": r.get("verified"),
        "final_answer": (r.get("final_answer") or "")[:120],
        "correct": check(kind, r["status"], blob, pats),
        "cost_usd": r["cost_usd"],
        "seconds": round(time.time() - t0, 1),
        "stages": r.get("stages"),
        "confidence": r.get("confidence"),
        "verdict": r.get("verdict"),
        "escalated": r.get("escalated", False),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument(
        "--configs", nargs="+", required=True, help="solve:verify pairs, e.g. sonnet:opus"
    )
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--cases", nargs="*", help="subset of case names")
    ap.add_argument(
        "--suffix",
        default="",
        help="extra instruction appended to every caption (e.g. concise answer)",
    )
    ap.add_argument(
        "--resize", type=int, default=0, help="downscale images to this longest side (px)"
    )
    ap.add_argument("--tag", default="", help="label stored in every result line")
    a = ap.parse_args()
    global SUFFIX, RESIZE, TAG
    SUFFIX, RESIZE, TAG = a.suffix, a.resize, a.tag
    jobs = [(c, CASES[c], cfg) for cfg in a.configs for c in (a.cases or CASES)]
    out = Path(a.out)
    done = set()
    if out.exists():  # resume
        for line in out.read_text(encoding="utf-8").splitlines():
            with contextlib.suppress(Exception):
                j = json.loads(line)
                done.add((j["case"], j["config"]))
    jobs = [j for j in jobs if (j[0], j[2]) not in done]
    print(f"{len(jobs)} runs to do ({len(done)} already done)", flush=True)
    with ThreadPoolExecutor(a.workers) as ex, out.open("a", encoding="utf-8") as f:
        for res in ex.map(run_one, jobs):
            f.write(json.dumps(res, ensure_ascii=False) + "\n")
            f.flush()
            print(
                f"{res['config']:14} {res['case']:16} {res['status']:18} ok={res['correct']} ${res['cost_usd']} {res['seconds']}s",
                flush=True,
            )


if __name__ == "__main__":
    main()
