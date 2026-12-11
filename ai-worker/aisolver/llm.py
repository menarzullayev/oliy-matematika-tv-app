"""Headless Claude Code calls (`claude -p`) with no tools and no MCP servers.

The model only ever returns structured JSON; it cannot read files or reach Telegram, so
text planted in a group message cannot make it act.
"""

import base64
import contextlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

MEDIA_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def media_type(data: bytes, suffix: str) -> str:
    """By content first: a PNG sent as a document is saved under a .jpg name."""
    if data[:4] == bytes([0x89]) + b"PNG":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:2] == bytes([0xFF, 0xD8]):
        return "image/jpeg"
    return MEDIA_TYPES.get(suffix.lower(), "image/jpeg")


# What the last run() spent, read by the caller right after it returns or raises.
last_usage = None


class LLMError(RuntimeError):
    pass


PROVIDER_KEY = {"subscription": "CLAUDE_CODE_OAUTH_TOKEN", "api": "ANTHROPIC_API_KEY"}
_CREDENTIALS = ("CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")


def provider_env(base=None) -> dict:
    """Environment for the claude CLI. AISOLVER_PROVIDER (set by the API worker from ai_config) selects exactly one
    credential: `subscription` -> CLAUDE_CODE_OAUTH_TOKEN, `api` -> ANTHROPIC_API_KEY; the other is removed (the CLI
    prefers an API key when both exist, which would silently bill the wrong account). Unset = environment unchanged
    (local development). No fallback between providers: a missing key is an error."""
    env = dict(os.environ if base is None else base)
    provider = env.get("AISOLVER_PROVIDER", "").strip()
    if not provider:
        return env
    if provider not in PROVIDER_KEY:
        raise LLMError(f"unknown provider: {provider[:20]}")
    if not env.get(PROVIDER_KEY[provider]):
        raise LLMError(f"provider_key_missing:{provider}")
    for k in _CREDENTIALS:
        if k != PROVIDER_KEY[provider]:
            env.pop(k, None)
    return env


def mask(text: str, env=None) -> str:
    """Never let a credential value reach an error message / log."""
    env = os.environ if env is None else env
    for k in _CREDENTIALS:
        v = env.get(k) or ""
        if len(v) > 8:
            text = text.replace(v, "***")
    return text


def run(model: str, system: str, text: str, schema: dict, images=(), timeout=600) -> dict:
    global last_usage
    content = []
    for path in images:
        path = Path(path)
        data = path.read_bytes()
        content.append(
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": media_type(data, path.suffix),
                    "data": base64.b64encode(data).decode(),
                },
            }
        )
    content.append({"type": "text", "text": text})
    cmd = [
        os.environ.get("AISOLVER_CLAUDE_BIN") or shutil.which("claude") or "claude",
        "-p",
        "--model",
        model,
        "--tools",
        "",
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--disable-slash-commands",
        "--no-session-persistence",
        # no settings, CLAUDE.md or memory: they cost about 5000 tokens per call, and the owner's
        # private notes must not share a context with text from a public group
        "--setting-sources",
        "",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        # the prompt goes in a file: as an argument, solve.md + format.md + figure.md grew past the
        # 32767-character Windows command line and every solve failed with WinError 206 (2026-11-09)
        "--system-prompt-file",
        "",
        "--json-schema",
        json.dumps(schema),
    ]
    # Runaway guard (measured 2026-11-14: an old CLI's default effort spent 211-271 s and $0.24-0.32 on ONE Sonnet call that
    # medium effort finishes in 27 s / $0.035). Default medium; AISOLVER_EFFORT overrides ("default" = CLI default).
    effort = os.environ.get("AISOLVER_EFFORT", "medium")
    if effort and effort != "default":
        cmd += ["--effort", effort]
    budget = os.environ.get("AISOLVER_MAX_BUDGET_USD", "0.8")  # hard cap per single call
    if budget:
        cmd += ["--max-budget-usd", budget]
    env = provider_env()
    fd, prompt_file = tempfile.mkstemp(prefix="tgsolver_", suffix=".md")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(system)
        cmd[cmd.index("--system-prompt-file") + 1] = prompt_file
        # S603: argv is fixed here (the claude CLI and its flags); the prompt goes through stdin, not argv.
        p = subprocess.run(  # noqa: S603
            cmd,
            input=json.dumps({"type": "user", "message": {"role": "user", "content": content}})
            + "\n",
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout,
            env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        raise LLMError(f"{model}: timeout after {timeout}s") from None
    finally:
        with contextlib.suppress(OSError):
            os.remove(prompt_file)
    result = None
    for line in p.stdout.splitlines():
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if obj.get("type") == "result":
            result = obj
    if result is None:
        raise LLMError(mask(f"{model}: no result (rc={p.returncode}) {p.stderr[:300]}", env))
    usage = result.get("usage") or {}
    last_usage = {
        "input": usage.get("input_tokens", 0),
        "cache_create": usage.get("cache_creation_input_tokens", 0),
        "cache_read": usage.get("cache_read_input_tokens", 0),
        "output": usage.get("output_tokens", 0),
        "cost": result.get("total_cost_usd") or 0,
    }
    if result.get("is_error") or not isinstance(result.get("structured_output"), dict):
        raise LLMError(mask(f"{model}: {str(result.get('result'))[:300]}", env))
    return result["structured_output"]
