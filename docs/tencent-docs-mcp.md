# 腾讯文档导入

NextRound 使用腾讯文档官方远程 MCP 搜索文档标题和读取正文。只允许调用 `manage.search_file` 和 `get_content`；导入只在本项目的资料库创建文字快照，不会更改腾讯文档。

1. 使用腾讯文档官方授权页面获取个人 Token。
2. 在本机 `backend/.env` 中新增 `TENCENT_DOCS_TOKEN=你的Token` 和 `TENCENT_DOCS_OWNER_EMAIL=你的NextRound登录邮箱`，不要将 Token 发送到聊天或提交到 Git。该文件已在 `.gitignore` 中忽略。只有该邮箱对应的已登录用户可使用此连接。
3. Docker 环境中执行 `docker compose up -d --no-deps app` 重新创建后端容器，使其读取新的环境变量；这不会删除数据库或资料。若直接运行后端，请重启后端进程。
4. 打开“我的简历 → 项目资料 → 导入腾讯文档”，按标题搜索、预览后手动导入。导入结果是文字快照，不会自动同步或保留原文档排版；单篇最多 30000 字。

Token 由后端持有，不发送给浏览器或模型。腾讯文档官方服务和用户的 Token 可能具备写入权限；本项目应用层的白名单不改变腾讯侧的 Token 权限。搜索与读取需要访问腾讯服务，不调用 DeepSeek。文档内容在你之后主动使用 AI 功能时可能被发送给所选模型。
