"""Optional adapter checks. Requires the two packages in requirements-demo.txt."""

import asyncio
import unittest

from retryprobe import findings, parse, PLANS
import json
from examples.probe import run


class Adapter(unittest.TestCase):
    def test_one_owner(self):
        result = asyncio.run(run(stacked=False))
        self.assertEqual(set(result), set(PLANS))
        self.assertEqual(list(findings(parse(json.dumps(result).encode()), 3)), [])
        self.assertEqual(result["outage"]["statuses"], [503] * 3)
        self.assertEqual(result["auth"]["statuses"], [401])
        self.assertTrue(result["recovery"]["succeeded"])

    def test_nested_outer_retry(self):
        result = asyncio.run(run(stacked=True))
        self.assertEqual(set(result), set(PLANS))
        self.assertEqual(result["auth"]["statuses"], [401])
        self.assertEqual(result["rate_limit"]["statuses"], [429] * 9)
        self.assertEqual(result["recovery"]["statuses"], [503, 200])
        self.assertEqual(len(list(findings(parse(json.dumps(result).encode()), 3))), 2)


if __name__ == "__main__":
    unittest.main()
