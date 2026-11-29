# 面经线索检索

NextRound 已停用小红书自动浏览入口和相关后端接口。面试项目的“检索面经”使用独立的 SearXNG 服务，根据公司和岗位搜索全网线索，展示搜索引擎返回的标题、摘要和来源链接。程序不会使用小红书账号登录、自动打开笔记或读取正文；搜索结果可能不完整，需要用户打开来源核实。

搜索过程不调用模型；“根据岗位生成问题”是单独功能，仍会调用模型并可能产生费用。旧版“待整理材料”入口已移除，先前保存的面经记录和问题不会因此删除。

## 搜索服务

使用项目已有的 `docker-compose.search.yml` 与 `docker-compose.dev.yml` 一同启动搜索服务。搜索服务不可用时，其他问题库功能仍可使用。

## 旧版小红书服务

旧版第三方只读 MCP 已从产品流程退出，相关接口返回停用提示。`.local-tools/` 中的旧源码、登录信息和历史资料不会因本次修改被删除。`docker-compose.xiaohongshu.yml` 现设置为默认不启动，且不配置自动重启。

如果曾经创建过旧容器，Docker 的现有容器可能仍保留旧的自动重启设置；在 Docker 启动后，可对现有容器执行 `docker update --restart=no nextround_xiaohongshu_readonly`，再执行 `docker stop nextround_xiaohongshu_readonly`。这两项操作只关闭容器和自动重启，不删除登录数据、项目或其他容器。
