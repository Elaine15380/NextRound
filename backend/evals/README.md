# NextRound 评测工程

> 状态更新（2026-12-15）：下方早期阶段描述作为历史记录保留，不代表当前进度。当前已建立 Pilot 记录工具、隔离环境原型和回答优化探索性实验；PILOT_002 发生过真实对话，但尚无完整计时、独立盲评分数或正式回归结论。评分以已确认的 `harness/rubric.json` pilot-1.0 为准；旧协议中的 0–2 分为历史草稿，不得混用。记录规范见 [迭代日志](docs/README.md)。

本目录是独立评测规范和合成模板。Phase 1 不含评测适配器、评分器、评分模型 Prompt 或真实评测结果。

Phase 3.5 已新增本地记录页、人工评分配置、离线报告和隔离容器，并测试合成数据恢复，操作见 `harness/README.md`。Pilot 逐项审核、真实数据恢复和一致性校验尚未完成，不能执行真实对照实验。

## 两层架构

- Level 1 比较人工整理资料配合通用模型（A）与 NextRound（B），衡量效率、质量、可靠性和复用。
- Level 2 分别评测问题生成、回答生成、RAG、问答提取、复盘、跨岗位复用与工作流可靠性。本阶段仅设计回答生成规范。

未来流程为人工准备材料和独立评分参考，适配器仅接收 input，记录首稿和最终稿，评分器独立读取 evaluation，最后按组和维度汇总。严禁将评分参考传给被测系统。当前合成用例把两者放在同一个 JSON 中仅为说明格式，文件本身不能直接发送给模型；未来实现必须在信任边界内显式提取 input，实际评分参考建议单独存放并限制访问。目前没有自动防泄漏适配器。

## 基于现有源码的接入分析

- `frontend/src/lib/answer-optimization-chat.ts::buildAnswerOptimizationPrompt` 结合问题及现有回答构建优化请求，聊天页面发起新对话。原有设计面向已有回答，本实验没有现成答案时需先验证空回答入口是否可用；如不可用可记录阻塞，或事先约定使用正常聊天入口，不能宣称已有专用空白生成接口。
- `app/api/routes/v1/agent.py` 提供聊天入口；`app/services/agent_session.py::AgentSession.process_message` 保存用户消息、加载历史、调用 `build_chat_input` 并通过 `_stream_agent_response` 生成回复；回复及资料来源快照被保存。后续端到端适配器优先使用正常认证和聊天入口，使用独立测试账号、资料及对话。
- `app/services/interview_chat_context.py::build_chat_input` 校验对话归属，绑定项目及简历版本，组合岗位信息和检索结果。`app/services/agent.py::load_conversation_history` 加载当前对话历史；参考资料不等于用户确认的个人事实。
- `app/services/interview_retrieval.py::collect_evidence` 按用户、项目和简历收集候选；`retrieve_evidence` 按配置使用关键词或向量检索。`app/services/vector_retrieval.py::rank_vectors` 使用向量及 HNSW，异常时回退到精确向量搜索，并限制返回量和同源片段数。将来组件适配器可记录候选、片段及来源，不得混入评分参考。
- `app/agents/langgraph_assistant.py::LangGraphAssistant` 负责聊天模型和工具循环，当前工具列表仅包括时间工具。回答优化是自由文本。`app/agents/interview_preparation.py::suggest_questions` 和 `app/agents/interview_session.py::extract_transcript` 使用结构化输出，两者不能代表回答优化的输出形式。
- `app/db/models/interview.py` 保存项目、简历、问题、回答版本、资料及面试记录；`app/db/models/conversation.py` 保存对话范围和消息来源快照。用户所有权由服务校验，项目绑定及普通聊天有不同范围，后续须单独测试跨用户和跨岗位隔离。
- 可复用 `backend/tests/test_review_chat_jd_context.py`、`test_rag_context.py`、`test_vector_retrieval.py`、`test_interview_sessions_api.py` 中的模拟与隔离测试方式，以及前端回答优化测试。这些测试不能替代真实生成质量评测。

## Phase 1.5 空回答可行性结论

问题库的 AI 优化按钮在回答为空或只有空白时禁用，见 `frontend/src/app/[locale]/(dashboard)/interview/page.tsx` 中按钮的 `!draft.trim()`；聊天页还会拒绝空的 `answer` 并提示返回，见 `frontend/src/app/[locale]/(dashboard)/chat/page.tsx`。优化提示词本身要求优化原有回答、保留事实，信息不足时提问。按钮允许时，`openAnswerOptimization` 先写入 sessionStorage 并跳转聊天，`ChatContainer` 通过 `use-chat.ts` 发送问题和可选项目 ID；`AgentSession.process_message` 调用 `build_chat_input` 获取 JD、绑定简历与相关资料，然后交给 `LangGraphAssistant` 的自由文本模型循环。

后端聊天只要求消息或附件非空，没有单独的原回答必填字段。模拟直接调用 `build_chat_input` 表明空原回答文本可与项目、问题、JD、模拟的简历和资料一起进入组装结果；此模拟绕过前端并不证明真实产品入口支持。相关资料由检索排序选出，不保证全部进入上下文。无项目绑定的普通聊天也能让用户手动提问，后端会检索更广的用户资料，用户亦可手动提供岗位和材料；普通聊天没有自动限定所选项目及简历版本的同等入口保证。

