# DSH ContextPilot

**Version 1.0.0 · Local-first memory and token optimization plugin for DeepSeek Harness (DSH)**

**当前工作区包含 V1.1 Phase 1 自动生命周期集成（尚未发布新版本）。** [接口审计](docs/V1.1-PHASE1-API-AUDIT.md) · [验收报告](docs/V1.1-PHASE1-TEST-REPORT.md)

[中文说明](#中文说明) · [English](#english)

## 中文说明

DSH ContextPilot 提供长期 DSH 对话的本地记忆、项目隔离、历史召回和显式上下文优化 API。已通过官方 DSH CLI `0.2.2-rc.1` 的隔离 web profile 安装与 HTTP 集成验证。压缩源消息保存为本地档案，可手动恢复；尚未提供自动回滚接口。普通记忆新增/内容编辑使用常见凭据格式过滤，导入及原始档案没有完整脱敏保证。默认不上传聊天内容，也不依赖云端数据库或付费 Embedding API。

### 核心功能

- 本地 JSON 存储：长期记忆、项目、会话、压缩记录和原始档案。
- 项目隔离与记忆去重：按项目指纹合并重复记忆，避免跨项目误召回。
- 关键词检索：结合项目匹配、置顶、重要性、置信度、新鲜度和 Token 预算。
- 工具输出优化：只合并相同日志行，不截断唯一代码、路径、错误或堆栈。
- 压缩与源数据保留：只去除完全相同的普通助手消息，预算不足明确拒绝；原始数据保存在档案中，恢复需手动读取。
- 原子写入、损坏恢复、包含原始档案的完整导入导出、关联删除与磁盘重置。
- DSH HTTP API、Dashboard、`/context` 和 `/memory` 命令适配。
- V1.1 Phase 1：官方 Workspace/Session 自动关联、请求前检索、用户级参考上下文注入、完成轮次的记忆审核队列；不需要先执行 `/memory search`。

### 架构

```text
DSH Cordis host
   │ webServer / connection / commands
   ▼
lib/index.js ── Dashboard + API + command adapter
   ├── lib/storage.js ── JSON store, archives, recovery
   ├── lib/engine.js ─── redaction, retrieval, dedupe, compaction
   └── lib/lifecycle.js ─ official Workspace / Agent / Session / user-context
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

#### 自动记忆工作流（V1.1 Phase 1）

正常打开项目并启动会话即可。插件使用官方 Workspace UUID，不用终端当前目录或全局 `activeProject` 猜测项目。新 Session、恢复 Session、同项目的多个 Session 都在同一官方项目作用域检索。

在正常对话中发送明确确认句，例如 `确认：数据库使用 PostgreSQL。` 或 `decision: database use PostgreSQL`。只有成功完成的轮次进入默认审核队列；助手推测、工具输出、生成的运行时上下文、引用/代码块、失败及取消轮次不会自动保存。筛选是保守规则，不使用外部模型。

```text
/context status                 # 查看当前 scope.project_id 和 session_id
/memory review                  # 查看本项目待审内容及 candidate_id
/memory approve <candidate_id>  # 明确批准；冲突记录也保留旧记忆，不覆盖
/memory reject <candidate_id>
```

批准后开启同项目新会话，直接询问 `数据库应该使用什么？`，相关记忆会自动以带来源的 **user 级历史资料快照**参与请求，不会变成 system/developer 指令。无关键词命中、项目身份未知、服务故障、检索超时或预算不足时不注入。宿主负责快照去重和重试；本插件不修改原消息、ID 或工具调用关系。

#### 自动功能配置

通过已认证的 `POST /dsh-contextpilot/api/config` 修改，仍使用下方 PowerShell 示例创建的 `$api` 和 `$dshSession`；Dashboard 保留现有界面，审核也可通过命令完成。

| 配置 | 默认值 | 含义 |
|---|---|---|
| enabled | true | false 关闭自动检索、注入和采集；原有手动命令保留 |
| auto_retrieve | true | 独立关闭检索 |
| auto_inject | true | 独立关闭注入，仍可检索和采集 |
| auto_capture | review | off / review / auto；auto 仅保存明确确认且无检测到冲突的候选，否则送审 |
| max_context_tokens | 1200 | 新增记忆参考文本的估算预算，1–8192；包括插件边界，不包含宿主公共快照包装 |
| project_isolation | true | 安全开关；false 停止自动参与，不会放宽为跨项目检索 |
| debug | false | 仅记录状态、耗时、估算量，不输出记忆原文或凭据 |

```powershell
# 关闭全部自动功能
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/config" -ContentType 'application/json' -Body '{"enabled":false}'
# 重新启用，采用审核模式；原 maxContextTokens 压缩预算与此独立
Invoke-RestMethod -WebSession $dshSession -Method Post -Uri "$api/config" -ContentType 'application/json' -Body '{"enabled":true,"auto_retrieve":true,"auto_inject":true,"auto_capture":"review","max_context_tokens":1200,"project_isolation":true}'
```

迁移保持 schema_version=1 和旧配置；新增字段有默认值，原手动 API 保留。**旧记忆及导入记忆默认不参与自动召回**，因旧版无法证明导入来源。明确审查内容后，可通过 `POST /api/memory/approve`，提交 `{"memory_id":"…","project_id":"…"}` 批准。旧手工项目名不会自动映射为官方 UUID；需要用户明确将选定记录归入 `/context status` 显示的项目（停用宿主后使用公开 `MemoryStore.updateMemory(id,{project_id})`，再 `approveMemory(id,project_id)`，或在当前项目重新 `/memory pin`）。升级前保留完整备份；备份可能含敏感信息。

目录移动没有官方透明重绑定接口：旧 Session 的官方关联保留，新位置的新 Session 使用独立 Workspace，需明确审核迁移记忆。切换执行子目录不切换项目。插件删除/重置和缓存失效不删除 DSH 自己的聊天档案，已送入历史的资料可能仍存在于原 Session 中；需要彻底移除时同时管理宿主 Session 和外部备份。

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
GET  /lifecycle    GET/POST /review   POST /memory/approve
```

命令适配（已通过真实 DSH 官方命令注册器执行，按接收 Session 的项目隔离）：

```text
/context status
/context stats
/context budget
/context compact
/memory search <关键词>
/memory pin <内容>
/memory forget <关键词>
/memory export
/memory review
/memory approve <candidate_id>
/memory reject <candidate_id>
```

`/context compact` 提供显式 API 使用提示；需要通过 `POST /api/compact` 传入 `messages`。自动记忆走独立官方 context 合同，不对原生聊天做自动有损压缩。`/memory export` 仍导出整个插件数据库，包含其他项目及原档案；不是当前项目专属备份。

### 验证结果

- 原有 33 项回归与新增 20 项测试，共 **53 项**通过；覆盖自动生命周期、HTTP 审核、旧数据迁移和真实双进程写入。
- 真实 DSH Web 宿主完成自动召回、项目隔离、审核批准、进程重启恢复、开关和故障降级；使用本地确定性测试 Provider，验证请求边界，不代表真实远程模型或账单验证。见 [Phase 1 报告](docs/V1.1-PHASE1-TEST-REPORT.md)。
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
- 自动记忆已通过官方生命周期和用户级 context 接入，不等于完整拦截/压缩 DSH 原生上下文；未改写冻结的 LLM 请求。历史资料边界提示不能保证模型永不受提示注入影响。
- 自动采集及冲突检测是保守的词汇规则，不能证明语义冲突或事实完整性；默认审核。队列上限 1000 条，不会无限追加完整聊天。
- 完整备份和关联删除已实现；旧版只有档案索引的备份需要原档案文件才能恢复。HTTP 请求体上限为 4 MiB，更大的备份可通过公开 `MemoryStore.importData()` 离线恢复。
- 无法同时保证任意历史的完整保留和任意小预算；当前明确拒绝超预算任务，供用户扩大预算或调整任务范围。
- 写入使用相邻独占锁和写前重载，已有双进程追加验证；竞争时自动路径降级。异常进程退出可能留下 `.write-lock`，插件不会擅自删除，需停用所有写入方后人工核实。没有掉电、网络文件系统锁或系统级安全擦除保证。外部备份另行管理。

详见 [PHASE-0](docs/PHASE-0.md)、[LIMITATIONS](docs/LIMITATIONS.md)、[ARCHITECTURE](docs/ARCHITECTURE.md)、[TEST-REPORT](docs/TEST-REPORT.md) 和 [V1.1](docs/V1.1.md)。

### V1.1 计划

Phase 1 已落实官方生命周期自动记忆及原生命令协议，详见本轮报告。真实 API 用量/质量、语义检索及历史版本/Electron 矩阵属于后续工作。

## English

DSH ContextPilot is a local-first memory and context optimization plugin for DeepSeek Harness. It stores traceable project memory, retrieves relevant history, and performs reversible optimization for duplicate messages and noisy tool output.

The plugin archives explicit compaction inputs, preserves unique messages and filters common credential patterns on ordinary memory writes. Archive/import payloads are not fully redacted. Source recovery is manual. No cloud database or paid embedding API is required.

Features include project-isolated JSON memory, bounded keyword retrieval, memory dedupe, tool-output filtering, reversible compaction, corruption recovery, import/export, a trust-fenced DSH HTTP API, a Dashboard, and `/context`/`/memory` command adapters.

```powershell
Set-Location 'C:\Projects\dsh-contextpilot' # replace with your clone directory
npm pack
.\scripts\install.ps1 -Profile web
```

The working tree includes unreleased V1.1 Phase 1: official Workspace/Session binding, pre-step retrieval, optional user-role reference context, and completed-turn memory review. Send an explicit statement such as `decision: database use PostgreSQL`, then `/memory review` and `/memory approve <candidate_id>`. A new Session in the same official Workspace can recall it without a search command. No paid model calls are added. Config keys and safe migration are described above; imported/legacy memories require local approval, and unknown project identity never falls back to another project.

The repository contains 53 passing tests (33 unchanged regressions + 20 new checks). The safe exact-deduplication sample reduces heuristic content counts by 37.33%; the official DeepSeek-V3 tokenizer counts 7,783 → 4,873 content tokens (37.39%). These are synthetic content comparisons, not provider bills. The former 89.74% lossy result is retired.

Real CLI installation and loading were verified on Windows with DSH 0.2.2-rc.1 in an isolated web profile: authenticated status, stats, Dashboard HTTP, memory persistence and explicit compaction passed. See [docs/DSH-INTEGRATION.md](docs/DSH-INTEGRATION.md), [docs/PHASE-0.md](docs/PHASE-0.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md) and [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

Authenticated Chrome desktop/mobile refresh and export checks pass. Trust failures deny requests (503), full backups include original archives, forget/reset clean managed disk copies, and impossible budgets return 422 without truncating unique messages. Phase 1 also passes real official Web/Agent/Session lifecycle acceptance with a deterministic local Provider, including native command execution, retry, streaming and process restart. This is not a remote-model or billing benchmark. Electron compatibility remains unverified. See [Phase 1 evidence](docs/V1.1-PHASE1-TEST-REPORT.md) and [safety status](docs/SAFETY-STATUS.md).

The verified DSH CLI requires Node >=24.9.0. HTTP clients must first exchange the local launch URL for a cookie and send it on subsequent requests; unauthenticated status requests return 401. Public sanitized check results are available in [docs/verification-results.json](docs/verification-results.json).
