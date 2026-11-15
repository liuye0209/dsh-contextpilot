# Phase 0 — DSH 接口与可行性报告

检查日期：2026-11-09（Asia/Shanghai）

更新：2026-11-15 已在独立环境实际安装官方 DSH CLI 0.2.2-rc.1，完成插件安装及 authenticated HTTP 加载验证。以下表格保留初始调查状态，当前集成证据见 [DSH-INTEGRATION.md](DSH-INTEGRATION.md)。

接口调查更正：0.2.2-rc.1 官方包已确认 system-prompt assembly、`agent/pre-step`、Session surface 和 `llm/stream` 等公开扩展点。LLM 请求受深度冻结和持久化回放约束，不能在发送前随意改写。完整自动接入仍待实现，详见 [SAFETY-STATUS.md](SAFETY-STATUS.md)。初始“未发现合同”不能作为最新版本不存在扩展点的结论。

## 初始环境记录（2026-11-09）

| 项目 | 结果 |
| --- | --- |
| DSH Desktop | `0.2.1-rc.3` |
| 平台 | Windows x64 |
| Node | `24.21.0`（运行时元数据记录） |
| Python | `3.12.14`（运行时元数据记录） |
| `pwsh` | `7.6.7.0` |
| `dsh` CLI | 当前 PowerShell `PATH` 未找到 |
| 插件入口 | `package.json` 的 `main` 指向 ESM `lib/index.js` |
| Bundle 加载 | `dsh.bundle.patch` 插入 `{id,name}` 条目 |
| Host HTTP | `webServer.register()`；部分插件还使用 `tapIndex()` |
| 请求信任 | `connection.requestRejection(req)` |
| 命令服务 | 已安装原生插件使用 `ctx.commands.register({name,description,handler})` |
| 客户端槽位 | 样例使用 `ctx.slots.inject/register`，但不是上下文构建接口 |
| 模型/Tokenizer | 未发现可供普通插件稳定使用的公开 tokenizer/context-builder 合同 |

## 技术结论

公开插件面足以实现本地存储、管理 API、Dashboard、命令、项目隔离、记忆召回和显式压缩 API。没有证据表明插件可以安全地在 DSH 内部自动改写每次模型请求或工具结果；ContextPilot 不注入私有 API，也不改写官方运行时。

本机已存在 `billion-context` `0.1.209`，其文档和 bundle patch 明确提供 DSH 原生代理压缩与 `/acp` 命令。该项目适合作为透明模型流压缩的兼容方案，但它不是 ContextPilot 的运行时依赖。

## 当前验证边界（2026-11-15）

- 已完成：官方 CLI 0.2.2-rc.1 隔离安装、插件 web profile 加载及认证 HTTP 检查；不覆盖旧 Desktop 0.2.1-rc.3。
- 登录后的 Dashboard 视觉验收。
- 真实模型 Tokenizer 与 API 计量数据。
- 私有的上下文拼接、工具输出截取、模型信息服务合同。
