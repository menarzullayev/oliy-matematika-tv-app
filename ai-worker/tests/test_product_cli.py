"""product.py CLI dispatch for the router / explain / create modes: fake modules, no network, no claude binary."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from aisolver import create, explain, product, router


def run_cli(argv):
    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / "r.json"
        with (
            mock.patch.object(sys, "argv", ["product", *argv, "--out", str(out)]),
            mock.patch("builtins.print"),
            mock.patch.object(sys, "stdout", mock.MagicMock()),
        ):
            rc = product.main()
        return rc, json.loads(out.read_text(encoding="utf-8"))


class ProductCli(unittest.TestCase):
    def test_route_mode_writes_result_and_returns_zero(self):
        fake = {
            "status": "route",
            "intent": "explain",
            "confidence": 0.9,
            "cost_usd": 0.0006,
            "model": "haiku",
        }
        with mock.patch.object(router, "route", return_value=fake) as r:
            rc, res = run_cli(["--route", "--text", "nega osmon ko'k"])
        r.assert_called_once()
        self.assertEqual(r.call_args.args[0], "nega osmon ko'k")
        self.assertEqual((rc, res["intent"]), (0, "explain"))

    def test_route_error_exit_code_is_nonzero_but_json_is_written(self):
        with mock.patch.object(
            router, "route", return_value={"status": "error", "error": "boom", "cost_usd": 0}
        ):
            rc, res = run_cli(["--route", "--text", "x"])
        self.assertEqual((rc, res["status"]), (1, "error"))

    def test_explain_mode(self):
        with mock.patch.object(
            explain, "explain", return_value={"status": "ok", "message": "m", "cost_usd": 0.02}
        ) as e:
            rc, res = run_cli(["--explain", "--text", "Fotosintez nima?"])
        e.assert_called_once_with("Fotosintez nima?")
        self.assertEqual((rc, res["message"]), (0, "m"))

    def test_create_mode_passes_kind_pages_and_out_dir(self):
        fake = {"status": "ok", "files": ["/x/a.docx"], "create_cost": 0.1, "cost_usd": 0.1}
        with mock.patch.object(create, "create_document", return_value=fake) as c:
            rc, res = run_cli(
                [
                    "--create",
                    "--text",
                    "referat",
                    "--kind",
                    "referat",
                    "--pages",
                    "8",
                    "--out-dir",
                    "/x",
                ]
            )
        c.assert_called_once_with("referat", "referat", 8, out_dir="/x")
        self.assertEqual((rc, res["create_cost"]), (0, 0.1))

    def test_create_rejects_unknown_kind(self):
        with (
            self.assertRaises(SystemExit),
            mock.patch.object(
                sys, "argv", ["product", "--create", "--text", "x", "--kind", "roman"]
            ),
            mock.patch("sys.stderr"),
        ):
            product.main()


if __name__ == "__main__":
    unittest.main()