普通聊天可作为生成请求的人工入口，生成质量与事实依据尚未经真实模型验证；因此现有专门的 AI 优化流程尚不支持空回答生成，不能将其视为已验证的完整 Answer Generation 产品流程。结果可从聊天复制，返回问题库粘贴并选择或新建回答版本后手动保存；前端保存要求非空且数据库创建/更新 schema 限制内容长度，聊天消息保存与问题库版本保存是两次操作。

第一版优先评测 Answer Optimization，输入必须有用户确认的原回答。Answer Generation 计划保留为待验证能力，用独立 case 类型和协议，不与优化混合统计。若要通过问题库原入口支持生成，最小产品修改包括：允许空回答时明确选择生成并设置对应提示词；调整聊天页的空回答校验；保留问题和可选岗位、简历上下文并提供确认后保存的既有流程；验证上下文隔离、无事实编造和保存。实际是否需要调整保存交互取决于产品设计。本阶段不修改业务逻辑。

2026-12-14 离线验证：前端 3 个现有 Vitest 文件共 32 项通过，包括空回答下优化按钮禁用及非空请求传参；一次独立的后端 Mock 用合成数据验证空回答文本及项目 ID、检索问题、JD、模拟简历和素材的上下文组装。Mock 替换了检索结果，不验证真实召回、页面可达性或模型生成质量。未调用模型。

## 数据与执行

真实材料分别放在 `private/fixtures/`、`private/cases/` 和 `private/runs/`。先按协议准备固定快照、题目和评分依据，运行前确认顺序及计时规则，再人工完成两组实验和盲评。当前阶段没有自动运行评测的命令。

## Phase 2 快照与 Pilot

`adapters/snapshot_export.py` 在 PostgreSQL 的 REPEATABLE READ READ ONLY 事务中读取，使用已有 ownership service 和 `collect_evidence` 确定聊天的完整候选范围，结束时回滚。图片 JD 没有缓存识别文本时会拒绝导出，避免 `get_effective_jd` 触发 OCR 缓存写入。支持指定用户、岗位、问题与回答 UUID；通用回答允许搭配指定岗位，关联须人工确认。哈希覆盖 scope、task_input、候选全文及个人事实，ID 和导出时间不参与内容哈希。快照记录固定文本，不随数据库变化；不含原始二进制、向量及评分参考。

运行环境需要现有后端依赖、数据库配置和数据库访问。示例输出须在私有目录并使用不覆盖已有文件的方式；容器只挂载 app 时可通过标准输入执行：

```bash
umask 077
set -o noclobber
docker exec -i job_agent_backend python - candidates --user-id USER_UUID < backend/evals/adapters/snapshot_export.py > backend/evals/private/cases/candidates.json
docker exec -i job_agent_backend python - snapshot --user-id USER_UUID --project-id PROJECT_UUID --question-id QUESTION_UUID --answer-id ANSWER_UUID < backend/evals/adapters/snapshot_export.py > backend/evals/private/snapshots/snapshot.json
```

以上命令输出含完整个人信息，使用前确认文件名未存在；失败时可能留空文件，检查错误后再处理。不要将输出发到公共服务或仓库。已有清单在 `private/cases/candidate_shortlist.json`，推荐 `CAND-010`，其对应快照在 `private/snapshots/pilot_candidate_010.json`。`private/cases/HUMAN_REVIEW.md` 和单独的参考 JSON 必须由用户逐项审核。候选只是资料可用性的筛查，不证明回答事实真实或与岗位匹配。

A 组材料包为 `private/fixtures/pilot_001_baseline.md`，包含任务和业务可检索的完整候选文本，不含评分参考。B 组应在独立 PostgreSQL、独立媒体及向量缓存、独立测试账号和应用实例中恢复相同快照，然后走真实问题库 AI 优化流程。目前尚无恢复工具或安全隔离环境，因此不可将快照直接写入现有数据库。快照中包含同题回答及可能的其他版本，正式实验前须人工检查泄漏并制定两组一致的范围处理；若不能安全复现，应暂停比较。当前只导出提取文字，未包含原始附件，不能保证重现文档导入和 OCR 行为。

Phase 2.5 使用修改后的 `private/snapshots/pilot_candidate_010_v2.json`，对应 `private/cases/pilot_001_v2.json` 及 `private/fixtures/pilot_001_baseline_v2.md`。旧文件保留但已过时。人工审核集中在 `private/cases/HUMAN_REVIEW.md`，泄漏初筛在 `private/cases/LEAKAGE_REVIEW.md`；两组资料尚未完成泄漏审核，不能开始实验。隔离和恢复设计见 `datasets/isolation_and_restore_design.md`。现有快照缺少完整业务关系，恢复工具、隔离环境及等范围验证仍待实现。

本目录默认拒绝跟踪运行产物，只开放规定位置的评测代码、文档和合成 JSON 模板；私有目录整体忽略。忽略规则不影响已经被 Git 跟踪的文件，也不是访问控制。不要用 `git add -f` 提交真实资料、未脱敏输出、日志或密钥。提交前审阅暂存区。

离线校验命令：

```bash
python3 -m unittest discover -s backend/evals/tests
git check-ignore -v backend/evals/private/cases/example.json backend/evals/private/fixtures/example.docx backend/evals/private/runs/example.json
git ls-files backend/evals/private
```

## 后续顺序

先人工确认题目、输入材料及评分规则并进行 pilot；再实现隔离评分参考的适配器和运行记录校验；随后实现人工与程序评分，逐步覆盖 RAG、问答提取、问题生成、复盘、跨岗位复用和工作流可靠性。模型评分及 CI 接入需先与人工判断校准。真实模型调用前确认费用和资料发送范围。
