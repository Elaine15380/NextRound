# 本地小红书只读面经检索

该功能使用独立的第三方只读 MCP 服务。它只在本地后端容器的回环网络监听，不能直接从外网访问；NextRound 的已登录用户可以在面试项目「准备问题」中扫码连接。Cookies 保存在项目目录 `.local-tools/xiaohongshu-data`，该目录已经被 Git 忽略；不要打印、复制或提交登录凭据。

## 准备与启动

在仓库根目录执行：

```bash
mkdir -p .local-tools/xiaohongshu-data
git clone https://github.com/sinmentis/xiaohongshu-mcp-readonly.git .local-tools/xiaohongshu-mcp-readonly
git -C .local-tools/xiaohongshu-mcp-readonly checkout "$(cat search/xiaohongshu-source.txt)"
cp search/xiaohongshu-login-refresh.go .local-tools/xiaohongshu-mcp-readonly/nextround_login_refresh.go
docker compose -f docker-compose.dev.yml -f docker-compose.xiaohongshu.yml build interview-xiaohongshu
docker compose -f docker-compose.dev.yml -f docker-compose.xiaohongshu.yml up -d --no-deps interview-xiaohongshu
```

上述构建需要下载 Go 工具链、依赖以及 Chromium；Docker 数据应位于空间充足的 D 盘。浏览器和 Go 仅用于该服务，不改变已有前后端热更新方式。已存在源码目录时不要覆盖或删除；先检查它的版本。使用原有网上搜索服务时，需要同时加上 `-f docker-compose.search.yml`。

后端容器重建后，与它共享网络的 MCP 容器需要重新启动：

```bash
docker compose -f docker-compose.dev.yml -f docker-compose.xiaohongshu.yml up -d --no-deps --force-recreate interview-xiaohongshu
```

## 使用与限制

在「准备问题」里连接小红书，使用 App 扫码；扫码后点击检查登录。每次可选最多读取 5、10 或 20 条笔记。检索按顺序读取可访问的笔记文字，不处理图片中的文字或视频音频；最终问题来自真实笔记文字，确认后才会加入问题库。

原有「检索网上面经」使用 SearXNG，仍最多处理 10 条去重结果。小红书每页最多返回 20 条，并不保证每条笔记可访问；其本地二维码、临时访问令牌不写入搜索记录或模型输入。来源链接为不带临时令牌的公开链接，个别链接可能需要登录或不能直接打开。笔记内容及公司、岗位会发送给配置的模型以生成候选问题，可能产生费用。联网、登录及平台验证无法由离线模拟测试证明。

登录二维码过期时，使用页面的“刷新二维码”。该操作只关闭当前临时扫码会话并重新获取二维码，不删除已保存的登录信息；本地服务在原有登录接口上扩展了这一参数。

笔记详情页持续变化时，服务最多等待页面稳定 8 秒后继续执行原有的访问检查和正文提取；这不能保证平台上的每条笔记都可读取。
