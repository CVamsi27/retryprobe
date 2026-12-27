"""Exercise the public CLI with synthetic counts and no network."""

import json
import subprocess
import sys
import unittest


def sample():
    return {
        "ok": {"statuses": [200], "succeeded": True},
        "bad_request": {"statuses": [400], "succeeded": False},
        "auth": {"statuses": [401], "succeeded": False},
        "rate_limit": {"statuses": [429, 429, 429], "succeeded": False},
        "outage": {"statuses": [503, 503, 503], "succeeded": False},
        "recovery": {"statuses": [503, 200], "succeeded": True},
    }


class Budget(unittest.TestCase):
    def check(self, data, expected, limit=3):
        r = subprocess.run(
            [sys.executable, "-m", "retryprobe", "--max-attempts", str(limit)],
            input=data if isinstance(data, str) else json.dumps(data),
            text=True,
            capture_output=True,
            timeout=5,
        )
        self.assertEqual(r.returncode, expected, r.stdout + r.stderr)
        self.assertNotIn("PRIVATE", r.stdout + r.stderr)
        return r.stdout + r.stderr

    def test_within_budget(self):
        self.assertIn("6 cases", self.check(sample(), 0))

    def test_retry_multiplication(self):
        for count, limit in [(24, 8), (12, 4), (9, 3)]:
            data = sample()
            data["rate_limit"]["statuses"] = [429] * count
            self.assertIn(f"{count} sends", self.check(data, 1, limit))

    def test_permanent_errors_stop_after_one(self):
        for case in ["auth", "bad_request"]:
            data = sample()
            data[case]["statuses"] *= 2
            self.assertIn(case, self.check(data, 1))

    def test_no_retry_setting(self):
        data = sample()
        for key in ("rate_limit", "outage", "recovery"):
            data[key] = {"statuses": data[key]["statuses"][:1], "succeeded": False}
        self.check(data, 0, 1)
        self.check(sample(), 1, 1)

    def test_abandoned_recovery(self):
        data = sample()
        data["recovery"] = {"statuses": [503], "succeeded": False}
        self.assertIn("recovery", self.check(data, 1))

    def test_after_success(self):
        for case in ("ok", "recovery"):
            data = sample()
            data[case]["statuses"].append(200)
            self.assertIn("after success", self.check(data, 1))

    def test_false_success_and_lost_result(self):
        for case in sample():
            data = sample()
            data[case]["succeeded"] = not data[case]["succeeded"]
            self.assertIn(case, self.check(data, 1))

    def test_bad_input_is_inconclusive(self):
        for invalid in ([], [True], ["503"], [429], [503.0], [503, 200]):
            data = sample()
            data["outage"]["statuses"] = invalid
            self.assertIn("incomplete", self.check(data, 2))

    def test_no_empty_duplicate_or_sensitive_input(self):
        for invalid in (
            "PRIVATE",
            "{}",
            '{"ok": {}, "ok": {}}',
            [sample()],
            {**sample(), "PRIVATE": 1},
        ):
            self.assertIn("incomplete", self.check(invalid, 2))
        data = sample()
        data["ok"]["headers"] = "PRIVATE"
        self.assertIn("incomplete", self.check(data, 2))

    def test_reported_totals_must_match_and_be_complete(self):
        data = sample()
        for row in data.values():
            row["reported_attempts"] = len(row["statuses"])
        self.check(data, 0)
        data["outage"]["reported_attempts"] = 1
        self.assertIn("outage reported 1 attempt but sent 3", self.check(data, 1))
        data["auth"]["reported_attempts"] = 5
        self.assertIn("auth reported 5 attempts but sent 1", self.check(data, 1))
        for value in (-1, True, 1.0, "PRIVATE", None):
            data["auth"]["reported_attempts"] = value
            self.check(data, 2)
        del data["auth"]["reported_attempts"]
        self.check(data, 2)

    def test_positive_limit_required(self):
        self.check(sample(), 2, 0)


if __name__ == "__main__":
    unittest.main()
