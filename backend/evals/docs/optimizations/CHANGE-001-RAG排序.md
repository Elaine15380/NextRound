# CHANGE-001：首轮检索排序

背景与证据见 ISSUE-001。方案是将问题与原答前 700 字结合，过滤当前问题，并对资料标题匹配和短片段作轻量加权；关键词回退同步调整。

代码：`interview_chat_context.optimization_query`；`interview_retrieval.retrieve_evidence`；`vector_retrieval.rank_vectors`（标题每项 0.04、最多 6 项，短于 20 字减 0.18）；`evidence_ranking.rank_evidence`（标题每项 0.8、最多 6 项，短于 20 字减 3）。其他既有相似度和同源限制保留。

状态：代码已修改；检索及上下文离线测试通过；真实修复后会话出现目标引用，但尚未完成正式回归或独立贡献验证。以上措施同时生效，无法将改善归因于单项。限制：固定字符截断和关键词易引入噪声，真实数据隔离与跨项目效果须继续检验。
