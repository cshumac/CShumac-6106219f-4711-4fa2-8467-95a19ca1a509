# AI Performance Benchmarks

Generated: 2026-05-08T16:22:14.188Z
Mode: StubLlmClient (default; zero network)
Node: v25.5.0 on win32/x64

Reproduce locally:

```powershell
node scripts/bench-ai.mjs --corpus=100 --queries=50
```

## Embedding throughput

Mirrors the index-on-create hot path (`EmbeddingIndexService.indexTask` → `LlmClient.embed`). N is the batch size embedded in a single call.

| N (texts) | Wall time (ms) | Tasks/sec |
|---:|---:|---:|
| 1 | 1.02 | 979.53 |
| 10 | 2.16 | 4633.28 |
| 100 | 8.42 | 11881.56 |

## Vector retrieval latency

Cosine ranking with RBAC pre-filter against an in-memory 100-task corpus, top-K=5, 50 queries. Mirrors `InMemoryVectorStore.searchByVector` exactly (same scope filter + cosine + sort).

| Metric | Value (ms) |
|---|---:|
| p50 | 0.052 |
| p95 | 0.099 |
| min | 0.047 |
| max | 1.545 |

## Prompt construction time

Mirrors `buildContextBlock` from `libs/ai/src/prompts/rag-system.prompt.ts`. Builds the `[CONTEXT_JSON]` envelope around 10 retrieved tasks; 1000 iterations after a 100-call warmup. No LLM call.

| Metric | Value |
|---|---:|
| Tasks per construction | 10 |
| Iterations | 1000 |
| Microseconds per construction | 1.71 |

## Methodology

- **Stub mode (default).** Embeddings are SHA-256-derived 1536-dim vectors (matches `StubLlmClient.embed` byte-for-byte). Numbers represent the deterministic-vector hot path that backs every test, dev startup, and adversarial-suite invocation. Useful as a CI-stable upper-bound on retrieval/prompt cost.
- **Real mode (`--real`).** Requires both `OPENAI_API_KEY` and `LLM_USE_REAL=1` (the LLM-safety rule from `CLAUDE.md`). Embeddings call `text-embedding-3-small`. Numbers depend on network conditions and OpenAI provisioning, so re-run multiple times for stable estimates.
- **Retrieval latency.** RBAC filter applied before cosine sort, mirroring `InMemoryVectorStore.searchByVector`. p50/p95 reported across the configured query count.
- **Prompt construction.** Envelope-only assembly cost (`JSON.stringify` of `{version, tasks[]}` fenced by `[CONTEXT_JSON]` markers). The `sanitizeTaskField` regex pass is amortized inside production code; this benchmark tracks structural cost only.

