# Can Ask the Twin use another model provider without duplicating its tools?

Assessed 8 Dec 2026 from the code. No change was made.

## How the code is layered

| Layer | File | Provider-specific? |
|---|---|---|
| Tools: 23 read-only tools, validation, permissions, components, result sets, visual actions | `server/ask/tools.mjs`, `bimTools.mjs`, `visualTools.mjs`, `visuals.mjs` | **No.** They return plain JSON and never call a model. |
| Direct lookup (rule-based fallback) | `server/ask/fallback.mjs` | **No.** It uses the same tools. |
| Orchestrator: rounds, budgets, the `respond` contract, validation of refs, actions and components | `server/ask/orchestrator.mjs` | Partly. It speaks the Anthropic Messages shape (`tool_use` / `tool_result` blocks, `stop_reason`). |
| Provider | `shared/server/ai/modelProvider.mjs` | **Yes.** `createAnthropicProvider` uses the official SDK. The `Replay`, `Recording` and `Fallback` wrappers already exist. |
| Provider selection | `server/ask/routes.mjs` `askProviderFromEnv` (key from Secrets Manager) | Small, about 20 lines. |

The orchestrator talks to `provider.complete({ system, messages, tools, maxTokens, signal })` and expects `{ content, stop_reason, usage }` in the Messages shape. So **any provider that returns that shape plugs in without touching a tool**. `createFallbackProvider(primary, fallback)` already chains two providers.

## Options

| Option | Work | Tools duplicated? | Notes |
|---|---|---|---|
| **A. Claude on Amazon Bedrock** (recommended) | About 40 lines: a `createBedrockProvider` using `@anthropic-ai/bedrock-sdk`, which has the same Messages API, the same tool format and the same models | No | The EC2 instance role or the local AWS profile authenticates, so no Anthropic key and no Anthropic credit are needed. Billing goes to the AWS account. Model ids differ (`anthropic.claude-…`). Prompt caching and adaptive thinking are supported. The package is **not installed yet**: adding it is a dependency change, and running it is an AWS action, so both need your approval. |
| B. Claude on Google Vertex AI | Same size as A (`@anthropic-ai/vertex-sdk`) | No | Needs a GCP project and service account, which this deployment doesn't have. |
| C. A different model family (OpenAI-compatible, etc.) | An adapter that translates tool definitions, `tool_use` / `tool_result` blocks and stop reasons to and from that API (about 150–250 lines), then re-evaluation | No: the same tools are passed through the adapter | Behaviour differs from the evaluated prompt. The `respond` contract and the truthfulness rules would need a full re-run of the evaluation (`tools/pi-ask-eval-all.mjs`). Not recommended for the demo. |
| D. Direct lookup only | None | — | Already running. It is rule-based, not AI, and is labelled as such. |

## Recommendation

Use **A: Claude on Bedrock**, as the primary or as the fallback through `createFallbackProvider`. It needs:

1. **Dependency:** add `@anthropic-ai/bedrock-sdk` (needs your OK).
2. **Provider:** a `createBedrockProvider({ region, model })` in `shared/server/ai/modelProvider.mjs`, returning the same shape as `createAnthropicProvider`.
3. **Selection:** in `askProviderFromEnv`, read `PI_ASK_PROVIDER=bedrock` and `PI_ASK_BEDROCK_MODEL`, and pick it.
4. **Credit errors:** extend `createFallbackProvider` so a **billing** error (HTTP 400 "credit balance is too low") also switches provider. Today it only switches on 5xx, 529 or connection errors, so an exhausted Anthropic account would not fail over.
5. **IAM:** an IAM permission `bedrock:InvokeModel` for the chosen model, on the instance role or the developer profile. This is an AWS change, so it needs approval.
6. **Re-evaluation:** run `tools/pi-ask-eval-all.mjs` without `PI_ASK_MODE` to evaluate with the new provider.

None of this touches the tools, the components or the visual actions.
