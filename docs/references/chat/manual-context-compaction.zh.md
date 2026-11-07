---
description: 手动摘要较早聊天消息，同时精确保留指定数量的近期原文消息
sources:
  - src/renderer/components/composer/variants/chat/useManualChatCompaction.tsx
  - src/main/ai/streamManager/context/manualChatCompaction.ts
  - src/main/data/services/manualChatCompaction.ts
  - src/main/data/services/MessageService.ts
  - src/shared/ipc/schemas/chatContext.ts
---

# 手动压缩上下文

[English](manual-context-compaction.md) | 中文

## 保留近期消息，摘要更早内容

在已保存的聊天中打开输入框的 **+** 工具菜单，选择**压缩上下文**。输入要保留的近期消息条数，然后选择**压缩**。也可以通过工具栏自定义将该操作固定到工具栏。

默认保留四条，按单条消息计算，而不是用户与助手的对话轮数。例如，六条消息的分支保留三条时，只有前三条进入摘要模型。输入零会摘要全部消息。仅处理当前分支最后一个清空上下文标记之后的内容。原始消息仍保留在聊天历史中；输入草稿不会提交，也不会生成正常的助手回答。

成功后，后续聊天请求使用持久化摘要及原样保留的近期消息。增大保留数量可以恢复先前被摘要覆盖的原文。保留数量覆盖整个分支时，不调用模型，直接从上下文视图中移除已有摘要。结果显示摘要零条及实际恢复的消息数量。边界已经应用，或分支中没有内容需要摘要时，报告没有新工作。

## 可用条件与失败处理

手动压缩不受自动阈值限制，关闭自动压缩时仍可使用。必须开启上下文管理，并先取消固定的最近消息条数限制：固定窗口模式只发送最近 N 条原文，不使用摘要。使用所选压缩模型；未指定时跟随当前聊天模型。必须有已知上下文窗口，才能为摘要请求分配预算。

请等待生成、工具审批或其他尚未完成的操作结束后再压缩。临时聊天与 Agent Session 不使用此命令；Agent Session 保留其运行时自身的压缩行为。对话框显示进度、完成、无需操作或错误。服务商失败或空摘要不会改变现有上下文。摘要期间对话发生变化时，不提交过期结果；重新打开对话框后可针对新分支重试。

## 命令与持久化归属

Renderer 调用 `ai.chat.compact`，传入 `topicId`、`anchorMessageId`、`modelId` 和 `keepMessages`。Main handler 委托 `AiStreamManager.compactChatContext`，使用现有话题调度锁，并将已准入操作纳入备份恢复的暂停与排空。关闭应用时取消模型请求，等待其结束，并禁止提交已取消的结果。

独立上下文模块复用现有消息转换与摘要器，并调用消息所有者的原子写入口 `MessageService.commitManualCompaction`。所有者将事务和路径读取能力传给内部 helper，由它比较完整源路径和活动话题身份，在指定边界写入 `compactionSummary`，移除冲突的后续标记，并清除旧请求用量锚点。所有者发布提交后的消息投影变更。它不删除消息记录，也不改变自动压缩设置。后续持久化上下文构建使用与自动压缩相同的边界表示。
