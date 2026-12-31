"""Public transport API. No SDK, credentials or network needed."""

import asyncio
import unittest

import retryprobe as check


def once(next_status):
    return next_status() == 200


async def retry_once(next_status):
    code = next_status()
    if code in (429, 503):
        code = next_status()
    return code == 200


class ApplicationCheck(unittest.TestCase):
    def test_optional_ceiling_stops_extra_sends_even_when_caught(self):
        responses = []

        def repeated(send):
            try:
                for _ in range(9):
                    responses.append(send())
            except ValueError:
                pass
            return False

        with self.assertRaisesRegex(ValueError, "ok: more than 2 sends"):
            asyncio.run(check.assert_budget(repeated, max_attempts=2, stop_on_excess=True))
        self.assertEqual(responses, [200, 200])
        asyncio.run(check.assert_budget(retry_once, max_attempts=2, stop_on_excess=True))
        with self.assertRaisesRegex(ValueError, "boolean"):
            asyncio.run(check.assert_budget(once, max_attempts=1, stop_on_excess="false"))

    def test_zero_retries_does_not_require_recovery(self):
        cases = asyncio.run(check.assert_budget(once, max_attempts=1))
        self.assertEqual(cases["recovery"], {"statuses": [503], "succeeded": False})

    def test_async_operation_gets_a_fresh_transport_for_every_case(self):
        cases = asyncio.run(check.assert_budget(retry_once, max_attempts=2))
        self.assertEqual(cases["recovery"], {"statuses": [503, 200], "succeeded": True})
        self.assertEqual(cases["outage"], {"statuses": [503, 503], "succeeded": False})
        self.assertEqual(cases["auth"]["statuses"], [401])

    def test_nested_attempts_fail_even_if_final_outcome_is_correct(self):
        async def stacked(next_status):
            for _ in range(3):
                if await retry_once(next_status):
                    return True
            return False

        with self.assertRaises(AssertionError) as error:
            asyncio.run(check.assert_budget(stacked, max_attempts=2))
        self.assertIn("auth made 3 sends", str(error.exception))
        self.assertIn("rate_limit made 6 sends", str(error.exception))

    def test_can_check_a_reported_total_if_the_service_promises_one(self):
        def measured(send):
            return {"succeeded": once(send), "reported_attempts": 1}

        cases = asyncio.run(check.assert_budget(measured, max_attempts=1))
        self.assertEqual(cases["auth"]["reported_attempts"], 1)

        def misleading(send):
            status = send()
            return {"succeeded": status == 200, "reported_attempts": 5 if status == 401 else 1}

        with self.assertRaisesRegex(AssertionError, "auth reported 5 attempts but sent 1"):
            asyncio.run(check.assert_budget(misleading, max_attempts=1))

    def test_invalid_limit_fails_before_invoking_application(self):
        for value in (0, -1, True, 1.1):
            with self.assertRaises(ValueError):
                asyncio.run(check.assert_budget(lambda _: self.fail("invoked"), max_attempts=value))

    def test_missing_sends_and_non_boolean_results_are_inconclusive(self):
        for operation in (lambda _: False, lambda status: status(), lambda _: "PRIVATE"):
            with self.assertRaises(ValueError) as error:
                asyncio.run(check.collect(operation))
            self.assertNotIn("PRIVATE", str(error.exception))

    def test_application_errors_do_not_turn_into_expected_failures(self):
        def broken(status):
            status()
            raise LookupError("adapter failed")

        with self.assertRaises(LookupError):
            asyncio.run(check.collect(broken))

    def test_rejects_runaway_even_when_the_wrapper_catches_the_exception(self):
        def runaway(status):
            try:
                for _ in range(101):
                    status()
            except Exception:
                pass
            return False

        with self.assertRaisesRegex(ValueError, "100"):
            asyncio.run(check.collect(runaway))

    def test_late_send_cannot_change_an_already_recorded_case(self):
        callbacks = []

        def keep(status):
            callbacks.append(status)
            return once(status)

        cases = asyncio.run(check.collect(keep))
        with self.assertRaises(RuntimeError):
            callbacks[0]()
        self.assertEqual(cases["ok"]["statuses"], [200])


if __name__ == "__main__":
    unittest.main()
