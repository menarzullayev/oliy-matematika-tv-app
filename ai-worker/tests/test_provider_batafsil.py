"""Unit tests: provider env handling in llm.py and the Batafsil guard in product.py. No network, no claude binary."""

import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import llm, product

LONG = "x" * 500


class ProviderEnv(unittest.TestCase):
    def test_unset_leaves_environment_unchanged(self):
        base = {"A": "1", "ANTHROPIC_API_KEY": "k" * 20}
        self.assertEqual(llm.provider_env(base), base)

    def test_subscription_drops_api_key(self):
        env = llm.provider_env(
            {
                "AISOLVER_PROVIDER": "subscription",
                "CLAUDE_CODE_OAUTH_TOKEN": "t" * 20,
                "ANTHROPIC_API_KEY": "k" * 20,
                "ANTHROPIC_AUTH_TOKEN": "a" * 20,
            }
        )
        self.assertIn("CLAUDE_CODE_OAUTH_TOKEN", env)
        self.assertNotIn("ANTHROPIC_API_KEY", env)
        self.assertNotIn("ANTHROPIC_AUTH_TOKEN", env)

    def test_api_drops_subscription_token(self):
        env = llm.provider_env(
            {
                "AISOLVER_PROVIDER": "api",
                "CLAUDE_CODE_OAUTH_TOKEN": "t" * 20,
                "ANTHROPIC_API_KEY": "k" * 20,
            }
        )
        self.assertIn("ANTHROPIC_API_KEY", env)
        self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", env)

    def test_missing_key_is_an_error_no_fallback(self):
        # api chosen, only the subscription token present: must NOT silently use it
        with self.assertRaises(llm.LLMError) as c:
            llm.provider_env({"AISOLVER_PROVIDER": "api", "CLAUDE_CODE_OAUTH_TOKEN": "t" * 20})
        self.assertIn("provider_key_missing:api", str(c.exception))
        with self.assertRaises(llm.LLMError):
            llm.provider_env({"AISOLVER_PROVIDER": "subscription", "ANTHROPIC_API_KEY": "k" * 20})

    def test_invalid_provider_rejected(self):
        with self.assertRaises(llm.LLMError):
            llm.provider_env({"AISOLVER_PROVIDER": "bedrock"})

    def test_mask_hides_secret_values(self):
        env = {"ANTHROPIC_API_KEY": "sk-ant-SECRETVALUE-123"}
        self.assertNotIn("SECRETVALUE", llm.mask("boom sk-ant-SECRETVALUE-123 end", env))

    def test_run_passes_selected_env_to_subprocess_and_error_has_no_secret(self):
        class P:
            stdout = ""
            stderr = "auth failed for sk-ant-SECRETVALUE-123"
            returncode = 1

        env = {
            "AISOLVER_PROVIDER": "api",
            "ANTHROPIC_API_KEY": "sk-ant-SECRETVALUE-123",
            "CLAUDE_CODE_OAUTH_TOKEN": "oauth-TOKENVALUE-456",
            "PATH": os.environ.get("PATH", ""),
        }
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch.object(llm.subprocess, "run", return_value=P()) as run,
        ):
            with self.assertRaises(llm.LLMError) as c:
                llm.run("sonnet", "s", "t", {"type": "object"})
            passed = run.call_args.kwargs["env"]
        self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", passed)
        self.assertEqual(passed["ANTHROPIC_API_KEY"], "sk-ant-SECRETVALUE-123")
        self.assertNotIn("SECRETVALUE", str(c.exception))


def ok(msg, cost=0.03):
    return {"status": "ok", "message": msg, "cost_usd": cost, "seconds": 1.0}


class Guard(unittest.TestCase):
    def test_good_expansion_threshold(self):
        self.assertTrue(product.good_expansion(ok("y" * 400)))
        self.assertFalse(product.good_expansion(ok("y" * 399)))
        self.assertFalse(product.good_expansion({"status": "error", "message": LONG}))

    def test_first_try_ok(self):
        with (
            mock.patch.object(product, "expand_solution", return_value=ok(LONG)) as e,
            mock.patch.object(product, "solve_task") as s,
        ):
            r = product.expand_with_guard("st", "short")
        self.assertEqual((r["status"], r["path"], r["attempts"]), ("ok", "expand", 1))
        e.assert_called_once()
        s.assert_not_called()

    def test_short_result_retries_once_then_ok_and_sums_cost(self):
        with (
            mock.patch.object(
                product, "expand_solution", side_effect=[ok("tiny", 0.02), ok(LONG, 0.03)]
            ),
            mock.patch.object(product, "solve_task") as s,
        ):
            r = product.expand_with_guard("st", "short")
        self.assertEqual((r["path"], r["attempts"]), ("retry", 2))
        self.assertAlmostEqual(r["cost_usd"], 0.05)
        s.assert_not_called()

    def test_two_failures_fall_back_to_scratch_full_style_text_only(self):
        bad = {"status": "error", "error": "timeout", "message": "", "cost_usd": 0.01}
        with (
            mock.patch.object(product, "expand_solution", side_effect=[bad, ok("tiny", 0.02)]),
            mock.patch.object(
                product,
                "solve_task",
                return_value={
                    "status": "solved",
                    "message": LONG,
                    "cost_usd": 0.1,
                    "verified": True,
                },
            ) as s,
        ):
            r = product.expand_with_guard("st", "short")
        self.assertEqual((r["status"], r["path"], r["attempts"]), ("ok", "scratch", 3))
        self.assertAlmostEqual(r["cost_usd"], 0.13)
        args, kw = s.call_args
        self.assertEqual(args[0], [])  # no images
        self.assertEqual(kw["style"], "full")
        self.assertEqual(kw["escalate_to"], "")

    def test_everything_fails_is_error_with_cost(self):
        bad = {"status": "error", "error": "x", "message": "", "cost_usd": 0.01}
        with (
            mock.patch.object(product, "expand_solution", return_value=bad),
            mock.patch.object(
                product,
                "solve_task",
                return_value={"status": "error", "error": "down", "cost_usd": 0.02},
            ),
        ):
            r = product.expand_with_guard("st", "short")
        self.assertEqual(r["status"], "error")
        self.assertAlmostEqual(r["cost_usd"], 0.04)

    def test_missing_provider_key_stops_without_retry(self):
        bad = {
            "status": "error",
            "error": "provider_key_missing:api",
            "message": "",
            "cost_usd": 0.0,
        }
        with (
            mock.patch.object(product, "expand_solution", return_value=bad) as e,
            mock.patch.object(product, "solve_task") as s,
        ):
            r = product.expand_with_guard("st", "short")
        self.assertEqual(r["status"], "error")
        e.assert_called_once()
        s.assert_not_called()


if __name__ == "__main__":
    unittest.main()
