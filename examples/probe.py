"""Portable OpenAI Python SDK example. All requests use an in-memory transport."""

import argparse
import asyncio
import json

import httpx2
import openai

from retryprobe import collect


async def operation(client, stacked):
    # Replace this function with one logical request through your application's wrapper.
    outer_attempts = 3 if stacked else 1
    for attempt in range(outer_attempts):
        try:
            result = await client.chat.completions.create(
                model="mock", messages=[{"role": "user", "content": "test"}]
            )
            return result.choices[0].message.content == "OK"
        except openai.APIStatusError as exc:
            if exc.status_code not in (429, 503) or attempt + 1 == outer_attempts:
                return False


async def scenario(next_status, stacked):
    async def respond(request):
        status = next_status()
        payload = {"error": {"message": "synthetic"}}
        if status == 200:
            payload = {
                "id": "test",
                "model": "mock",
                "object": "chat.completion",
                "created": 1,
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "stop",
                        "message": {"role": "assistant", "content": "OK"},
                    }
                ],
            }
        return httpx2.Response(
            status, request=request, json=payload, headers={"retry-after-ms": "1"}
        )

    transport = httpx2.MockTransport(respond)
    async with openai.AsyncOpenAI(
        api_key="offline",
        base_url="https://example.invalid/v1",
        max_retries=2,
        http_client=httpx2.AsyncClient(transport=transport, trust_env=False),
    ) as client:
        return await operation(client, stacked)


async def run(stacked):
    return await collect(lambda status: scenario(status, stacked))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stacked", action="store_true", help="Add a second three-attempt loop.")
    args = parser.parse_args()
    print(json.dumps(asyncio.run(run(args.stacked))))
