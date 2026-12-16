# 最小评测工具与 Pilot 操作手册

探索性预实验采用现有业务环境，请以 [探索性 Pilot 操作手册](EXPLORATORY_PILOT.md) 为准；下文保留的是正式评测隔离方案的历史说明，部分状态已过时。

当前状态：离线工具和隔离容器已建立，合成快照恢复与逐条内容校验已验证；真实 Pilot 的知识范围审核、禁止外发及真实恢复尚未完成。不要开始真实 A/B。所有示例成绩均为合成数据。

## 实验前确认

1. 在 `private/cases/HUMAN_REVIEW.md` 审核事实、问题、覆盖点、修改边界和输出要求，在 `private/cases/LEAKAGE_REVIEW.md` 对每项风险记录保留、排除或无法确认。无法确认不应变成已核实事实。
2. `review_capture.py` 保存审核文档原文、哈希和捕获时间，仅识别单独一行的 `用户核验：确认` 等明确标记；当前不会将覆盖要求、知识范围自动判定为已通过。需人工结构化并复核，`ready_for_experiment` 保持 false。任何修改都应建立新版本，保留旧文件。
3. 确认同一输入、知识范围、模型版本和参数，记录先后顺序；评分配置实验前登记、锁定并保存 SHA-256。`rubric.json` 是待确认默认配置，并非已审核门槛。
4. 准备隔离环境和经过审核的固定快照；目前没有可安全恢复完整业务关系的工具。完整步骤见 `datasets/isolation_and_restore_design.md`。

## 操作流程

1. 在浏览器打开本地 `recorder.html`。为每次运行填写 case_id、组别和模型版本后点开始。手工切换「人工操作」「模型等待」「编辑回答」和「休息」。这些互斥区间只能反映操作人手动标注的时间；漏切换时在备注中写明，后续可在导出 JSON 中依据可核实记录修正，并保留原始文件。
2. A 组通过 `baseline_package.py` 将相同、已经审核的快照按来源类型生成普通文本目录及清单。自行查找并复制需要的资料到通用模型，记录界面、模型和参数。禁止把人工评分参考发送给模型；无需上传全部知识。
3. B 组将在隔离环境中使用真实问题库、选定岗位和原回答，点击 AI 优化，生成后手动保存回答。真实数据恢复尚未实现，当前不可执行此步。
4. 完整首稿出现时点击「记录首稿完成」并粘贴首稿；人工核验与编辑时切换相应状态。完成最终保存或确认后粘贴最终稿并点击完成。失败则填写原因、点击失败并结束。导出 JSON 后，在浏览器下载对话框中选择 `backend/evals/private/runs/`，或将下载文件移动到该目录。HTML 是本地文件，浏览器不能直接自动写入指定目录。
5. 手工制作独立的匿名评分文件，可从 `scores.template.json` 复制。为原稿、A 首稿、A 最终稿、B 首稿、B 最终稿分别设置匿名 ID，记录五维 1—5 分、证据、严重事实错误数、事实保留与问题解决的分子分母。评分人员只收到匿名文本及已确认的评分参考；匿名映射单独保存在 private。每个非原稿可通过 `reference_blind_id` 指向原稿，报告会按维度计算评分差值。无有效分母记 null。原回答也可评分并记录事实不确定，不能自动当成已验证事实。
6. 将各运行 JSON 合并为数组 `runs.json`，评分合并为 `scores.json`，在私有目录运行：

```bash
sha256sum backend/evals/harness/rubric.json
python3 backend/evals/harness/report.py --runs backend/evals/private/runs/runs.json --scores backend/evals/private/runs/scores.json --rubric backend/evals/harness/rubric.json --rubric-sha256 实验前登记的哈希 --output-prefix backend/evals/private/runs/report_001
```

报告包含 CSV 和 Markdown。该脚本拒绝不匹配的评分配置哈希和覆盖现有报告。`completion_seconds` 只用于成功任务；失败保留实际经过时间和原因，不能从分母中消失。输出文件包含评分和状态，仍属私有资料。

## 计时和边界

- Task Completion Time 包含从开始到最终保存/确认的模型等待和人工活动，扣除主动休息；报告另列未经扣除的总历时和休息秒数。
- Active Human Time 是「人工操作」与「编辑回答」时段总和。Manual Edit Time 仅累计首稿之后的「编辑回答」时段。Model wait 单独累计。
- Time to First Draft 从开始到点击首稿完成。失败且未产生首稿为 null。时间由用户切换而非自动侦测，无法反映未标记的真实操作。
- Fact Preservation 和 Issue Resolution Rate 的分母分别为已确认必保留事实及可解决问题数；分母为 0 记 null。Quality Improvement 是与原稿各维度评分的差值，同时独立记录严重事实错误。任何严重错误均默认不通过。

## 环境实施前的确认方案

计划新增 4 个容器，分别运行 PostgreSQL、Valkey、现有后端镜像与前端开发镜像。数据库、Redis、媒体、向量索引和测试账号使用独立资源；前后端仅绑定本机 3100 和 8100。镜像复用现有缓存，不下载新镜像；新增空间主要是数据库卷、容器写层和评测索引，确切大小需运行后测量。本地已有模型约 24 MiB、推理依赖约 134 MiB，可只读共享。启动前检查镜像、端口、目录、数据库访问控制、JWT 配置和网络隔离，并使用独立数据库用户。

环境快照导出器 `environment_export.py` 会先核对源数据库候选范围与固定评测快照，才导出对象、关系及附件；`environment_restore.py` 验证快照哈希、批准范围和隔离库标记，并在事务内逐条核对恢复后的知识、JD、简历绑定及附件哈希。已使用合成数据测试；真实知识范围尚待用户确定，禁止导入。恢复时为每次运行创建独立账号，保留旧账号，避免删除数据。不能使用未经筛选的正式库备份。

环境控制：`sh backend/evals/harness/evalctl.sh start`、`stop`、`status`、`down`，其中 down 移除评测容器和网络，保留数据卷。前端 http://localhost:3100，后端 http://localhost:8100。前后端使用额外访问网络以发布本机端口，该网络允许出站；未完成阻断前禁止恢复真实资料。Baseline 可使用 `python3 backend/evals/harness/baseline_chat.py --port 8765` 启动，仅在 http://127.0.0.1:8765 访问，默认 Mock 模式，不自动读取资料。真实模式仅在用户明确授权后使用。
