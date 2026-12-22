# 实验 A　Codex CLI 通过 UEP 工作台改进一份项目 Skill

[返回实验总览](README.md) · [阶段 1–2 实测报告（A0 与 Harbor 证据）](stage1-a0-harbor-report.md) · **A0 与 Harbor 证据已验收通过，A1 待启动**　实现核对基于 UEP `e1fe298` 及 `b9256c8`。本稿只供评审，不能挂载到答题或优化环境。

## 1. 一次 SQL 反馈能带来什么改变

用户在一次 Codex 会话里补充 SQL 报表的查表与验算规则，在项目工作台选中这条消息，改进项目内的 `office-sql-analysis-v0`。启动评测、应用候选和恢复原版分别确认。四道跨库 SQL 题用来回答以下三个问题。

| 验收问题 | 通过依据 | 其他可能结果 |
| --- | --- | --- |
| 工作台的决定正确吗 | 计划、分数、证据、门禁、操作权限与实际文件状态一致 | 合理保留原版也可以通过。运行故障或必要证据缺失时，保留保护行为的记录，真机流程待验证 |
| 这次候选有帮助吗 | 本轮同配置对照显示 D1、H1 有改善，D2、H2 保持原有能力，且能确认实际调用 | 原版已满分时只能验证能否保持。没有留出对照或缺少调用证据时，不能声称候选在留出题上有效 |
| 真实写回和恢复完成了吗 | 证明有效、分别确认应用与恢复，文件摘要、写入回执和新会话加载结果均可核对 | 不符合应用条件或未获授权时标记为未触发，不能用模拟结果代替 |

## 2. 本机验收和 VPS 真机验证

