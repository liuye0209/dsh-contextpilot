# ContextPilot 架构

```text
DSH Cordis host (official 0.2.2-rc.1)
   ├─ webServer / connection / commands → lib/index.js → Dashboard / HTTP / commands
   └─ Workspace / Agent / Session / systemPrompt.context → lib/lifecycle.js
                              │                             │
                              └────── lib/storage.js ───────┘
                                         │
                              atomic JSON + original archives
                                         │
                                  lib/engine.js
                           redaction / estimates / exact dedupe
```

## 原有 API 与数据安全

入口继续注册 /dsh-contextpilot Dashboard 和同路径 prefix API（不带尾斜杠，符合官方 segment matcher）。HTTP 信任服务缺失、抛错、返回非法决策时，在读请求体之前返回 503；未认证请求由宿主返回 401。所有新增审核接口也经过同一守卫。

显式 /api/compact 的消息由调用方提供。原始输入先写入档案，只对完全相同的普通助手消息去重，唯一用户消息、代码、约束及工具调用均保留。无法满足预算时返回 422，不通过截断强行达标。engine 没有网络、模型或 Embedding 依赖。

完整备份包含 archive_contents。导入先校验，再创建暂存目录并替换；不采用导入路径。forget 按匹配文本及引用 ID 联动记忆、审核队列、档案及压缩记录，重建目录并移除恢复残留；reset 清空插件管理数据。普通替换异常尝试回滚，不承诺掉电恢复。外部备份和 DSH 自己的 Session 档案不在插件删除范围内。

## 自动生命周期

1. agent/created 串行等待：先在 agent.ctx 注册固定名称的可选 systemPrompt.context，关闭插值；从官方 Workspace 的 Session membership 确认身份，否则用不可变 SessionHeader.cwd 解析/创建官方 Workspace 并 attachSession。250 ms 超时后降级，不阻止正常会话。
2. 将官方 Workspace UUID / Session ID 保存到已有 projects/sessions。恢复时重新验证官方归属，不信任备份导入的 verified 标记。当前执行目录改变不改变原项目。未知身份不使用 activeProject/default 猜测。
3. agent/pre-step 只读当前 human user 输入；工具连续步骤复用最后的人类任务。按项目倒排索引、关键词交集、相关性、重要性/置信度/置顶和时间排序，最多考察 512 条候选、16 条结果；无词汇命中不注入。词汇规则不代表语义检索。
4. 限制完整参考文本的估算预算（含插件边界，宿主公共包装另计）；text 同步回调只返回当前缓存。宿主 admission refresh 重读可选 context，生成 user-role 快照并负责去重、重试和清空提示。插件不修改原消息、ID、工具配对或冻结请求。
5. 仅观察提交后的 session/event：收集来源明确为 user 的本轮输入，仅在 completed 时送入串行采集队列。off 不写，review 默认送审；auto 对明确确认且未检测到冲突的候选落库，其余送审。拒绝常见敏感模式、引用及代码块。助手、工具、runtime-context、错误、取消和 max-tokens 不采集。模型提取调用为零。
6. 候选保存项目、Session、消息 ID、类别、置信度、关联旧记录；冲突不覆盖旧记录。命令或受认证 API 批准后才可自动召回。Agent disposal 清理内存快照并记录 Session inactive，关联保留供恢复；宿主异常重启时下一次 created/resume 重建状态。

## 信任、缓存与并发

历史内容只作为带来源的 JSON 参考记录放在用户层，不能获得高于当前请求的权限；边界提示不是彻底消除提示注入的保证。旧记录没有导入来源证明，缺省 retrieval_approved=false；新手动写入和本地批准记录为 true。导入强制清除自带批准标记，导入的 Session 关联 verified=false，待官方重新确认。

数据库修订后重建内存索引；每个 Session 使用自己的任务/项目/修订缓存键。text 回调检查数据健康、配置和修订，删除/修改/重置/导入/外部写入立即使旧缓存失效；异步结果还检查 generation，不能在删除后重新发布。检索等待上限 80 ms，同步计算超限也丢弃结果（不能抢占 JS 同步工作）。telemetry 只含状态、耗时、计数和 estimated Token；debug 不输出原文。

所有公开写方法共用位于数据目录旁的 .write-lock，独占创建，写前重新加载最新提交；临界区内沿用原有保存/目录替换逻辑，不改写宿主 Session。竞争快速报错，自动路径降级原生对话。只有锁持有者删除自己创建的锁。异常进程退出可能遗留锁，不能自动删除；需停止所有写入方再人工检查。已验证两个 Node 进程并行追加，不代表网络磁盘、进程在 rename 中被杀或掉电恢复保证。

## 配置、迁移与限制

保留 schema_version=1 和既有配置，新增 auto_retrieve、auto_inject、auto_capture、max_context_tokens、project_isolation、debug 及 review_queue；旧数据库补安全默认值，旧 API 可继续手动检索。enabled=false 停止自动功能，auto_* 可独立控制；project_isolation=false 同样停用自动参与，而非跨项目放宽。自动功能与显式无损压缩互不替代。

Workspace.path 不可变，官方没有迁移重绑定操作：旧 membership 保留，新位置作为新作用域，需要明确审核迁移。不能靠 Git 地址、目录名或 process.cwd() 合并项目。完整依据、真实宿主验收和剩余边界分别见 [API-AUDIT](V1.1-PHASE1-API-AUDIT.md) 与 [TEST-REPORT](V1.1-PHASE1-TEST-REPORT.md)。
