# CHANGE-003：聊天模型菜单同步

背景及证据见 ISSUE-004。`frontend/src/hooks/use-chat.ts` 维护同步模型状态，`chat-container.tsx` 传递当前模型及加载历史模型，`chat-controls.tsx` 使用该状态选择并提供 DeepSeek。

现有聊天页面测试和 TypeScript 类型检查通过；这不等于所有交互场景已人工验收。设置切换影响后续消息使用的模型，默认 GPT 配置并未改变。后续应补足组件级交互及多会话切换测试。
