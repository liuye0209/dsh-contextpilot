# DSH ContextPilot

**Version 1.0.0 · Local-first memory and token optimization plugin for DeepSeek Harness (DSH)**

[中文说明](#中文说明) · [English](#english)

## 中文说明

DSH ContextPilot 提供长期 DSH 对话的本地记忆、项目隔离、历史召回和显式上下文优化 API。已通过官方 DSH CLI `0.2.2-rc.1` 的隔离 web profile 安装与 HTTP 集成验证。压缩源消息保存为本地档案，可手动恢复；尚未提供自动回滚接口。普通记忆新增/内容编辑使用常见凭据格式过滤，导入及原始档案没有完整脱敏保证。默认不上传聊天内容，也不依赖云端数据库或付费 Embedding API。

### 核心功能

- 本地 JSON 存储：长期记忆、项目、会话、压缩记录和原始档案。
- 项目隔离与记忆去重：按项目指纹合并重复记忆，避免跨项目误召回。
- 关键词检索：结合项目匹配、置顶、重要性、置信度、新鲜度和 Token 预算。
- 工具输出优化：只合并相同日志行，不截断唯一代码、路径、错误或堆栈。
- 压缩与源数据保留：重复消息去除、抽取摘要、预算控制；原始数据保存在档案中，恢复需手动读取。
- 原子写入、损坏恢复、包含原始档案的完整导入导出、关联删除与磁盘重置。
- DSH HTTP API、Dashboard、`/context` 和 `/memory` 命令适配。

### 架构

```text
DSH Cordis host
   │ webServer / connection / commands
   ▼
lib/index.js ── Dashboard + API + command adapter
   ├── lib/storage.js ── JSON store, archives, recovery
   └── lib/engine.js ─── redaction, retrieval, dedupe, compaction
```

运行数据默认位于 `%USERPROFILE%\.dsh\contextpilot`。L0 系统/开发者指令由宿主控制；L1-L4 由记忆、项目、会话档案和显式 API 输入承载。

### 安装

已验证环境：Windows x64、PowerShell 7、Node.js 26.7.0、官方 DSH CLI `0.2.2-rc.1`。该 DSH 版本要求 Node ≥24.9.0；插件核心库的独立最低要求是 Node 20。安装前应确保 `dsh` 在当前终端 PATH 中。完整隔离安装步骤见 [真实 CLI 验证报告](docs/DSH-INTEGRATION.md)。

```powershell
Set-Location 'C:\Projects\dsh-contextpilot' # replace with your clone directory
npm pack
.\scripts\install.ps1 -Profile web
```

脚本调用：

```powershell
dsh plugin --profile web add .\dsh-contextpilot-1.0.0.tgz
```

卸载：

```powershell
.\scripts\uninstall.ps1 -Profile web
.\scripts\uninstall.ps1 -Profile web -PurgeData
```

已于 2026-11-15 使用官方 `@deepseek-ai/dsh@0.2.2-rc.1` 在隔离 `DSH_HOME` 完成真实安装、启动、HTTP 认证和接口验证。CLI 安装在独立验证目录，未修改用户全局 PATH。DSH 自身要求 Node ≥24.9。复现步骤见 [真实 CLI 验证报告](docs/DSH-INTEGRATION.md)。如果当前终端找不到 `dsh`，安装脚本仍会只打印命令。

### 使用

先运行 `dsh web --no-open`，使用终端打印的启动 URL 完成认证。示例会在本机内存中保留 Cookie；不要把启动 URL 或 Cookie 发到 Issue、日志或仓库。实际测试使用系统分配的回环端口，不要求 3080。

```powershell
$launchUrl = Read-Host 'Paste the launch URL printed by your local dsh web process'
$landing = Invoke-WebRequest -Uri $launchUrl -SessionVariable dshSession
$origin = ([uri]$launchUrl).GetLeftPart([System.UriPartial]::Authority)
$api = "$origin/dsh-contextpilot/api"

# 写入明确指定项目的记忆
$memory = @{ projectId = 'demo'; content = 'Use PowerShell 7'; category = 'decision'; pinned = $true }
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/memory" -ContentType 'application/json' -Body ($memory | ConvertTo-Json)

# 按项目检索，项目 ID 必须与写入时一致
Invoke-RestMethod -WebSession $dshSession -Uri "$api/memory/search?q=PowerShell&project=demo"

# 设置默认项目；/project 写入元数据，不会自动切换默认项目
$config = @{ activeProject = 'demo' } | ConvertTo-Json
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/config" -ContentType 'application/json' -Body $config

# 有限预算召回，返回 text 供协作方使用，不自动注入 DSH
$recall = @{ query = 'PowerShell'; projectId = 'demo'; maxTokens = 200 } | ConvertTo-Json
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/recall" -ContentType 'application/json' -Body $recall

# 显式压缩消息；必须由调用者提供消息列表
$messages = @{ messages = @(@{ role = 'user'; content = 'Continue demo project' }); maxTokens = 1000 }
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/compact" -ContentType 'application/json' -Body ($messages | ConvertTo-Json -Depth 6)

# 导出完整备份，包含 archive_contents；备份可能含敏感原始内容，请勿公开
Invoke-RestMethod -WebSession $dshSession -Uri "$api/export" | ConvertTo-Json -Depth 100 | Set-Content -Encoding utf8 contextpilot-export.json
```

Dashboard：`http://<DSH host>/dsh-contextpilot`

API 前缀：`/dsh-contextpilot/api/`

接口包括：

```text
GET  /status       GET  /stats        GET/POST /config
GET  /memory/search  POST /memory      DELETE /memory
POST /project      POST /recall       POST /compact
POST /tool-output  GET  /export       POST /import
POST /reset
```

命令适配（注册已测试，真实 DSH 参数传递与返回值协议尚未验证，使用 HTTP API 作为可靠调用入口）：

```text
/context status
/context stats
/context budget
/context compact
/memory search <关键词>
/memory pin <内容>
/memory forget <关键词>
/memory export
```

`/context compact` 会提示宿主限制，因为当前公开 DSH API 不会把当前消息列表交给普通插件；需要通过 `POST /api/compact` 显式传入 `messages`。

### 验证结果

- 33 项 Node 测试全部通过，包含信任校验异常、完整备份恢复、关联删除和预算拒绝回归。
- JavaScript 语法检查通过。
- 当前保守策略的本地合成样本估算：7,634 → 4,784，降幅 **37.33%**。
- DeepSeek 官方 V3 tokenizer（固定模型修订版）对同一合成消息内容计数：7,783 → 4,873，降幅 **37.39%**。不包含聊天模板、工具 schema 或真实 API 账单。
- 真实 DSH CLI：插件安装、启动认证、状态/统计/Dashboard HTTP 200、无认证请求 401、记忆写入与重启恢复、项目隔离及显式压缩通过；卸载已验证。
- Chrome 认证页面在 1365×900 和 390×844 下通过刷新、导出、布局及控制台检查；使用独立浏览器资料。

可复现步骤：[DSH-INTEGRATION](docs/DSH-INTEGRATION.md)。可公开的结构化验证结果：[verification-results.json](docs/verification-results.json)。此数据仅含检查结果及合成基准，不包含用户记忆、凭据、启动令牌或 Cookie。

旧版 89.74% 使用了有损摘要和截断，已撤下作为当前优化指标。现在默认保留全部唯一消息，只对完全相同的普通助手消息去重；不会为了指标删掉用户请求或事实。官方 tokenizer 的复现脚本及结果见 [TOKEN-BENCHMARK](docs/TOKEN-BENCHMARK.md) 和 [tokenizer-results.json](docs/tokenizer-results.json)。运行时 API 的启发式计数继续标记 `estimated: true`。

### 安全与数据完整性修复

- 信任服务缺失、抛错或返回非法结果：拒绝请求，HTTP 503；正常未认证请求为 401。
- 备份现在包含 `archive_contents`，可在新目录恢复原始档案。导入先校验数据，不采用备份中的磁盘路径；写入失败会尝试恢复原目录。
- `forget` 清除匹配记忆、引用它的摘要/档案及过时恢复副本；空关键词被拒绝。`reset` 清理插件数据目录中的数据库、原始档案及恢复副本。外部手工备份不在删除范围内。
- 预算不足时保留完整结果，返回 HTTP 422、`status: budget_exceeded` 和 `requires_action: true`；调用方必须处理预算问题，不应把结果直接送给模型。

修复范围、接口依据与剩余工作见 [SAFETY-STATUS](docs/SAFETY-STATUS.md)。

### 已知限制

- 真实 CLI 验证覆盖 Windows、Node 26.7.0、DSH `0.2.2-rc.1` 和独立 web profile；不代表旧 Desktop 版本或所有 profile 都兼容。
- Chrome 桌面/手机布局已验证，尚未验证 Electron Desktop 和所有历史版本；`engines.dsh` 限定为已验证的 `0.2.2-rc.1`。
- 已有官方 V3 tokenizer 内容计数对照，仍缺指定模型/路由的真实 API 用量和任务质量对照。
- 当前 DSH 有公开的 system-prompt assembly、`agent/pre-step`、`llm/stream` 和 Session 扩展点；插件尚未接入完整自动上下文管理。请求不能在 `llm/stream` 中随意重写，必须保持宿主的持久化、消息标识和工具调用配对。
- 原生命令的参数/返回值协议仍待真实调用验证。
- 完整备份和关联删除已实现；旧版只有档案索引的备份需要原档案文件才能恢复。HTTP 请求体上限为 4 MiB，更大的备份可通过公开 `MemoryStore.importData()` 离线恢复。
- 无法同时保证任意历史的完整保留和任意小预算；当前明确拒绝超预算任务，供用户扩大预算或调整任务范围。
- 存储仍面向单进程；没有完成多进程锁、掉电恢复和系统级安全擦除验证。已复制到插件目录外的备份需另行管理。

详见 [PHASE-0](docs/PHASE-0.md)、[LIMITATIONS](docs/LIMITATIONS.md)、[ARCHITECTURE](docs/ARCHITECTURE.md)、[TEST-REPORT](docs/TEST-REPORT.md) 和 [V1.1](docs/V1.1.md)。

### V1.1 计划

在 CLI、Chrome UI、完整备份和官方 tokenizer 对照基础上，继续原生命令、基于公开 Session/agent 生命周期的宿主接入、真实 API 用量/质量对照、多进程锁和历史版本矩阵验证。

## English

DSH ContextPilot is a local-first memory and context optimization plugin for DeepSeek Harness. It stores traceable project memory, retrieves relevant history, and performs reversible optimization for duplicate messages and noisy tool output.

The plugin archives source payloads before lossy compaction and filters common credential patterns on ordinary memory writes. Archive/import payloads are not fully redacted. Manual source recovery is available; automatic rollback and complete fact retention are not verified. No cloud database or paid embedding API is required.

Features include project-isolated JSON memory, bounded keyword retrieval, memory dedupe, tool-output filtering, reversible compaction, corruption recovery, import/export, a trust-fenced DSH HTTP API, a Dashboard, and `/context`/`/memory` command adapters.

```powershell
Set-Location 'C:\Projects\dsh-contextpilot' # replace with your clone directory
npm pack
.\scripts\install.ps1 -Profile web
```

The repository contains 33 passing deterministic tests. The safe exact-deduplication sample reduces heuristic content counts by 37.33%; the official DeepSeek-V3 tokenizer counts 7,783 → 4,873 content tokens (37.39%). These are synthetic content comparisons, not provider bills. The former 89.74% lossy result is retired.

Real CLI installation and loading were verified on Windows with DSH 0.2.2-rc.1 in an isolated web profile: authenticated status, stats, Dashboard HTTP, memory persistence and explicit compaction passed. See [docs/DSH-INTEGRATION.md](docs/DSH-INTEGRATION.md), [docs/PHASE-0.md](docs/PHASE-0.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md) and [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

Authenticated Chrome desktop/mobile refresh and export checks now pass. Trust failures deny requests (503), full backups include original archives, forget/reset clean managed disk copies, and impossible budgets return 422 without truncating unique messages. See [docs/SAFETY-STATUS.md](docs/SAFETY-STATUS.md). Native command invocation, Electron compatibility and real provider billing remain unverified.

The verified DSH CLI requires Node >=24.9.0. HTTP clients must first exchange the local launch URL for a cookie and send it on subsequent requests; unauthenticated status requests return 401. Public sanitized check results are available in [docs/verification-results.json](docs/verification-results.json).
