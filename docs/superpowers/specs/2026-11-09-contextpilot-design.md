# DSH ContextPilot Design

Historical initial design. The current conservative compression, full backup and security behavior supersede the original design notes; see `docs/SAFETY-STATUS.md` and `docs/DSH-INTEGRATION.md`.

## Goal

Deliver a local-first DSH plugin that provides durable, project-isolated memory, bounded retrieval, reversible deterministic compression and management surfaces without private runtime patching.

## Boundary

Phase 0 found stable public services for Cordis plugin loading, HTTP routes, request trust checks and commands. It did not find a public context-builder or tool-output hook. The design therefore keeps the core engine pure and exposes explicit API calls; transparent model-flow interception remains an integration seam for a future public hook or the existing billion-context proxy.

## Components

- `engine.js`: redaction, token estimation, retrieval, dedupe, tool-output optimization and protected compaction.
- `storage.js`: atomic JSON persistence, archives, corruption recovery, import/export and usage ledger.
- `index.js`: DSH adapter, trust-fenced routes, dashboard and command handlers.
- scripts/docs/tests: install lifecycle, compatibility record and reproducible verification.

## Safety invariants

System/developer messages and the current request are protected. Every lossy transformation archives its source first. Secrets are redacted before memory persistence. Estimates are labeled and never presented as provider billing. Disabled mode returns inputs unchanged.

## Acceptance

The local engine must pass deterministic tests for memory CRUD, project isolation, retrieval limits, protected compaction, tool-output retention, corruption recovery and host registration. Real DSH load and real tokenizer validation are explicitly reported as unverified until a public contract is available.
