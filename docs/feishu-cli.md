# 飞书文档导入（个人使用）

本地开发环境使用官方 `lark-cli` 搜索和读取飞书文档。NextRound 只调用 `drive +search` 和 `docs +fetch`；只支持返回有效飞书云文档或知识库链接的结果。用户确认预览后，系统在项目资料中保存文字快照，原文件不会被修改，也不会自动同步。图片和附件等非文字内容可能不包含在快照中。

1. 将官方 Linux CLI 可执行文件放在已被 Git 忽略的 `.local-tools/lark-cli/lark-cli`。本次开发使用官方 1.0.100 版，下载后按官方发布的 SHA-256 校验。
2. 在本机 `backend/.env` 设置 `FEISHU_CLI_OWNER_EMAIL=你的NextRound登录邮箱`，其他用户不能使用这一连接。
3. 使用 `docker compose -f docker-compose.yml -f docker-compose.feishu.yml up -d --no-deps app` 运行后端。覆盖文件将二进制只读挂载到容器；CLI 配置及凭据由官方 CLI 保存至持久化的 `/app/media/feishu-cli`。此目录含敏感凭据，不应公开或提交 Git。
4. 在后端容器运行 `/opt/nextround/lark-cli config init --new --brand feishu`，由用户在飞书页面完成应用配置；再使用 `auth login --scope` 申请文档搜索、读取所需权限，并在飞书页面确认。
5. 在“我的简历 → 项目资料 → 导入飞书文档”搜索、预览并确认导入。文档最多 30000 字；后续原文变更不会自动同步。

飞书 CLI 本身包含其他操作能力；NextRound 应用层使用固定命令和用户身份，不暴露通用命令执行接口。飞书应用的实际权限以授权页面为准。读取不调用 DeepSeek；后续主动使用 AI 分析导入内容时可能产生模型费用。
