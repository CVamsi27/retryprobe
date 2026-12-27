# Replay inputs

These are observations from synthetic transports, collected one operation at a time. Each status is an HTTP response supplied by a local mock. There are no user prompts, provider keys, upstream source files or production requests in the fixtures. They describe pinned historical tests. They do not track whether projects have since fixed an issue.

| Trace | Operation or control |
| --- | --- |
| reveal | [One REVEAL generation](https://github.com/microsoft/AnthropomorphicIntelligence/issues/66) |
| eyevinn, control | [First Whisper request](https://github.com/Eyevinn/auto-subtitles/issues/274), followed by a separate trial with SDK retries disabled |
| multimind, embeddings | [Text and embedding calls](https://github.com/multimindlab/multimind-sdk/issues/114) with retries configured to zero |
| agnostiq | [One async call](https://github.com/AgnostiqHQ/multi-agent-llm/blob/6cb8d3004375d202d690d393a429421c15158bc8/multi_agent_llm/llm.py#L56-L73) where the outer wrapper catches the error |
| cl-bench | [One graded item](https://github.com/Tencent-Hunyuan/CL-bench/issues/32) |
| vectara | [One judge call](https://github.com/vectara/open-rag-eval/issues/177) |
| packmind, packmind-history, packmind-one-attempt | [Prompt and history calls](https://github.com/PackmindHub/packmind/issues/555) and a prompt with one outer attempt |
| sdk-only | Standalone OpenAI Python client 2.7.2 |

The two `without-sdk-retries` fixtures keep the original application loops. Packmind reports application iterations, so compare a reported total with HTTP sends only when both measure the same thing. The 401 case has a single attempt at both layers. The [parity tests](../traces.test.mjs) use explicit diagnostic counts to compare the checkers.
