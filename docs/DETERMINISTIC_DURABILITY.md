# SunForge — Deterministic Durability Guide

## Core Principle

**LLMs generate content. Python controls everything else.**

When working on SunForge, always look for opportunities to move logic OUT of LLM prompts and INTO deterministic Python. If a behavior can be enforced with code instead of instructions, it must be. LLMs skip steps, self-evaluate generously, and hallucinate completion. Python doesn't.

## What Must Be Deterministic (Python Owns These)

- **Stage ordering and transitions** — The pipeline sequence is a Python data structure, never an LLM decision. No agent decides "what comes next."
- **Gate checks between stages** — A stage's output is validated by Python before the next stage begins. The LLM never judges its own output.
- **Output structure and shape** — Every LLM call returns structured output validated by Pydantic (or equivalent schema). If it doesn't match, it's rejected — not reinterpreted.
- **Retry policy and limits** — Bounded retries (max 2-3) with structured error feedback. Never open-ended LLM retry loops.
- **Timeout enforcement** — Hard caps on LLM call duration. Python kills hung calls.
- **Artifact traceability** — Hash and timestamp every stage output so you can trace what each agent actually produced.

## What Stays Non-Deterministic (LLM Owns These)

- Interpreting requirements and user intent
- Generating creative content (code, designs, test cases)
- Making qualitative judgments within a stage
- Synthesizing context from prior artifacts

## Patterns to Apply

### 1. Validate Every LLM Output Structurally
Use Pydantic models, AST parsing, JSON schema — whatever fits. The point is: if the LLM returns malformed output, catch it immediately with code, don't pass it downstream.

### 2. Use Python Functions as Guaranteed Steps
Wrap deterministic operations (file I/O, API calls, database writes, linting, test execution) in plain Python functions. The LLM never "decides" to run these — the orchestrator calls them at fixed points.

### 3. Feed Errors Back as Structured Data
When validation fails, don't just re-prompt with "try again." Pass the specific Pydantic/schema errors back so the LLM can fix the exact issue.

### 4. Seal Artifacts Between Stages
Hash + timestamp + model ID on every stage output. This makes the pipeline auditable and reproducible.

### 5. Fail Loud, Don't Propagate Garbage
If a stage fails validation after retries, stop the pipeline. A clear error is better than a downstream agent building on a broken artifact.

## When Modifying SunForge

Before adding any new agent behavior or pipeline step, ask:
1. **Can this be a Python function instead of a prompt?** If yes, make it one.
2. **Is the LLM evaluating its own work?** If yes, add a deterministic check instead.
3. **Is there an unbounded loop?** If yes, add a retry cap.
4. **Does the output have a schema?** If no, add one.
5. **Can this step silently produce garbage that poisons the next step?** If yes, add a gate check.
