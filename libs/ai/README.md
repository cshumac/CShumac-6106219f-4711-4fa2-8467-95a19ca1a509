# ai

This library was generated with [Nx](https://nx.dev).

## Building

Run `nx build ai` to build the library.

## Running unit tests

Run `nx test ai` to execute the unit tests via [Jest](https://jestjs.io). The full suite is stub-only — every spec uses `StubLlmClient` and zero network calls leave the runner. Two specs (`embeddings/embedding-index.service.spec.ts`, `rag/task-chat-agent.spec.ts`) explicitly assert `process.env.LLM_USE_REAL` is unset so a global env flag can't accidentally route them through the real client.

## Targeted real-mode tests

A small set of regression tests in `llm/openai-llm-client.spec.ts` is gated on `LLM_USE_REAL=1` and a real `OPENAI_API_KEY`/`LLM_API_KEY`. They exercise live-API contracts (e.g. the issue-15 `CreateTaskIntent` flat-schema shape against `gpt-4.1-mini`) and cost ≲ $0.001 per run. The describe block is `describe.skip`-gated, so the same file is safe to run without the env vars — it just emits 2 skips.

Setting `LLM_USE_REAL=1` at the runner level for the whole `ai` project trips the stub-only guards in the two specs above. To avoid that, run the scoped target instead:

```powershell
# PowerShell / cross-platform via the npm script:
$env:OPENAI_API_KEY = '<your key>'
npm run test:real:targeted

# Or directly via Nx, with both env vars in scope:
$env:OPENAI_API_KEY = '<your key>'
$env:LLM_USE_REAL = '1'
npx nx run ai:test-real-targeted
Remove-Item Env:LLM_USE_REAL
```

Both forms run only `openai-llm-client.spec.ts` (4 tests: 2 schema-shape construction tests + 2 live-API tests), bypass the Nx cache, and never load the stub-only specs that would otherwise fail under `LLM_USE_REAL=1`.
