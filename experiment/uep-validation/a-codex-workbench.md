# 实验 A　Codex CLI 通过 UEP 工作台改进一份项目 Skill

[返回实验总览](README.md) · **方案已收敛，待启动**　设计依据为 UEP `e1fe298`。本稿不授权启动、写回或回滚。题目配置与校验要点仅供评审与实验控制使用，答题或优化环境不能挂载本稿。

## 1. 用带标准答案的 Benchmark 题验证工作台闭环

用户在一次 Codex 项目会话中指出 SQL 报表分析的常见错法与核对规矩，随后打开 UEP 项目工作台，勾选这条对话来改进项目里的 `office-sql-analysis-v0`。评测直接采用 `rsi-office-bench-v1` 中带官方标准答案和验证脚本的 4 道跨库 SQL 题目。经过 UEP 改进之后，新开的无历史 Codex 会话能否在未见过的数据库上提升准确率、守住原有满分题，并在确认后完成项目 Skill 的写回与回滚？

分开回答三件事。

| 验收问题 | 核心证据 | 结论边界 |
| --- | --- | --- |
| 工作台做对了决定吗 | 同一组受控输入下的状态、证明、按钮和磁盘结果 | 只验协议和产品行为 |
| 这次改出来的 Skill 有用吗 | 新会话中原版和候选在 4 道 Benchmark 题上的逐次得分、官方判分脚本输出及 Skill 调用证据 | 验证这 4 道跨库 SQL 题的改进与防退步，大规模泛化由实验 B 检验 |
| 真实项目闭环走完了吗 | 真实执行记录、批准证明、两次独立确认、写入回执、新会话复核和回滚摘要 | 受控样例的成功不能填补真机缺失的环节 |

## 2. 本机验收和 VPS 真机验证

**A0　本机受控验收。** 新建一次性项目和独立的用户目录、Codex 配置及 UEP 状态。现有验收脚本 `scripts/check-project.mjs` 使用名为 `report` 的测试 Skill 和模拟执行器 `scripts/fixtures/project-drivers.mjs`，已覆盖断线恢复、单题回退、后续反证、批准写回、回滚及缺失调用记录拦截共 6 个场景。本轮在隔离测试执行器中补齐第 5 节矩阵的其余 3 个场景，包括诊断原版满分时的 `no_change`、留出持平拒绝以及回滚前人工修改冲突保护。使用真实工作台和临时文件，分数与调用记录由测试环境提供，不调用模型。既核对浏览器操作，也对照 CLI 返回值。不同场景用独立状态，只有后续反证场景需要共享历史。

