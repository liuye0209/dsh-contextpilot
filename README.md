# DSH ContextPilot

**Version 1.0.0 · Local-first memory and token optimization plugin for DeepSeek Harness (DSH)**

[中文说明](#中文说明) · [English](#english)

## 中文说明

DSH ContextPilot 提供长期 DSH 对话的本地记忆、项目隔离、历史召回和显式上下文优化 API。已通过官方 DSH CLI `0.2.2-rc.1` 的隔离 web profile 安装与 HTTP 集成验证。压缩源消息保存为本地档案，可手动恢复；尚未提供自动回滚接口。普通记忆新增/内容编辑使用常见凭据格式过滤，导入及原始档案没有完整脱敏保证。默认不上传聊天内容，也不依赖云端数据库或付费 Embedding API。

### 核心功能

- 本地 JSON 存储：长期记忆、项目、会话、压缩记录和原始档案。
- 项目隔离与记忆去重：按项目指纹合并重复记忆，避免跨项目误召回。
- 关键词检索：结合项目匹配、置顶、重要性、置信度、新鲜度和 Token 预算。
- 工具输出优化：保留错误、警告、退出码、路径、代码和关键上下文。
- 压缩与源数据保留：重复消息去除、抽取摘要、预算控制；原始数据保存在档案中，恢复需手动读取。
- 原子写入、损坏恢复、导入导出、重置。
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

# 导出结构化数据；原始 archives 目录需单独备份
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

- 20 项 Node 测试全部通过。
- JavaScript 语法检查通过。
- 本地基准估算输入 Token 降幅为 **89.74%**。
- 真实 DSH CLI：插件安装、启动认证、状态/统计/Dashboard HTTP 200、无认证请求 401、记忆写入与重启恢复、项目隔离及显式压缩通过；卸载已验证。

可复现步骤：[DSH-INTEGRATION](docs/DSH-INTEGRATION.md)。可公开的结构化验证结果：[verification-results.json](docs/verification-results.json)。此数据仅含检查结果及合成基准，不包含用户记忆、凭据、启动令牌或 Cookie。

89.74% 是本地样本的估算结果，不代表真实 API Token 用量下降，也不是官方 Tokenizer 验证结果；API 估算值会标记为 `estimated: true`。

### 已知限制

- 真实 CLI 验证覆盖 Windows、Node 26.7.0、DSH `0.2.2-rc.1` 和独立 web profile；不代表旧 Desktop 版本或所有 profile 都兼容。
- 登录后的 Dashboard 尚未完成实际桌面会话验收。
- 尚未通过真实 Tokenizer 验证 Token 节省效果。
- 2026-11-09 的本地检查未确认可用的公开上下文构建或工具结果拦截合同；这不证明所有 DSH 版本都没有该接口。
- 因此不能宣称完整拦截 DSH 原生上下文构建流程；项目使用公开服务，不修改 DSH 核心或私有接口。
- JSON 导出包含档案元数据，不内嵌原始档案；完整备份需要复制整个数据目录。`reset` 和关键词删除不会清除原始档案；彻底删除请停用宿主后使用卸载脚本的 `-PurgeData`。
- 摘要使用抽取和截断，尚未证明任意代码、约束或关键事实的完整保留率。预算无法容纳受保护内容时可能超预算。
- 请求信任校验缺失/异常时当前适配器会继续处理，不能将 HTTP API 暴露给不可信网络；此安全边界仍需加固。

详见 [PHASE-0](docs/PHASE-0.md)、[LIMITATIONS](docs/LIMITATIONS.md)、[ARCHITECTURE](docs/ARCHITECTURE.md)、[TEST-REPORT](docs/TEST-REPORT.md) 和 [V1.1](docs/V1.1.md)。

### V1.1 计划

在已通过的 CLI/web HTTP 验证基础上，继续原生命令与浏览器视觉验证、官方 Tokenizer 适配、检索优化、多进程存储锁及可选 `billion-context` 状态适配。

## English

DSH ContextPilot is a local-first memory and context optimization plugin for DeepSeek Harness. It stores traceable project memory, retrieves relevant history, and performs reversible optimization for duplicate messages and noisy tool output.

The plugin archives source payloads before lossy compaction and filters common credential patterns on ordinary memory writes. Archive/import payloads are not fully redacted. Manual source recovery is available; automatic rollback and complete fact retention are not verified. No cloud database or paid embedding API is required.

Features include project-isolated JSON memory, bounded keyword retrieval, memory dedupe, tool-output filtering, reversible compaction, corruption recovery, import/export, a trust-fenced DSH HTTP API, a Dashboard, and `/context`/`/memory` command adapters.

```powershell
Set-Location 'C:\Projects\dsh-contextpilot' # replace with your clone directory
npm pack
.\scripts\install.ps1 -Profile web
```

The repository contains 20 passing deterministic tests and a passing JavaScript syntax check. The 89.74% local reduction is an estimate for the benchmark sample, not provider billing data and not an official-tokenizer result.

Real CLI installation and loading were verified on Windows with DSH 0.2.2-rc.1 in an isolated web profile: authenticated status, stats, Dashboard HTTP, memory persistence and explicit compaction passed. Browser visual acceptance and provider token usage remain unverified. See [docs/DSH-INTEGRATION.md](docs/DSH-INTEGRATION.md), [docs/PHASE-0.md](docs/PHASE-0.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md) and [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

The verified DSH CLI requires Node >=24.9.0. HTTP clients must first exchange the local launch URL for a cookie and send it on subsequent requests; unauthenticated status requests return 401. Public sanitized check results are available in [docs/verification-results.json](docs/verification-results.json).
