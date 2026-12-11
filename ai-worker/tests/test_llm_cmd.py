"""Unit tests for the `claude -p` command line built by llm.run (runaway guards). No network, no claude binary."""

import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm


class FakeProc:
    stdout = (
        json.dumps(
            {
                "type": "result",
                "is_error": False,
                "structured_output": {"a": 1},
                "usage": {},
                "total_cost_usd": 0.01,
            }
        )
        + "\n"
    )
    stderr = ""
    returncode = 0


def captured_cmd(env):
    with (
        mock.patch.dict(os.environ, env, clear=False),
        mock.patch.object(llm.subprocess, "run", return_value=FakeProc()) as run,
    ):
        llm.run("sonnet", "sys", "hi", {"type": "object"})
        return run.call_args[0][0]


def clean(**extra):
    base = {k: v for k, v in os.environ.items() if not k.startswith("AISOLVER_")}
    return {**{k: "" for k in os.environ if k.startswith("AISOLVER_")}, **extra}, base


class LlmCmd(unittest.TestCase):
    def test_default_effort_medium_and_budget_cap(self):
        env = {k: v for k, v in os.environ.items() if k.startswith("AISOLVER_")}
        for k in env:
            os.environ.pop(k)
        cmd = captured_cmd({})
        self.assertEqual(cmd[cmd.index("--effort") + 1], "medium")
        self.assertEqual(cmd[cmd.index("--max-budget-usd") + 1], "0.8")

    def test_effort_override_and_cli_default_opt_out(self):
        cmd = captured_cmd({"AISOLVER_EFFORT": "low"})
        self.assertEqual(cmd[cmd.index("--effort") + 1], "low")
        cmd = captured_cmd({"AISOLVER_EFFORT": "default"})
        self.assertNotIn("--effort", cmd)

    def test_budget_override_and_disable(self):
        cmd = captured_cmd({"AISOLVER_MAX_BUDGET_USD": "0.3"})
        self.assertEqual(cmd[cmd.index("--max-budget-usd") + 1], "0.3")
        cmd = captured_cmd({"AISOLVER_MAX_BUDGET_USD": ""})
        self.assertNotIn("--max-budget-usd", cmd)

    def test_claude_binary_override(self):
        cmd = captured_cmd({"AISOLVER_CLAUDE_BIN": "/opt/claude-new/bin/claude"})
        self.assertEqual(cmd[0], "/opt/claude-new/bin/claude")

    def test_tools_and_mcp_stay_disabled(self):
        cmd = captured_cmd({})
        self.assertEqual(cmd[cmd.index("--tools") + 1], "")
        self.assertIn("--strict-mcp-config", cmd)
        self.assertEqual(cmd[cmd.index("--setting-sources") + 1], "")


if __name__ == "__main__":
    unittest.main()