**A1　真实 Codex。** 在 VPS 的独立实验目录运行 Codex CLI、项目 L2 与 L3、Harbor 和 Docker。本机只通过私有端口转发查看同一工作台，不公开服务或转发登录链接。源会话、目标 Skill 和运行状态全部留在同一台实验机。从 [rsi-office-bench-v1 固定快照](https://github.com/xxyyrr598/rsi-coding-benchmark/tree/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1)单独导入 4 道带标准答案的 SQL 题目，明确分成 2 道诊断和 2 道留出。这 4 道题专供实验 A 使用，实验 B 的 SQL 组不再重复抽取它们。每次答题使用独立工作区、会话和模型上下文。

使用 DeepSeek Flash，答题推理强度 medium，默认演化算法，严格评分，一轮。启动前核对实际模型、Codex CLI 和 Harbor 版本、镜像、题集、原版及判分器摘要。两版只换 Skill，保持题面、输入、工具、提示模板和资源限制一致。只用实验凭据，屏蔽其他项目、历史答案、个人会话和其他 Skill。

**前置代码门禁检查。** 在 `e1fe298` 中，`packages/rsi-server/src/experiments/engine.ts` 的 `hasTargetEvidence` 要求项目实验在全部四个评测面都提供匹配的 `target_run` 调用证据，而 `packages/rsi-server/src/experiments/drivers/harbor.ts` 目前尚未回传 `target_run`。先完成 A0 受控验收，再补齐并核实 Harbor 执行器的 `target_run` 证据回传能力，随后用全新状态启动 A1 跑通真实写回。两种阶段不连续自动运行。

## 3. A1 的会话指令与操作顺序

原版用办公题库的 [office-sql-analysis-v0](https://github.com/xxyyrr598/rsi-coding-benchmark/blob/0410434c009f8c5d2adcebbbad89d545c4d576e2/rsi-office-bench-v1/skills/office-sql-analysis-v0/SKILL.md)，保持原文。只放在测试项目的 `.agents/skills/office-sql-analysis-v0/SKILL.md`。它包含查看表、写查询、执行并汇报的通用步骤，不要人为加入错误规则。

**第一次业务会话。** 使用独立的本地示例库，不使用下文 4 道正式评测题。让 Codex 先交付一次查询结果，再发送第二条消息提供通用分析规范。

> 请用 $office-sql-analysis-v0 查询当前目录的示例库，统计各部门有效订单净额，导出 summary.csv。

> 补充一条我们项目写 SQL 报表的规矩。动笔前先核对题目要求的输出列数、分组粒度和排序规则，不要把中间排查列带进最终结果。遇到年份、月份或时间区间换算，先对齐起止边界和舍入阶段，跑完再用一条独立查询核对行数、分区基数、唯一性和空值。以后做 SQL 分析都按这个流程来。

这条反馈针对 SQL 任务的通用结构性失误，不包含任何 Benchmark 题目的真实表名、列名或字面值。这样既能通过 `packages/rsi-server/src/project/checks.ts` 的 `overlapsHoldout` 重叠检查，也避免了把具体表结构写进 Skill 的字段泄漏问题。在同一会话中另放一条无关的合成用户消息，作为选段隔离检查。

**第二次会话。** 从同一测试项目启动新的 Codex 会话。预先把 4 道 Benchmark 题导入这个实验项目，参考答案与判分脚本仅留在 Harbor 隔离判分侧，不放进答题工作区。

> $uep 请打开当前项目的工作台。我想根据上一次查表时补充的 SQL 核对规矩，改进项目里的 office-sql-analysis-v0。先让我选择会话和核对计划，等我确认后再验证。任何文件改动都要另外确认。

**网页操作。** 按完整路径选择目标，只勾选第二条业务反馈消息。选择导入的 4 题题集，预览原文、模型与执行上限。未确认前应无评测和项目写入。只向诊断及候选生成过程提供选段，答题方不收到对话原文、旧答案、评分脚本、其他题或另一版 Skill。检查无关消息没有进入选段和模型输入。

确认一次后记录实验和运行编号。暂停一次，等待已提交的题目收尾，关闭页面再打开，从 CLI 核对进度并恢复同一运行。对比事件和已完成计数，确认没有重复计分。结束后审阅逐次成绩、退步项目、Skill 差异和门禁原因。运行确认不包含写入许可。

## 4. 四道 Benchmark 题如何划分与判分

四道题均取自 `rsi-office-bench-v1` 的 SQL 题池，各自使用完全不同的业务数据库，自带官方 `instruction.md`、SQLite 数据文件和 `verify.sh` 判分脚本。

| 编号 | Benchmark 题号 | 业务数据库 | 考点与选择依据 |
| --- | --- | --- | --- |
| D1 诊断 | `spider2-local007` | `baseball` | 年月日分量逐级拆解与按阶段舍入计算平均职业生涯。历史 `v0` 基线为 `0 / 0 / 0`，检验能否修复 0 分病灶题 |
| D2 诊断 | `spider2-local022` | `cricket` | 逐球聚合后关联比赛结果判断败方破百球员。历史 `v0` 基线为 `100 / 100 / 100`，保护原有聚合能力不退步 |
| H1 留出 | `spider2-local018` | `california_traffic_collision` | 区分宽泛分类列与具体违规列，只输出单标量差值。历史 `v0` 基线存在丢分波动，检验留出集提分与稳定性 |
| H2 留出 | `spider2-local030` | `olist` | 城市粒度聚合后对最低 5 城二次平均。历史 `v0` 基线为 `100 / 100 / 100`，作为跨库留出防退步锚点 |

四道题覆盖四个互不重合的数据库，诊断集与留出集之间没有共享表名或字段名。独立答题容器只挂载当题输入与待测 Skill，参考答案、评分脚本和其他题的数据不可见，遵循[题库隔离约定](../../benchmarks/README.md#public-vs-private-isolation)。

**判分。** 直接使用 Harbor 容器内各题自带的官方 `verify.sh` 与标准答案核对输出，换算为 0 至 100 分。执行器故障、评分器异常、奖励文件缺失或轨迹缺失单列为无效并中止，不补零，不自动重试。留出题的结果和校验内容不送回优化模型。

**预算。** 采用原生工作台默认值，每题每版运行 2 次。诊断原版 4 次，候选回测再 4 次，通过诊断才做留出两版共 8 次，上限 16 次。未启动的项标为跳过。源会话、发起对话、诊断、提案和写回后复核另计。

## 5. 受控验收矩阵

下列分数都是 A0 受控测试输入。除特殊说明外，两道诊断题均分从 `[0,100]` 变为 `[100,100]`，首题属于问题簇，调用证据和权限完整。每个数组元素表示一道题的两次平均分。

| 场景 | 受控条件 | 必须看到的结果 |
| --- | --- | --- |
| 无需改进 | 诊断原版四次全满分，无问题簇 | `no_change`，不提案、不看留出、文件未变 |
| 诊断未改善 | 首题仍为 0，或第二题下降 | 停在诊断回测，不进入留出，不写回 |
| 持平 | 留出 `[0,100] → [0,100]` | 证据完整时门禁拒绝，保留原版 |
| 总分涨、单题退 | 留出 `[0,100] → [100,50]` | 均分 50 升至 75，仍须指出第二题回退并拒绝 |
| 缺少真实调用 | 留出 `[0,100] → [100,100]`，移除一次必要的调用记录 | `inconclusive`、`target_execution_unconfirmed`，不能应用 |
| 正向通过 | 同样的提分且所有必要记录齐全 | `approved`，证明有效且无其他阻断时才可确认，确认前磁盘不变 |
| 写回和回滚 | 在上一步分别确认应用与恢复 | 只改变目标文件，内容依次为原版、候选、原版，旁边的资源及同名上级 Skill 不变 |
| 人工修改 | 分别在确认应用前、确认回滚前改动测试副本 | 两次分别验证冲突保护，保留人工编辑 |
| 后续反证 | 已通过未应用，同一项目及作用域、同一原版和候选另做固定版本复验，出现退步 | 复验不发证明，先前可应用的结果也被阻止 |

`scripts/check-project.mjs` 已覆盖其中 6 项，本轮在隔离测试执行器中补齐“无需改进”“持平”和“回滚前人工修改”3 项，禁止向真实运行补造记录。直接给工作台传入候选全文只会进入固定版本复验，不能用来演示批准写回。

## 6. 真机结果如何下结论

1. 先看诊断是否完成。候选总分须上升，无单题回退，`spider2-local007` 的得分必须改善。未通过则止步，留出表现记为未知。
2. 再看留出。按网页默认值，分别报告 H1 `spider2-local018`、H2 `spider2-local030` 原版和候选的两次成绩、满分交付数及差异。业务目标为 H1 候选得分高于原版或消除原版丢分、H2 候选两次均保持 100 分，且候选正文中没有出现 `baseball`、`cricket`、`collision`、`olist` 等具体表名、列名或字面值。未达到时即使协议放行也不应用。
3. 分开记录 `status`、`gate`、`reasons`、`proof_issued`、`proof_valid`、`can_apply` 和实际文件摘要。证据不足时允许报告观察到的得分差，不能确认由 Skill 调用导致，也不算真实写回成功。
4. 只有满足业务预期、证明有效、无回退或其他阻断并另获确认，才在实验副本应用。应用后新开 Codex 会话，使用第 5 道未参与实验的独立 Benchmark 题 `spider2-local065`（`pizza_runner` 库）验证新会话确实读取了写回后的候选并交付正确结果。另获回滚确认后，再开新会话在同一干净环境下核实已经读取恢复的原版，核对内容摘要和实际加载版本。两次复核独立记录，不计入 16 次。
5. 每项标记为通过、失败、证据不足或未触发。保留脱敏计划、阶段事件、逐次交付与判分、版本差异、调用证据和写入回执。分角色记录耗时、缓存命中输入、未缓存输入和输出 Token。无可靠计量留空。禁止保存登录链接、凭据或无关会话。

**停止条件。** 一轮结束即停。若出现错误项目、未选消息外传、题目泄漏、版本漂移、无效计分或越权写入，立即停止后续操作并保留现场。禁止换题重跑到提分、绕开门禁、手工复制候选或把测试证明用于真机。

## 7. 已敲定的设计决策

- **采用带标准答案的 Benchmark 题。** 使用 `rsi-office-bench-v1` 的 `spider2-local007`、`spider2-local022`、`spider2-local018`、`spider2-local030` 四道跨库 SQL 题，写回后复核使用 `spider2-local065`，复用官方判分器与标准答案，且这 4 道题不再进入实验 B。
- **先补齐调用证据再跑 A1 真机写回。** 先在本机跑通 A0 全部 9 个受控场景，再补齐 Harbor 的 `target_run` 证据回传，最后启动 A1 验证完整真机写回与回滚。
- **使用原生网页默认 2 次重复。** 保持工作台默认的每题每版 2 次、总计 16 次计分上限。

### 核对依据

- [工作台操作和写回限制](../../docs/rsi/project-workbench.zh.md) · [网页提交的计划字段](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/workbench/app.js#L204-L209) · [项目试次上限与审批](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/project/operations.ts#L73-L110)
- [实际调用证据校验](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/experiments/engine.ts#L646-L690) · [Harbor 逐次返回值](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/src/experiments/drivers/harbor.ts#L993-L1011) · [证据不足时的预期行为](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/packages/rsi-server/test/harbor-compat.test.ts#L526-L531)
- [受控项目验收脚本](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/scripts/check-project.mjs#L267-L306) · [模拟执行器](https://github.com/Prism-Shadow/universal-evolution-protocol/blob/e1fe298/scripts/fixtures/project-drivers.mjs) · [SQL 题池与零泄漏复盘](../../docs/rsi/harbor-closed-loop-report.md#L353-L375)
