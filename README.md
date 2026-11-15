# DSH ContextPilot

**Version 1.0.0 · Local-first memory and token optimization plugin for DeepSeek Harness (DSH)**

[中文说明](#中文说明) · [English](#english)

## 中文说明

DSH ContextPilot 提供长期 DSH 对话的本地记忆、项目隔离、历史召回和显式上下文优化 API。当前版本为待真实宿主集成验证的实现：压缩源消息保存为本地档案，可手动恢复；尚未提供自动回滚接口。普通记忆新增/内容编辑使用常见凭据格式过滤，导入及原始档案没有完整脱敏保证。默认不上传聊天内容，也不依赖云端数据库或付费 Embedding API。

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

要求：Windows、PowerShell 7、Node.js 20+、DSH 兼容 Cordis 宿主和已加入 PATH 的 `dsh` CLI。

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

当前开发机未找到 `dsh` CLI，安装脚本会只打印命令而不修改 DSH。

### 使用

下面的 URL 以 `http://127.0.0.1:3080` 为示例；替换为实际 DSH 地址和端口。接口应通过宿主的可信本地连接访问。端口未经过本机 DSH 实测。

```powershell
$api = 'http://127.0.0.1:3080/dsh-contextpilot/api'

# 写入明确指定项目的记忆
$memory = @{ projectId = 'demo'; content = 'Use PowerShell 7'; category = 'decision'; pinned = $true }
Invoke-RestMethod -Method Post -Uri "$api/memory" -ContentType 'application/json' -Body ($memory | ConvertTo-Json)

# 按项目检索，项目 ID 必须与写入时一致
Invoke-RestMethod -Uri "$api/memory/search?q=PowerShell&project=demo"

# 设置默认项目；/project 写入元数据，不会自动切换默认项目
$config = @{ activeProject = 'demo' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$api/config" -ContentType 'application/json' -Body $config

# 有限预算召回，返回 text 供协作方使用，不自动注入 DSH
$recall = @{ query = 'PowerShell'; projectId = 'demo'; maxTokens = 200 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$api/recall" -ContentType 'application/json' -Body $recall

# 显式压缩消息；必须由调用者提供消息列表
$messages = @{ messages = @(@{ role = 'user'; content = 'Continue demo project' }); maxTokens = 1000 }
Invoke-RestMethod -Method Post -Uri "$api/compact" -ContentType 'application/json' -Body ($messages | ConvertTo-Json -Depth 6)

# 导出结构化数据；原始 archives 目录需单独备份
Invoke-RestMethod -Uri "$api/export" | ConvertTo-Json -Depth 100 | Set-Content -Encoding utf8 contextpilot-export.json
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

89.74% 是本地样本的估算结果，不代表真实 API Token 用量下降，也不是官方 Tokenizer 验证结果；API 估算值会标记为 `estimated: true`。

### 已知限制

- 未完成真实 `dsh` CLI 安装和加载验证。
- 登录后的 Dashboard 尚未完成实际桌面会话验收。
- 尚未通过真实 Tokenizer 验证 Token 节省效果。
- 2026-11-09 的本地检查未确认可用的公开上下文构建或工具结果拦截合同；这不证明所有 DSH 版本都没有该接口。
- 因此不能宣称完整拦截 DSH 原生上下文构建流程；项目使用公开服务，不修改 DSH 核心或私有接口。
- JSON 导出包含档案元数据，不内嵌原始档案；完整备份需要复制整个数据目录。`reset` 和关键词删除不会清除原始档案；彻底删除请停用宿主后使用卸载脚本的 `-PurgeData`。
- 摘要使用抽取和截断，尚未证明任意代码、约束或关键事实的完整保留率。预算无法容纳受保护内容时可能超预算。
- 请求信任校验缺失/异常时当前适配器会继续处理，不能将 HTTP API 暴露给不可信网络；此安全边界仍需加固。

详见 [PHASE-0](docs/PHASE-0.md)、[LIMITATIONS](docs/LIMITATIONS.md)、[ARCHITECTURE](docs/ARCHITECTURE.md)、[TEST-REPORT](docs/TEST-REPORT.md) 和 [V1.1](docs/V1.1.md)。

### V1.1 计划

真实 DSH 集成验证、官方 Tokenizer 适配、检索优化、多进程存储锁、Dashboard 视觉测试和可选 `billion-context` 状态适配。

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

The current DSH public plugin surface has no verified context-builder or tool-output interception hook. Real CLI loading, logged-in Dashboard behavior and provider token usage remain to be verified. See [docs/PHASE-0.md](docs/PHASE-0.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TEST-REPORT.md](docs/TEST-REPORT.md) and [docs/V1.1.md](docs/V1.1.md).
