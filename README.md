English | [简体中文](./README.zh-CN.md)

# DSH ContextPilot

[![Version](https://img.shields.io/badge/Version-v1.0.0-0F172A?style=flat-square)](#quick-start)
[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20_(DSH_CLI_%3E%3D24.9)-339933?style=flat-square&logo=node.js&logoColor=white)](#quick-start)
[![Tests: 53 Passing](https://img.shields.io/badge/Tests-53_Passing-16A34A?style=flat-square)](#verified-results--benchmarks)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)

Local-first memory, project-scoped retrieval, and reversible context-budget optimization plugin for **DeepSeek Harness (DSH)**—verified against the official DSH CLI (`0.2.2-rc.1`) in an isolated web profile without cloud databases or paid embedding APIs.

> **Workspace Note**: The current working tree includes unreleased **V1.1 Phase 1** automatic lifecycle integration (official Workspace/Session binding, pre-request retrieval, user-role reference injection, and completed-turn review queue). See [API Audit](docs/V1.1-PHASE1-API-AUDIT.md) and [Acceptance Report](docs/V1.1-PHASE1-TEST-REPORT.md).

## Command & Hook Output Preview

Actual `CommandResult` JSON payloads returned by the registered `/memory` and `/context` command handlers (`lib/index.js`) against an isolated `DSH_HOME`:

```jsonc
// /memory pin Use PostgreSQL 16 for primary persistence
{
  "memory_id": "a25fde77-c753-45a3-8760-406f2964ad3e",
  "project_id": "default",
  "category": "long_term",
  "content": "Use PostgreSQL 16 for primary persistence",
  "source_reference": "command:/memory pin",
  "importance": 1,
  "confidence": 0.8,
  "pinned": true,
  "token_estimate": 11,
  "retrieval_approved": true,
  "merged": false
}

// /context status
{
  "enabled": true,
  "autoCompact": true,
  "activeProject": "default",
  "compatibility": {
    "dshVersion": "0.2.2-rc.1",
    "contextHook": true,
    "contextIntegration": "official user-context + agent/pre-step",
    "toolOutputHook": false,
    "dashboard": true,
    "nativeCommandInvocationVerified": true,
    "nativeCommandProtocol": "rawInput/CommandResult"
  },
  "memoryCount": 1,
  "projectCount": 0,
  "sessionCount": 0,
  "archiveCount": 0
}

// /memory search PostgreSQL
[
  {
    "memory_id": "a25fde77-c753-45a3-8760-406f2964ad3e",
    "project_id": "default",
    "content": "Use PostgreSQL 16 for primary persistence",
    "pinned": true,
    "retrieval_approved": true,
    "score": 1.38
  }
]
```

## Why & Key Features

Long-running coding sessions in DSH accumulate repeated tool logs and lose prior project decisions once sessions rotate, while naive lossy truncation silently drops user requirements or stack traces.

- **Local-First Project-Isolated Memory**: Stores long-term memories, projects, sessions, compaction logs, and source archives in local JSON (`%USERPROFILE%\.dsh\contextpilot` by default) with per-project fingerprinting and deduplication to prevent cross-project recall leaks.
- **Bounded Keyword Retrieval**: Ranks candidate memories by project match, pinned state, importance, confidence, freshness, and explicit token budget—requiring zero external LLM or embedding calls.
- **Lossless Tool-Output & Duplicate Compaction**: Collapses only identical log lines and exact duplicate ordinary assistant messages without truncating unique code, file paths, errors, or stack traces; archives all compaction inputs for manual recovery.
- **Automatic Memory Lifecycle (V1.1 Phase 1)**: Binds to official DSH Workspace UUIDs and Sessions, captures explicit confirmation statements (e.g., `decision: database use PostgreSQL`) into a review queue, and injects approved records as attributed **user-role** historical reference snapshots (never elevated to `system`/`developer` prompts).
- **Trust-Fenced HTTP API, Dashboard & Native Commands**: Exposes `/dsh-contextpilot` Dashboard, `/dsh-contextpilot/api/*` endpoints, and `/context` + `/memory` slash commands.

## Architecture & Engineering Decisions

```text
DSH Cordis Host
   │ webServer / connection / commands
   ▼
lib/index.js ──────── Dashboard + trust-fenced HTTP API + command adapter
   ├── lib/storage.js ── Atomic JSON store, archives, lockfile & corruption recovery
   ├── lib/engine.js ─── Credential redaction, bounded retrieval, dedupe, exact compaction
   └── lib/lifecycle.js ─ Official Workspace / Agent / Session binding & user-context injection
```

### Key Engineering Decisions

1. **Fail-Closed Trust Boundary (`401` / `503`)**: Unauthenticated requests return HTTP `401`; if the host trust service is missing, throws, or returns invalid state, the plugin fails closed with HTTP `503` rather than bypassing auth.
2. **Explicit Budget Refusal Over Silent Truncation (`HTTP 422`)**: When an explicit compaction request cannot fit within `maxTokens` without dropping unique messages, ContextPilot refuses with HTTP `422` (`status: budget_exceeded`, `requires_action: true`) instead of silently corrupting user context. (An earlier 89.74% lossy truncation benchmark was deliberately retired.)
3. **Atomic Writes, Exclusive Lock & Safe Migration**: Uses adjacent exclusive `.write-lock` + reload-before-write (verified under dual-process concurrent writes) and validates full backups (`archive_contents`, ignoring untrusted disk paths) before import. Legacy/imported memories default to unapproved so unproven sources never auto-inject.
4. **Conservative Auto-Capture & Credential Filtering**: Ordinary memory writes filter common credential patterns; auto-capture uses deterministic rules on completed turns only (ignoring assistant speculation, tool outputs, code blocks, and cancelled turns) and defaults to `review` mode.

## Quick Start

### Prerequisites

- **Plugin core library & unit tests**: Node.js `>= 20`
- **Official DSH CLI integration**: Verified on Windows x64, PowerShell 7, official `@deepseek-ai/dsh@0.2.2-rc.1` (DSH CLI itself requires Node.js `>= 24.9.0`; see [DSH Integration Report](docs/DSH-INTEGRATION.md))

### Run Tests & Syntax Checks Locally (Any OS, Node >= 20)

```bash
git clone https://github.com/liuye0209/dsh-contextpilot.git
cd dsh-contextpilot
npm run check
npm test
```

### Pack & Install into DSH (`web` Profile, PowerShell)

```powershell
npm pack
.\scripts\install.ps1 -Profile web
# Equivalent underlying command:
# dsh plugin --profile web add .\dsh-contextpilot-1.0.0.tgz
```

Uninstall (add `-PurgeData` to remove managed plugin storage):

```powershell
.\scripts\uninstall.ps1 -Profile web
.\scripts\uninstall.ps1 -Profile web -PurgeData
```

### Native Slash Commands & HTTP API

```text
/context status | stats | budget | compact
/memory search <keyword> | pin <content> | forget <keyword> | export
/memory review | approve <candidate_id> | reject <candidate_id>
```

Dashboard: `http://<DSH host>/dsh-contextpilot` · API base: `/dsh-contextpilot/api/`
Endpoints: `GET /status`, `GET /stats`, `GET/POST /config`, `GET /memory/search`, `POST/DELETE /memory`, `POST /project`, `POST /recall`, `POST /compact`, `POST /tool-output`, `GET /export`, `POST /import`, `POST /reset`, `GET /lifecycle`, `GET/POST /review`, `POST /memory/approve`.

> **Auth Note**: Start `dsh web --no-open`, exchange the local launch URL for a session cookie in memory, and never paste launch URLs, cookies, or full exports (`contextpilot-export.json`) into issues, logs, or public repositories.

## Verified Results & Benchmarks

- **Unit & Integration Tests**: **53 / 53 passing** (33 existing regressions + 20 V1.1 Phase 1 tests covering lifecycle binding, HTTP review, migration, and dual-process writes).
- **Safe Exact-Deduplication Token Reduction (Synthetic Benchmark)**: Heuristic count `7,634 → 4,784` (**-37.33%**); official DeepSeek-V3 tokenizer content count `7,783 → 4,873` (**-37.39%**). See [TOKEN-BENCHMARK.md](docs/TOKEN-BENCHMARK.md) and [verification-results.json](docs/verification-results.json).
- **Real DSH CLI & Browser Checks**: Verified plugin install/uninstall, authenticated HTTP 200 / unauthenticated 401, restart persistence, project isolation, and Chrome viewport checks (`1365×900` & `390×844`).

### Known Limitations

- Real DSH CLI verification targets Windows + DSH `0.2.2-rc.1` isolated `web` profile; Electron Desktop compatibility remains unverified.
- Archive and import payloads are not guaranteed to be fully redacted; HTTP import bodies are capped at `4 MiB` (larger backups can be imported offline via `MemoryStore.importData()`).
- See [LIMITATIONS.md](docs/LIMITATIONS.md), [SAFETY-STATUS.md](docs/SAFETY-STATUS.md), and [ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.

## Roadmap

- Add GitHub Actions CI for `npm run check` and `npm test`.
- Release V1.1 once remote-model task quality benchmarks, semantic retrieval options, and Electron Desktop verification are completed (see [V1.1.md](docs/V1.1.md)).

## License

Licensed under the [MIT License](./LICENSE).
