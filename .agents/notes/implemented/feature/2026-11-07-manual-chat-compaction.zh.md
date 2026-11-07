# Agent Note: 手动压缩聊天上下文

Status: implemented

[English](2026-11-07-manual-chat-compaction.md) | 中文

## Problem

普通聊天只能在轮次准备或工具循环期间压缩。用户无法在指定近期原文消息数量的同时，主动生成持久化摘要。

## Decision

在聊天输入框工具菜单中提供**压缩上下文**，并允许固定到工具栏。对话框接受非负整数，默认保留最近四条消息。按当前分支最后一次清空上下文之后的消息计算，用户消息与助手消息分别计数。零表示全部压缩。命令不会提交草稿或生成助手回答。

手动压缩忽略自动压缩开关与阈值，但遵循上下文管理总开关，并拒绝固定最近 N 条消息的窗口模式。使用配置的压缩模型，未指定时使用当前选中的聊天模型。复用消息转换、摘要提示词、压缩模型预算及持久化边界标记。原始消息和附件仍保留存储。

只有保留范围之外的前缀进入摘要模型。已有摘要仅在其边界位于该前缀内时复用。提交时原子清除更深的摘要标记，使指定后缀恢复为原文。同时清除新边界及其后描述旧请求的用量锚点。边界未变或尚未压缩的前缀为空时报告无需操作。保留数量覆盖全部历史时，不调用模型，直接清除已有标记以恢复全部原文。模型返回空摘要或服务商失败时报告失败。

管理器在现有话题调度锁下准入操作，拒绝尚未完成的话题工作，并跟踪已准入的压缩以参与备份恢复的暂停和排空。关闭应用时停止准入、取消模型请求并等待已准入工作结束；取消信号同时约束持久化提交。提交之前，同步事务将话题活动节点、助手归属和完整源路径与请求前快照比较。并发编辑、导航、删除和归档不能发布过期摘要。Agent Session 与临时聊天运行时保持原有行为。

功能逻辑放在新增的 Main 编排与持久化文件、Renderer hook/对话框及专用 IPC schema/handler 文件中。现有文件仅增加注册、生命周期协调、输入框接入及由 MessageService 所有的原子写薄入口。独立事务 helper 接收所有者提供的事务和路径读取能力；AI 代码不直接调用该 helper。自动压缩行为不变。

用户明确豁免本次本地实现的 Spec PR、GitHub Approval 和 stacked PR 前置流程，并要求每轮修复后由全新 GPT-6 Astra 代理审查，最后远程打包并下载安装包。任何审查代理都不复用。

## Alternatives considered

- 斜杠命令：普通聊天的命令交互尚不适合作为主要入口。
- 强制触发现有自动压缩：其按 token 预算保留后缀，而非指定消息条数，并且会创建正常轮次占位消息。
- 修改长期最近 N 条设置：该设置将更早内容排除在请求之外，而不是将其摘要。
- 重建整个上下文管线：没有必要；复用现有压缩原语，不改变自动调度。

## Consequences

摘要可能遗漏细节；原始历史与既有附件读取权限仍然保留。大型前缀可能被现有压缩器的输入预算进一步裁减。跨窗口编辑可能使已付费的摘要请求失效；此时拒绝提交，不覆盖较新的状态。本地环境未授权 Computer Use，因此应用视觉/手动验收与组件及打包证据分开记录。

## Verification

- AC1 — Renderer 的 `useManualChatCompaction.test.tsx`、`ChatComposer.test.tsx` 和 `ChatComposerSlot.test.tsx` 全部通过（189 项测试）：涵盖独立命令、数量输入、进度、结果、导航和既有输入框消费者。
- AC2 — `src/main/ai/streamManager/context/__tests__/manualChatCompaction.test.ts` 使用生产迁移后的 SQLite 验证通过：精确的奇数/零条保留数量不会将保留后缀送入摘要模型，并保持消息记录完整。
- AC3 — 同一数据库测试覆盖重复边界、跨越保留范围的旧标记和恢复全部原文；`PersistentChatContextProvider.compaction.test.ts` 的 31 项既有消费者测试通过。
- AC4 — 数据库和 Renderer 用例覆盖无需操作、空摘要、服务商失败、错误反馈，以及失败时保留先前上下文。
- AC5 — `AiStreamManager.manualCompaction.test.ts` 的 5 项准入/排空/关闭测试通过；数据库用例拒绝编辑或导航后的过期路径，以及不兼容的上下文设置。既有 pause、dispatch 和 manager 测试也通过。
- AC6 — MyServer-Windows 上 235 项 Main、189 项 Renderer 和 7 项 Shared 定向测试通过（共 431 项），完整 Node/Web 类型检查通过。本地定向 ESLint/Oxlint/格式检查、本地化和完整文档检查通过。
- AC7 — 每轮审查都使用新创建的 GPT-6 Astra 代理。已修复采纳的关闭生命周期、测试类型、文档配对和持久化归属问题；独立审查记录随安装包保存在 `REVIEW.md` 中。
- AC8 — 带签名和 signoff 的运行时代码在 MyServer-Windows 打包为完整 global Windows x64 安装包（Authenticode 未签名）。工作区和打包后的 Electron 程序通过真实 SQLite SQL/ABI 检查，打包运行时资源通过完整性/版本检查。已下载安装包的精确源版本、字节数、SHA-256 和打包命令记录在 `dist/manual-compact-20261107-final/artifact-manifest.json` 中，传输结果与该清单核对一致。
