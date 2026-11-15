# DSH ContextPilot Implementation Plan

Historical initial implementation record. Current verified behavior and remaining work are documented in `docs/SAFETY-STATUS.md`, `docs/TEST-REPORT.md` and `docs/V1.1.md`.

> **For agentic workers:** This plan was executed inline in the current session.

**Goal:** Build a runnable, local-first DSH plugin with explicit memory and optimization APIs.

**Architecture:** A pure Node ESM engine is wrapped by a Cordis host adapter. JSON persistence and archives are isolated from route/command concerns.

**Tech Stack:** Node >=20, built-in test runner, built-in `fs`, `crypto`, and DSH public plugin services.

**Spec:** `docs/superpowers/specs/2026-11-09-contextpilot-design.md`

## Global Constraints

- Preserve DSH official runtime and use only observed public plugin services.
- Store locally by default and never persist detected credentials.
- Preserve original payloads in local archives before lossy transforms.
- Mark token values as estimates when no verified tokenizer is present.

### Task 1: Core engine

- [x] Add redaction, estimation, hashing, retrieval, dedupe, tool-output optimization and protected compaction.
- [x] Add deterministic unit tests.

### Task 2: Durable storage

- [x] Add atomic JSON store, project/memory CRUD, archives, import/export and corruption recovery.
- [x] Add persistence tests.

### Task 3: DSH adapter and dashboard

- [x] Register public HTTP routes with trust fencing.
- [x] Register `/context` and `/memory` commands when available.
- [x] Add a zero-dependency dashboard.
- [x] Add host registration tests.

### Task 4: Packaging and operations

- [x] Add bundle patch, package metadata, install/uninstall scripts and docs.
- [x] Run tests, syntax checks, benchmark and pack dry-run with a workspace npm cache.