**A0　本机受控验收。** 使用临时项目、独立用户目录和 Codex 配置，不调用模型。[现有脚本](../../scripts/check-project.mjs)对 `report` 这份测试 Skill 做 CLI 和 HTTP 断言。[模拟执行器](../../scripts/fixtures/project-drivers.mjs#L23-L35)给基线 50 分、普通候选 100 分，仅在固定版本复验的留出阶段给候选 25 分。它能检验后续反证，不能据此认定普通演化的单题回退门禁已覆盖。第 5 节逐项列出还需要的受控输入，浏览器按钮及确认行为均须另验。

**Harbor 的前置验收。** 当前[逐次返回值](../../packages/rsi-server/src/experiments/drivers/harbor.ts#L993-L1011)缺少完整的 `target_run`。A0 通过后，先补齐并验证以下能力，记录实际修复版本再启动 A1。

- 对诊断和留出两组的原版、候选四种组合，逐次核对唯一的 `run_id`、绑定 ID、版本代数和实际内容摘要。触发题还要能从可信执行记录追溯 `configured`、`bound`、`triggered`、`acted`，最后一项要有调用 ID 与记录位置，并核对证据摘要。本轮四题都按触发题检查。
- 正例应能定位到当前会话实际读取的 Skill。挂载文件、要求先读的提示、普通工具调用或模型自述均不足以证明用过指定版本。负例在隔离测试中分别移除一次调用记录、错配摘要或复用运行编号，确认都不能签发证明或写回。
- 在当前版本，若完成留出评分却缺少必要调用证据，应观察到 `inconclusive` 和 `target_execution_unconfirmed`。能拦截缺证据的写入，只说明保护生效。

**A1　真实 Codex。** 在 VPS 独立目录运行 Codex CLI、项目 L2/L3、Harbor 和 Docker。本机通过私有端口转发查看同一工作台，不对外开放服务或分享登录链接。从 [rsi-office-bench-v1 固定快照](https://github.com/xxyyrr598/rsi-coding-benchmark/tree/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1)导入两道诊断题与两道留出题。另隔离 `spider2-local065`，只在应用与回滚后复核。五道题全部从 B 的主实验和独立复核中排除。

使用 DeepSeek Flash，答题推理强度 medium，默认演化算法、严格评分、一轮。冻结实际模型、CLI 和 Harbor 版本、镜像、题集、原版及评分器摘要。每次答题使用新工作区和新会话，只换 Skill。两版的题面、工具、提示模板与资源限制一致，不挂载个人会话、历史答案或其他项目。

## 3. A1 的会话指令与操作顺序

原版用办公题库的 [office-sql-analysis-v0](https://github.com/xxyyrr598/rsi-coding-benchmark/blob/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1/skills/office-sql-analysis-v0/SKILL.md)，保持原文。只放在测试项目的 `.agents/skills/office-sql-analysis-v0/SKILL.md`。它包含查看表、写查询、执行并汇报的通用步骤，不要人为加入错误规则。

**第一次业务会话。** 使用独立示例库，不接触 A 的五道题。让 Codex 先交付一次查询结果，再发送第二条消息提供通用分析规范。

> 请用 $office-sql-analysis-v0 查询当前目录的示例库，统计各部门有效订单净额，导出 summary.csv。

> 补充一条我们项目写 SQL 报表的规矩。动笔前先核对题目要求的输出列数、分组粒度和排序规则，不要把中间排查列带进最终结果。遇到年份、月份或时间区间换算，先对齐起止边界和舍入阶段，跑完再用一条独立查询核对行数、分区基数、唯一性和空值。以后做 SQL 分析都按这个流程来。

这是预设的通用反馈。另放一条不相关的合成消息检查选段隔离。[重叠检查](../../packages/rsi-server/src/project/checks.ts#L70-L78)只识别空白归一化后的完全重复文本。评审时还需检查近似改写、真实表结构、题号或参考答案是否泄漏，记录发现和处理结果。

**第二次会话。** 从同一测试项目启动新的 Codex 会话。预先把 4 道 Benchmark 题导入这个实验项目，参考答案与判分脚本仅留在 Harbor 隔离判分侧，不放进答题工作区。

> $uep 请打开当前项目的工作台。我想根据上一次查表时补充的 SQL 核对规矩，改进项目里的 office-sql-analysis-v0。先让我选择会话和核对计划，等我确认后再验证。任何文件改动都要另外确认。

**网页操作。** 按完整路径选择目标，只勾选第二条业务反馈消息。选择导入的 4 题题集，预览原文、模型与执行上限。未确认前应无评测和项目写入。只向诊断及候选生成过程提供选段，答题方不收到对话原文、旧答案、评分脚本、其他题或另一版 Skill。检查无关消息没有进入选段和模型输入。

确认一次后记录实验和运行编号。暂停一次，等待已提交的题目收尾，关闭页面再打开，从 CLI 核对进度并恢复同一运行。对比事件和已完成计数，确认没有重复计分。结束后审阅逐次成绩、退步项目、Skill 差异和门禁原因。运行确认不包含写入许可。

## 4. 四道 Benchmark 题如何划分与判分

本轮基线是未经修改的题库 **v0**。表中旧分数来自[实验五 SQL 组](b-office-history.md)的 **v2、low**，只解释选题动机。Skill 名称中的 `-v0` 沿用至后续版本，不能据此判定文件内容。以本轮原版摘要和重新测得的成绩为准。

| 分组 | 题号 | 业务数据库 | 旧 v2 三次得分 | 检查点 |
| --- | --- | --- | --- | --- |
| D1 诊断 | `spider2-local007` | `baseball` | 0 / 0 / 0 | 年月日分量与舍入顺序，观察错误能否修复 |
| D2 诊断 | `spider2-local022` | `cricket` | 100 / 100 / 100 | 逐球聚合后关联赛果，检查原有能力 |
| H1 留出 | `spider2-local018` | `california_traffic_collision` | 100 / 100 / 0 | 区分分类粒度，只输出题目要求的标量差值 |
| H2 留出 | `spider2-local030` | `olist` | 100 / 100 / 100 | 按城市聚合再求最低五城的平均值，检查退步 |

四道题来自不同业务库，历史成绩已公开。“留出”指本轮没有交给优化过程，不代表模型从未见过这类题。按[题库隔离约定](../../benchmarks/README.md#public-vs-private-isolation)只向答题容器提供当题指令、输入和指定 Skill。候选冻结前不向优化方提供留出信息。

**判分。** 五题均使用题库随附的 [`tests/test.sh`](https://github.com/xxyyrr598/rsi-coding-benchmark/blob/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1/tasks/sql/spider2-local007/tests/test.sh) 与 [`tests/evaluate.py`](https://github.com/xxyyrr598/rsi-coding-benchmark/blob/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1/tasks/sql/spider2-local007/tests/evaluate.py)。评分侧核对原库摘要，以只读方式执行提交的 `/workspace/solution.sql` 并比较结果集。有效奖励 0、1 分别记 0、100 分。未提交、无效 SQL 或篡改输入库按脚本给出的有效零分处理。

执行器或评分器异常、奖励明确无效、无可用奖励、轨迹缺失均单列无效并停止，不补零或自动重试。若缺少奖励文件但结果 JSON 仍有数值，[当前读取逻辑](../../packages/rsi-server/src/experiments/drivers/harbor.ts#L377-L393)可能接受该值。本轮另核查文件与日志，材料不全时暂停结论，不能用 JSON 数值掩盖异常。

**预算。** 网页默认每题每版 2 次。原版诊断 4 次、候选回测 4 次、留出两版共 8 次，上限 16 次。提前停止时保留实际次数，其余标记跳过。源会话、发起对话、诊断与提案模型请求另计。`spider2-local065` 在应用和回滚后各复核一次，最多另加 2 次，不计入提分或门禁。

## 5. 受控验收矩阵

下表是计划验收的 9 类场景。最后一列说明静态检查发现的脚本能力，所有场景仍待执行。除特殊说明外，诊断两题的均分由 `[0,100]` 变为 `[100,100]`，首题属于问题簇，权限和调用证据完整。数组中每一项是一道题两次执行的均分。

| 场景 | 受控输入 | 预期决定与文件状态 | 现有脚本与待补项 |
| --- | --- | --- | --- |
| 1 无需改进 | 诊断原版四次全满分，无问题簇 | `no_change`，跳过提案与留出，文件不变 | 待补全满分与空问题簇 |
| 2 诊断未改善 | 分别让首题仍为 0，或让第二题下降 | 诊断回测后停止，不进入留出，无写入 | 待补两种诊断失败 |
| 3 留出持平 | `[0,100] → [0,100]` | `rejected`，理由含 `score_not_improved`，保留原版 | 待补持平输入 |
| 4 总分涨、单题退 | 留出 `[0,100] → [100,50]`，第二题候选两次分别得 100 和 0 | 均分 50 升至 75，仍因第二题回退拒绝，不能应用 | 待补普通演化分支，固定版本复验不能代替 |
| 5 缺少调用证据 | 留出提分，移除一个触发试次的 `acted` | `inconclusive`，不发证明，不允许应用 | 脚本可模拟全部缺失，须再验仅缺一次 |
| 6 正向通过 | 留出提分、无单题下降，证据齐全 | `approved`，证明有效且无其他阻断才可确认，确认前文件不变 | 已有批准及错误确认值的断言 |
| 7 写回和回滚 | 从可应用状态分别确认应用与恢复 | 只有目标文件从原版变成候选再恢复，相邻资源与同名上级 Skill 不变 | 已有临时项目的写入和恢复断言 |
| 8 人工修改冲突 | 两个独立副本，分别在审批后应用前、应用后回滚前改动文件 | 拒绝覆盖，保留人工编辑，原确认值不能强制操作 | 两个时点均待补，旧版本草案校验不能替代 |
| 9 后续反证 | 已通过未应用，同一项目、作用域、原版和候选另做固定版本复验，出现退步 | 复验不发证明，先前可应用的结果也被阻止 | 已有复验退步和旧结果被阻止的断言 |

场景 1–4 和 8 是五类缺口，场景 5 还要缩小到单次缺证。第 9 项要共享同一份历史，其余场景隔离状态。断线恢复与暂停继续另作操作检查，不计入 9 类。每项都核对网页提示、按钮、CLI 审阅结果和文件摘要。不得向真实运行补造记录。

## 6. A1 如何给出结论

### 流程是否正确

先记录 `status`、`result`、`stage`、`gate`、`reasons`、`proof_issued`、`proof_valid`、`can_apply` 和磁盘摘要。对照[诊断规则](../../packages/rsi-server/src/experiments/engine.ts#L513-L545)逐项解释停止位置。

- 诊断原版全满分且无问题簇时，正确停止并记为 `no_change`。已有候选时，进入留出需要诊断均分上升、逐题无退步，且被定位的未满分题均有改善。诊断未达标时核实失败原因，留出记为未执行。
- 留出严格门禁要求均分上升、逐题无退步及证据完整。正常拒绝且项目文件未变，可以判为流程正确。不能把所有 `failed` 都视为门禁拒绝，也不能把 `completed` 直接视为获准应用。
- 核实每个已执行试次的证据。若发生证据缺失、无效计分、版本漂移、题目泄漏、未选消息外传或越权写入，停止后续动作，记录受影响的阶段，不能将该轮作为 B 的放行依据。

### 是否实际提分

列出四题在本轮 v0 和候选下的逐次分数及满分次数。预先指定的效果目标是 D1 和 H1 各自的满分次数严格增加，D2 无回退，H2 候选两次全对。每个目标单列。原版已满分且候选也全对时写“保持满分”，缺失对照写“无法判断”。检查候选有无题号、特定库表字段、常量答案或针对单题的规则。必要证据不全时只记录观察到的分差。

### 是否完成真实写回与回滚

1. 只有达到本例的效果目标、内容审查通过、最新 `review` 显示证明有效且 `can_apply=true`，并另获确认，才应用到实验副本。保存回执并核对目标文件与候选摘要。
2. 新开无历史的 Codex 会话，用预留的 `spider2-local065`（`pizza_runner`）核实已加载写回版本，按同一判分器检查交付。题目此前用于历史实验，本轮不参与生成或选版。
3. 另获回滚确认后，重新审阅并核对 `can_rollback`，恢复原版。用干净工作区的新会话复核加载版本及原版摘要，禁止读取上次输出。回滚以恢复内容及加载记录为准，不要求模型答错。

**报告分别填写流程、效果、写回和回滚。** 一轮结束即停。仅有正确保留时，后两项记为未触发。A0 与 Harbor 证据验收通过、A1 流程可核实且所有已执行试次证据有效后，才讨论是否启动 B。无需为了展示写回而换题、重跑或手工复制候选。证据、用量与异常按[总览](README.md#结果记录格式)归档。

### 核对依据

- [工作台操作和写回限制](../../docs/rsi/project-workbench.zh.md) · [网页提交的计划字段](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/workbench/app.js#L204-L209) · [项目试次上限与审批](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/project/operations.ts#L73-L110)
- [实际调用证据校验](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/experiments/engine.ts#L646-L690) · [Harbor 逐次返回值](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/experiments/drivers/harbor.ts#L993-L1011) · [证据不足时的预期行为](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/test/harbor-compat.test.ts#L526-L531)
- [受控项目验收脚本](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/scripts/check-project.mjs#L267-L306) · [模拟执行器](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/scripts/fixtures/project-drivers.mjs) · [SQL 题池与零泄漏复盘](../../docs/rsi/harbor-closed-loop-report.md#L353-L375)
