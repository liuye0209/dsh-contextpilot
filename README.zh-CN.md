[English](./README.md) | 简体中文

# DSH ContextPilot

[![Version](https://img.shields.io/badge/Version-v1.0.0-0F172A?style=flat-square)](#快速开始)
[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20_(DSH_CLI_%3E%3D24.9)-339933?style=flat-square&logo=node.js&logoColor=white)](#快速开始)
[![Tests: 53 Passing](https://img.shields.io/badge/Tests-53_Passing-16A34A?style=flat-square)](#验证结果与基准数据)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)

面向 **DeepSeek Harness (DSH)** 的本地优先记忆、项目隔离检索与可逆上下文预算优化插件。已通过官方 DSH CLI（`0.2.2-rc.1`）隔离 web profile 安装与 HTTP 集成验证，默认不上传聊天内容，也不依赖云端数据库或付费 Embedding API。

> **工作区说明**：当前工作区包含尚未发版的 **V1.1 Phase 1** 自动生命周期集成（官方 Workspace/Session 绑定、请求前检索、用户级参考上下文注入与完成轮次审核队列）。详见 [接口审计](docs/V1.1-PHASE1-API-AUDIT.md) 与 [验收报告](docs/V1.1-PHASE1-TEST-REPORT.md)。

## 命令与生命周期输出预览

以下为在隔离 `DSH_HOME` 下调用 `lib/index.js` 注册的 `/memory` 与 `/context` 原生命令处理器实跑返回的 `CommandResult` JSON 负载：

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

## 核心痛点与特性

长周期 DSH 编程对话容易堆积重复工具日志并在跨会话后遗失历史决策，而粗暴的有损截断又会静默删掉关键需求或报错堆栈。

- **本地优先与项目严格隔离**：使用本地 JSON（默认 `%USERPROFILE%\.dsh\contextpilot`）持久化长期记忆、项目、会话、压缩记录与原始档案，按项目指纹去重，杜绝跨项目误召回。
- **有限预算关键词检索**：综合项目匹配、置顶、重要性、置信度、新鲜度与 Token 预算排序召回，零外部模型或 Embedding 调用成本。
- **无损日志合并与可逆压缩**：仅合并完全相同的日志行与重复普通助手消息，不截断唯一代码、路径、错误或堆栈；所有压缩源消息均保留为本地档案供手动恢复。
- **自动记忆生命周期（V1.1 Phase 1）**：直接绑定官方 Workspace UUID 与 Session，按保守规则捕获显式确认句（如 `确认：数据库使用 PostgreSQL`）进入审核队列，批准后以带来源的 **user 级历史参考快照**参与同项目后续请求（绝不提升为 `system`/`developer` 指令）。
- **完整宿主适配**：提供受信任边界保护的 HTTP API、Dashboard 页面以及 `/context`、`/memory` 原生命令适配。

## 架构与工程决策

```text
DSH Cordis 宿主
   │ webServer / connection / commands
   ▼
lib/index.js ──────── Dashboard + 认证隔离 HTTP API + 命令适配器
   ├── lib/storage.js ── 原子 JSON 存储、原始档案、写锁与损坏恢复
   ├── lib/engine.js ─── 凭据过滤、预算检索、去重与无损压缩
   └── lib/lifecycle.js ─ 官方 Workspace / Agent / Session 绑定与用户级上下文注入
```

### 关键工程取舍

1. **故障关闭的信任边界（`401` / `503`）**：未认证请求返回 HTTP `401`；当宿主信任服务缺失、抛错或返回非法状态时直接拒绝请求（HTTP `503`），绝不降级放行。
2. **预算不足显式拒绝，拒绝静默有损截断（`HTTP 422`）**：当 `maxTokens` 无法在不删唯一消息的前提下完成压缩时，保留完整结果并返回 HTTP `422`（`status: budget_exceeded`、`requires_action: true`）。旧版有损截断产生的 89.74% 指标已主动撤下。
3. **原子写入、独占锁与安全迁移**：采用相邻 `.write-lock` 独占锁 + 写前重载（通过双进程并发写入验证）；导入备份前先完整校验数据并忽略备份中的磁盘路径。旧版与导入记忆默认不自动参与召回，须经用户显式审批。
4. **保守自动采集与凭据过滤**：普通记忆写入时过滤常见凭据格式；自动采集仅作用于成功完成的轮次（忽略助手推测、工具输出、代码块与取消轮次），默认开启 `review` 人工审核模式。

## 快速开始

### 环境要求

- **插件核心库与本地测试**：Node.js `>= 20`
- **官方 DSH CLI 实机集成**：已验证环境为 Windows x64、PowerShell 7、官方 `@deepseek-ai/dsh@0.2.2-rc.1`（DSH CLI 自身要求 Node.js `>= 24.9.0`，完整步骤见 [DSH-INTEGRATION.md](docs/DSH-INTEGRATION.md)）

### 本地运行语法检查与测试（任意系统，Node >= 20）

```bash
git clone https://github.com/liuye0209/dsh-contextpilot.git
cd dsh-contextpilot
npm run check
npm test
```

### 打包并安装到 DSH（`web` Profile，PowerShell）

```powershell
npm pack
.\scripts\install.ps1 -Profile web
# 底层调用命令：
# dsh plugin --profile web add .\dsh-contextpilot-1.0.0.tgz
```

卸载（加 `-PurgeData` 同时清理插件数据目录）：

```powershell
.\scripts\uninstall.ps1 -Profile web
.\scripts\uninstall.ps1 -Profile web -PurgeData
```

### 原生命令与 HTTP API

```text
/context status | stats | budget | compact
/memory search <关键词> | pin <内容> | forget <关键词> | export
/memory review | approve <candidate_id> | reject <candidate_id>
```

Dashboard：`http://<DSH host>/dsh-contextpilot` · API 前缀：`/dsh-contextpilot/api/`
接口：`GET /status`、`GET /stats`、`GET/POST /config`、`GET /memory/search`、`POST/DELETE /memory`、`POST /project`、`POST /recall`、`POST /compact`、`POST /tool-output`、`GET /export`、`POST /import`、`POST /reset`、`GET /lifecycle`、`GET/POST /review`、`POST /memory/approve`。

#### 自动生命周期核心配置（`POST /dsh-contextpilot/api/config`）

| 配置项 | 默认值 | 说明 |
| :--- | :---: | :--- |
| `enabled` | `true` | `false` 时关闭全部自动检索、注入与采集，保留手动命令 |
| `auto_retrieve` / `auto_inject` | `true` | 分别独立控制自动检索与自动注入 |
| `auto_capture` | `review` | `off` / `review` / `auto`；默认送审，冲突记录保留旧记忆不覆盖 |
| `max_context_tokens` | `1200` | 自动注入参考文本估算预算（`1–8192`） |
| `project_isolation` | `true` | 安全开关，`false` 时停止自动参与而非放宽为跨项目检索 |
| `debug` | `false` | 仅记录状态、耗时与估算量，不输出记忆原文或凭据 |

> **认证与安全提示**：先运行 `dsh web --no-open`，使用终端打印的启动 URL 交换本机内存 Cookie；切勿把启动 URL、Cookie 或完整导出备份（`contextpilot-export.json`）发布到 Issue、日志或公开仓库。

## 验证结果与基准数据

- **单元与集成测试**：**53 / 53 项通过**（33 项既有回归 + 20 项 V1.1 Phase 1 新增测试，覆盖自动生命周期、HTTP 审核、旧数据迁移与双进程并发写入）。
- **无损精确去重压缩对比（合成样本）**：启发式计数 `7,634 → 4,784`（降幅 **37.33%**）；DeepSeek 官方 V3 tokenizer 内容计数 `7,783 → 4,873`（降幅 **37.39%**，不含聊天模板或真实 API 账单）。详见 [TOKEN-BENCHMARK.md](docs/TOKEN-BENCHMARK.md) 与 [verification-results.json](docs/verification-results.json)。
- **实机 CLI 与浏览器检查**：通过真实 DSH CLI 安装/卸载、认证接口 200 / 未认证 401、重启持久化、项目隔离以及 Chrome 桌面（`1365×900`）与移动（`390×844`）布局及控制台检查。

### 已知限制

- 真实 CLI 验证覆盖 Windows + DSH `0.2.2-rc.1` 隔离 `web` profile，尚未验证 Electron Desktop 与历史旧版 DSH。
- 原始档案与导入数据不保证完整脱敏；HTTP 导入请求体上限为 `4 MiB`（更大备份可通过 `MemoryStore.importData()` 离线恢复）。
- 完整边界与安全说明见 [LIMITATIONS.md](docs/LIMITATIONS.md)、[SAFETY-STATUS.md](docs/SAFETY-STATUS.md) 与 [ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 路线图

- 补充 GitHub Actions CI 自动执行 `npm run check` 与 `npm test`。
- 在补齐真实远程模型任务质量对照、语义检索与 Electron 矩阵验证后发布 V1.1（见 [V1.1.md](docs/V1.1.md)）。

## 许可证

基于 [MIT License](./LICENSE) 发布。
