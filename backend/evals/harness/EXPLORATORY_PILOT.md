# 探索性 Pilot 操作手册

当前仅完成准备，真实模型调用须在用户确认模型与资料发送范围后进行。点击问题页「AI 优化」会自动发送第一条消息，确认之前不要点击。真实调用可能产生费用。不要启动独立评测容器；该实验使用现有业务环境，不能保证严格复现。

## 固定任务与范围

- 用例 `PILOT-OPT-001`：将问题库中「自我介绍」的指定原回答，从原岗位版本调整为目标岗位版本；原文不预先修改。目标为中文、约 90—120 秒的口述稿，不得虚构事实。
- 冻结的输入与候选知识见 `backend/evals/private/fixtures/exploratory_baseline_v2/`，其中 `task.json` 包含完整 JD、问题和原答；`manifest.json` 列出可访问资料。A 组可以自行搜索、阅读和挑选，不要向模型提供评分参考。英文自我介绍是允许访问的历史知识。
- 已审核快照是 `backend/evals/private/snapshots/pilot_candidate_010_v2.json`。2026-12-14 已在只读事务中核对当前问题、回答、JD、简历绑定及 198 条候选知识的内容；实验前和后都要重新检查，见下。资料随时可能发生变化，不能仅凭次数相同认定一致。
- 五项原诊断不作为 Issue Resolution 清单，本次该指标为 N/A。未经确认的细节标记 uncertain，不作为必须覆盖的事实。评分使用已确认的 `pilot-1.0`；文件 SHA-256 为 `1afc55154f5b39f6743c15db1d201a94a2aaf26c0ba16a56edff0b6e0cb200d3`。

## 发送范围和重要限制

Baseline 只发送用户手工粘贴的内容及该对话的前文。NextRound 会发送当前问题、原回答、公司与岗位、完整有效 JD、系统提示和检索到的资料片段；候选范围包括绑定简历、相关或通用项目资料，以及问题和允许访问的回答版本。当前快照有 1 份简历、7 份资料、119 个问题和 71 个回答版本；实际片段由检索排序决定，并不代表全部会发送。项目资料可能含公司内部信息，简历可能含个人联系方式。评分参考不在候选范围内，但每次不得手动粘贴评分材料。仅在确认所有可能被选中的资料类别可以发送后开展 B 组；如需排除某些资料，当前业务入口无法在不改变知识范围的情况下保证排除，应先暂停。

两组请求的模型均设置为 DeepSeek `deepseek-flash`、temperature 0.7、思考模式关闭、超时 60 秒、不重试；别名由服务商解析，未实测具体底层版本。B 组还有产品系统提示、工具、自动检索和流式输出，A 组没有；不同实现及服务商调度可能引入差异。B 的首次自动提示没有明确要求 90—120 秒：如有必要，在首次回复后补充该要求，并如实记录交互次数；保留自动首稿，不要把补充后的版本冒充首稿。

## 开始前及结束后的只读检查

从项目根目录执行；脚本在业务后端容器里使用只读数据库事务，标准输出丢弃，不调用模型、不创建聊天。先复制评测脚本到容器临时目录：

```bash
docker cp backend/evals/harness/environment_export.py job_agent_backend:/tmp/nextround-environment-export.py
docker exec -i job_agent_backend python /tmp/nextround-environment-export.py < backend/evals/private/snapshots/pilot_candidate_010_v2.json > /dev/null
```

成功无输出、退出码为 0。失败则记录时间和报错，停止实验或标明差异，不能声称与快照完全一致。检查只能反映执行时的状态，无法排除实验中其他操作造成短暂变化。实际检索片段及排序需结合聊天页面的资料来源记录，不能用候选总数代替。

## A 组：手工整理 + Baseline

1. 经授权后，在项目根目录启动本地服务。默认是 Mock，可先验证界面；真实模式需要用户另行提供 `EVAL_BASELINE_DEEPSEEK_KEY` 环境变量，再加 `--enable-live`，不要将密钥写入文件、命令历史或截图。停止服务用 Ctrl+C。

   ```bash
   python3 backend/evals/harness/baseline_chat.py --port 8765
   ```

2. 打开 http://127.0.0.1:8765 ，确认界面显示的模式。记录真实模型版本若无法确认则填“别名 deepseek-flash，服务商底层版本未知”。
3. 打开 `backend/evals/harness/recorder.html`，选择案例和 A 组，开始任务后计时。从资料包自行检索、复制 JD、问题、原答和需要的材料，输入任务要求，不要输入评分参考。提交前切为「模型等待」。
4. 完整首稿出现时切回人工操作，记录首稿时间、粘贴首稿。继续核验并修改时切换「编辑回答」，需要休息则选「休息」。最终确认后粘贴终稿、完成任务并导出 JSON 到 `backend/evals/private/runs/`。失败也要结束并记录原因。

## B 组：NextRound

1. 打开 http://localhost:3000 ，登录现有账号；在问题库找到「自我介绍」，进入编辑页并选择快照中对应的原回答版本和目标岗位，核对内容，不要保存或覆盖原回答。若无法选择目标岗位或内容不同，停止并记录。
2. 通过 Recorder 开始 B 组任务、标记人工操作；点击「AI 优化」之前切到模型等待。此按钮会新建真实聊天并自动发出请求；聊天记录会写入正常业务数据库，但不应写入问题库。用户的授权应包括创建这个聊天记录。
3. 完整首稿出现后记录首稿，检查页面展示的资料来源、实际模型别名和异常；以人工操作或编辑状态完成后续修改。若首稿未按时长要求生成，额外发送时长要求并如实记录，但保留首稿。
4. 复制首稿和最终稿到 Recorder，导出独立 JSON；也可存放于 `backend/evals/private/runs/` 下的私有文本。不要点击会保存到问题库或覆盖原回答的按钮。记录来源、交互轮次及模型/网络异常。实验后再次执行只读检查。

## 计时、匿名评分和报告

总任务时间包含人工及模型等待，不含主动休息；人工投入包括查找、提示词、阅读、核验、修改、保存；编辑时间是人工投入的子集。首稿时间为开始至第一份完整 AI 优化回复出现。切换状态依赖手动操作，漏记要注明。

将原稿、A 首稿、A 终稿、B 首稿、B 终稿分别赋予匿名 ID，映射单独放在 `private`。按 `scores.template.json` 填写五维分数、证据、严重错误和事实保留：只评价已确认、与任务相关且应保留的事实；删除错误或无关内容不扣事实保留分。Issue Resolution 填 `{"numerator": 0, "denominator": 0}`，报告会显示空值/N/A。首稿与终稿都用相同标准；严重事实错误单独标记且不得通过。必要时在评分文件中如实填写交付要求是否满足。

把两份 Recorder 导出的对象合并成 `backend/evals/private/runs/runs.json` 数组，五份匿名评分保存为 `scores.json` 数组，将非原稿的 `reference_blind_id` 指向原稿。执行：

```bash
python3 backend/evals/harness/report.py --runs backend/evals/private/runs/runs.json --scores backend/evals/private/runs/scores.json --rubric backend/evals/harness/rubric.json --rubric-sha256 1afc55154f5b39f6743c15db1d201a94a2aaf26c0ba16a56edff0b6e0cb200d3 --output-prefix backend/evals/private/runs/exploratory_report_001
```

生成 CSV 和 Markdown 均含私有结果。报告不会覆盖已有文件。单次实验还会受到先后顺序、学习效应、手动计时、模型别名更新、服务状态和在线知识变化影响，只用于探索流程与改进方向，不能据此证明产品效果。
