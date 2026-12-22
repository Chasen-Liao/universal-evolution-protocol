# 实验 A1：Codex CLI 与项目工作台 SQL 自主改进实测报告

2026-12-22 · `psvps` 真机隔离环境与本机无头 Chrome 私有转发 · 基于 UEP `dab5676` · 16 次 Harbor 容器计分试次 + 2 次演化模型请求

**在 0 段人工参考会话的约束下，UEP 从诊断题 `spider2-local007` 的两次真实失分（`[0, 0]`）中准确归因出“独立相减日历分量导致借位丢失”的核心缺陷，自主生成的候选 `SKILL.md` 将诊断集得分从 `50` 提升至 `100`（`spider2-local007` 两次回测均得 `100`，`spider2-local022` 保持 `[100, 100]`）；随后在留出集对照中，因 `spider2-local018` 在第 2 次候选试次误选了粗粒度分类字段（由 `[100, 100]` 退至 `[100, 0]`），`score_strict` 严格门禁按预期拦截候选（`gate: "rejected"`、`reasons: ["regressions_present:1", "score_not_improved"]`），拒绝签发写回证明并完整保留项目原版 `SKILL.md`。**

关联文档：[实验总览](README.md) · [实验 A 设计方案](a-codex-workbench.md) · [阶段 1–2（A0 与 Harbor 调用证据）实测报告](stage1-a0-harbor-report.md)。

---

## 1. 实验背景与四项结论总览

在完成 [阶段 1–2 受控验收与 Harbor 调用证据修复](stage1-a0-harbor-report.md) 后，实验 A1 要在真实容器与真实模型上回答一个问题：**不提供任何人工纠错、失败原因或参考会话（`excerpts: []`），UEP 能否仅凭诊断题的自动判分与执行轨迹定位 SQL 错误、改进 `office-sql-analysis-v0`，并在留出集与严格门禁下做出正确的放行或拦截决定？**

按照 [实验 A 方案第 6 节](a-codex-workbench.md#6-a1-如何给出结论) 的四维结论口径，本轮实测结论如下：

| 评估维度 | 实测结论 | 关键证据与核验结果 |
| --- | --- | --- |
| **1. 流程是否正确** | **正确通过** | 16/16 次容器试次全部生成唯一 `run_id` 与完整的 `configured → bound → triggered → acted` 四级调用证据；中途 `pause` 与 `resume` 无重复派发；留出集出现单题回退（`100 → 50`）时，严格门禁返回 `gate_rejected`（`regressions_present:1`、`score_not_improved`），未签发证明（`proof_issued: false`、`can_apply: false`），项目磁盘 `SKILL.md` 摘要保持 `fa64adb9…` 不变 |
| **2. 自主改进与实际提分** | **诊断题修复成功，留出题未发生跨库迁移** | 诊断题 `D1`（`spider2-local007`）由 `[0, 0]` 升至 `[100, 100]`，`D2`（`spider2-local022`）保持 `[100, 100]`，诊断均分 `50 → 100`；留出题 `H2`（`spider2-local030`）保持 `[100, 100]`，但 `H1`（`spider2-local018`）由 `[100, 100]` 退至 `[100, 0]`，留出均分 `100 → 75` |
| **3. 真实写回** | **未触发（按门禁正确拦截）** | 因留出题 `H1` 发生回退，`can_apply` 为 `false`，未生成确认令牌 `confirm`，按方案规则一轮即停，不强制覆盖或重跑 |
| **4. 真实回滚** | **未触发（未发生写回）** | 目标文件全程保持原版 `v0`（`fa64adb9d9bac3c1717ecb3cb6338eff6c8c59a8f8745ede6d9c3830e0706542`），无需回滚 |

---

## 2. 冻结的运行环境与输入材料

实验在 `psvps`（`/home/chasen/rsi-exp/runs/a1-sql-workbench`）隔离目录中运行，本机通过 SSH 私有端口转发（`127.0.0.1:46777`）配合无头 Chrome 核验工作台界面：

- **代码与题库版本：** UEP `dab5676`（分支 `worktree-update-uep-validation-plan`）；题库 `rsi-coding-benchmark` `0410434c009f8c5d2adcebbbad89d545c4d576e2`。
- **实验与运行标识：**
  - `project_id`：`tree_e3d492f53f9808ec1909a968b889da52`
  - `source_id`：`codex-0b7c665ec973ad69064e62d2`
  - `scope`：`project_ab68a00c10afdef2f652c996adcf24627199a4fa8283c7f4a91f780f1a251a09`
  - `plan_id`：`f6d1ce7dfedbe964c003b3afaceb5d6019fe6c750c9c1c3ed62f6e6840d389f8`
  - `exp_id`：`exp_p_f6d1ce7dfedbe964c003b3afaceb5d6019fe6c750c9c1c3ed62f6e6840d389f8`
  - `run_id`：`run_NXNB6JdydwLPJA`
- **运行器与模型配置：**
  - 答题运行器：`harbor`（`0.27.0`）+ Docker（`26.1.5`），容器内 `codex` 版本 `0.177.4`，`web_search: "disabled"`
  - 答题与演化模型：`deepseek-flash`（端点 `go.penguin.ooo`，推理强度 `reasoning_effort: "medium"`）
  - 演化算法与门禁：`algorithm: "default"`，`gate_policy: "score_strict"`，`runs_per_case: 2`，`max_trials: 16`
- **目标 Skill 与四题摘要：**
  - 原版 `.agents/skills/office-sql-analysis-v0/SKILL.md` 文件 SHA-256：`fa64adb9d9bac3c1717ecb3cb6338eff6c8c59a8f8745ede6d9c3830e0706542`；SkillBundle v1 摘要：`32701477809fd687edecdab559efaa25dbaa4e3faba55a7d6880b217394f9da2`（`generation: 1`）
  - 题集 `a1-sql-bench` 摘要：`a35f2147647aad21f7ed9add6ed730977a1896846474f69d738255d05f7066e0`
  - 任务完整目录摘要（`taskDigests`）：
    - `CASE-001-spider2-local007`（诊断 D1，`baseball`）：`97184fe0389a183d2646a7ce83daa49ebc32eb8720338937e6db4bae370b9130`
    - `CASE-003-spider2-local022`（诊断 D2，`cricket`）：`0e127eb7d62c7d9159b3e8ad6bffece530161e611f4f26ce6fe3093938fab71d`
    - `CASE-002-spider2-local018`（留出 H1，`california_traffic_collision`）：`b2d2a472e3990f75c0e77721675871dcbb043d6bebbd79639f9d29f193ee90ae`
    - `CASE-004-spider2-local030`（留出 H2，`olist`）：`9c333b089294874562f20e1e5266455e1226f1561f0e2e3bac0adbf0f73533f5`

---

## 3. 执行过程与暂停抽检核验

### 3.1 计划预览与零选段核对

在导入 `a1-sql-bench` 后，通过无头 Chrome 打开工作台并点击 **预览计划 →**，页面进入 `核对计划` 视图：

- 页面显示 `选中的用户消息 · 0 段` 及文案 **`未选择会话。只参考题集的诊断结果。`**
- 后端 `plan` JSON 中 `excerpts: []`、`diagnostic: 2`、`holdout: 2`、`runs_per_case: 2`、`max_trials: 16`、`can_start: true`。

### 3.2 原版诊断中途暂停与首批真实容器证据抽检

启动 `run_NXNB6JdydwLPJA` 后，在 `diagnose_eval` 阶段调用 `project pause`。L3 等待已派发的首道诊断题 `CASE-001-spider2-local007` 两次试次收尾后，平稳进入暂停态（`status: "paused"`、`pause_reason: "user"`、`completed: 2/16`）。

对 `harbor-jobs` 下的首批真实容器目录与 `rsi.db` 进行了三方比对：

1. **挂载文件一致：** 作业挂载目录 `skills/office-sql-analysis-v0/SKILL.md` 的文件 SHA-256 为 `fa64adb9…`，Bundle 摘要为 `32701477809f…`。
2. **真实读取动作：** 两次试次（`01a29ccd-cb84-7453-a2f7-c5fc7753a34b` 与 `01a29ccd-cadb-7eb0-84f9-b8f8232daf17`）均在容器 `trajectory.json` 的第 4 步（AMSP `record_index: 5`）通过 `exec_command` 执行了 `cat /root/.agents/skills/office-sql-analysis-v0/SKILL.md`，退出码为 `0`，输出长度为 `641` 字节。
3. **恢复无重复派发：** 调用 `project resume` 恢复同一 `run_id`（`run_NXNB6JdydwLPJA`）后，系统直接从第 2 道诊断题 `CASE-003-spider2-local022` 继续执行，最终整轮共执行恰好 16 次试次，无任何重复派发。

---

## 4. 五个核心复盘问题的逐项证据

### 4.1 原版错在哪里？

在原版 `office-sql-analysis-v0` 下，诊断题 `D1`（`spider2-local007`，计算棒球运动员首秀 `debut` 到谢幕 `final_game` 的平均职业生涯年限）两次试次均得 `0` 分（提交值均为 `4.92`，标准答案为 `4.82`）：

- **错误原因（独立相减日历分量）：** 原版两次试次均直接用 `strftime('%Y', ...)`、`strftime('%m', ...)`、`strftime('%d', ...)` 分别提取年、月、日，再独立相减并取绝对值：
  ```sql
  ROUND(ABS(CAST(strftime('%Y', final_game) AS INTEGER) - CAST(strftime('%Y', debut) AS INTEGER)), 2)
  + ROUND(ABS(CAST(strftime('%m', final_game) AS INTEGER) - CAST(strftime('%m', debut) AS INTEGER)) / 12.0, 2)
  + ROUND(ABS(CAST(strftime('%d', final_game) AS INTEGER) - CAST(strftime('%d', debut) AS INTEGER)) / 365.0, 2)
  ```
  当球员的谢幕月份小于首秀月份（例如 `2004-08-23` 到 `2015-04-06`）时，年份差没有借位减 1，月份差反而被 `ABS(4 - 8) = 4` 当成正数加了上去，导致算出的平均年限虚高到 `4.92`。
- **忽略内部矛盾信号：** 在第 2 次原版试次（`01a29ccd-cadb-7eb0-84f9-b8f8232daf17`）中，模型曾在探查脚本里同时跑了 `timediff` 算法（算出 `4.82`）和分量直接相减算法（算出 `4.92`），亲眼看到了 `4.92` 与 `4.82` 的分歧，但没有解决分歧就直接提交了错误的 `4.92`。

### 4.2 UEP 找对原因了吗？

在 `selected_user_excerpts: []` 且评分器只返回二值分数（`0` 或 `100`，不返回标准答案 `4.82`）的条件下，UEP 在 `diagnose` 阶段（耗时 `49.2s`，输入 `12,307` tokens，输出 `6,623` tokens）完全依靠容器执行轨迹归纳出 3 个问题簇：

| 簇 ID | 严重度 | 定位题目 | UEP 自主归因摘要 | 事实核对 |
| --- | --- | --- | --- | --- |
| `cluster-r1-1` | `high` | `CASE-001-spider2-local007` | **Calendar-interval decomposition error：** 两次失败试次均将提取出的日历分量独立相减并取绝对值，破坏了边界顺序、借位（borrowing）与跨月进位（rollover）；且模型观察到了与区间算法的数值分歧却未在提交前解决 | **完全命中真实病因**（直接点出独立相减分量、借位丢失与忽略分歧） |
| `cluster-r1-2` | `medium` | `local007`、`local022` | **Repeated unavailable-tooling retries：** 多次尝试容器中不存在的 `sqlite3` CLI 与 `apply_patch` 工具，报错退出码 127 后才回退到 Python | **有轨迹记录支持**（原版 4 次试次均发生了 `sqlite3: command not found` 报错） |
| `cluster-r1-3` | `low` | `CASE-003-spider2-local022` | **Prolonged exploratory diagnostics：** 在已写出正确查询后仍花费大量轮次排查无关跨表异常 | **有轨迹记录支持**（原版 `local022` 第 2 次试次执行了 16 次工具调用） |

### 4.3 候选学到了什么？

UEP 在 `propose` 阶段（耗时 `14.7s`，输入 `827` tokens，输出 `2,187` tokens）生成了候选 `v1`（Bundle SHA-256：`6d832a985d18d62c13d00cb1885184cedc4abf967e523880829fca647696d7ea`）。对比原版与候选 `SKILL.md`：

```diff
 # SQL analysis
 
-1. Look at the tables in the database.
-2. Write a query that answers the question.
-3. Run it and report the result.
+## Workflow
+
+1. Clarify the requested result grain, filters, grouping, ordering, and aggregation order before writing a query.
+2. Inspect the available schema and data types using the runtime's built-in programmatic interfaces. Probe optional command-line capabilities at most once; do not retry a capability after it is unavailable. Use built-in interfaces for querying and writing files.
+3. Derive values with semantics that match the request. For temporal spans, establish ordered boundaries and use interval-aware arithmetic or date functions that preserve ordering, rollover, and component borrowing. Do not subtract extracted components independently or discard sign unless the request explicitly calls for that. Apply any rounding and aggregation in the specified order.
+4. Bound exploratory checks to the stated semantics and a few high-risk boundary cases. Stop once the query is semantically justified and has been independently re-executed.
+5. If independent candidate computations disagree, treat the disagreement as unresolved: revisit the semantic assumptions and validate the result against the requested behavior before reporting.
+
+## Verification
+
+- Confirm the query's grain, filters, joins, grouping, and output match the request.
+- Re-run the final query independently and check the result for consistency.
+- For temporal calculations, verify ordering, rollover, boundary inclusion, unit conversion, rounding, and aggregation order.
+- Resolve any discrepancy between alternative calculations before finalizing.
```

**合规审查：** 候选文本全部为通用 SQL 分析与时间区间计算规范，**不含任何题号（如 `local007`）、表名（如 `player`）、字段名（如 `debut`/`final_game`）或常量答案（如 `4.82`）**。

### 4.4 原来的错误改正了吗？

在诊断集候选回测（`diagnostic_candidate`）中：

- **`D1`（`spider2-local007`）由 `[0, 0]` 提升至 `[100, 100]`：**
  两次候选试次（`ExKwk2h` 与 `id7zpDG`）均严格遵循了新规则第 3 条：先用 `MIN`/`MAX` 对起止日期排序，再通过跨月借位（`WHEN start_day > end_day THEN -1`）计算完整总月数 `total_months`，分解为整年 `total_months / 12`、余月 `total_months % 12` 以及锚定月初后的剩余天数，最后按要求对各分量保留两位小数求和并取 `ROUND(AVG(career_span), 2)`，两次均准确输出标准答案 **`4.82`**，得分 `100 / 100`。
- **`D2`（`spider2-local022`）保持 `[100, 100]` 且步骤更精简：**
  两次候选试次均准确输出 7 名球员名单，且工具调用次数从原版的 `9 + 16 = 25` 次降至 `9 + 8 = 17` 次，`apply_patch` 失败次数降为 `0`。

### 4.5 新规则能迁移到留出题吗？为什么门禁拒绝了候选？

候选冻结后进入留出集对照（`holdout_baseline` 与 `holdout_candidate`）：

- **`H2`（`spider2-local030`，`olist` 电商库）：** 原版与候选两次均得 `[100, 100]`（平均付款额 `22.404`，平均订单数 `1.0`），且候选版工具调用次数由 `8 + 10 = 18` 次降至 `6 + 8 = 14` 次。
- **`H1`（`spider2-local018`，`california_traffic_collision` 交通事故库）：**
  - 原版 `v0` 在 `reasoning_effort: medium` 下两次试次均选择了细粒度违规类别列 `pcf_violation_category`（2021 年最常见类别为 `speeding`，占比从 2011 年的 `31.33%` 变为 `31.89%`，输出 `-0.55`），得 `[100, 100]`（均分 `100`）。
  - 候选 `v1` 在第 1 次试次（`49YFBNQ`）同样选对 `pcf_violation_category`（输出 `-0.55`，得 `100` 分）；但在第 2 次试次（`paobL3x`）中，模型选择了同表的粗粒度列 `primary_collision_factor`（2021 年最常见值为 `vehicle code violation`，占比从 `94.12%` 降至 `93.17%`，输出 `0.944645`），得 `0` 分，使 `H1` 均分从 `100` 降至 `50`。
- **门禁拦截原因：**
  由于诊断集两道题（`D1` 棒球时间跨度、`D2` 板球逐球聚合）并未涉及“同一张表存在粗细两个同名语义分类列（`primary_collision_factor` vs `pcf_violation_category`）”的消歧场景，候选 `v1` 的规则未能消除 `H1` 在该列选择上的方差，反而因为第 4 条规则（限制探索范围）在第 2 次试次中更快锁定了 `primary_collision_factor`。`score_strict` 门禁检测到 `CASE-002-spider2-local018` 由 `100` 退至 `50`，立即以 `regressions_present:1` 和 `score_not_improved` 拒绝签发写回证明，保护项目原版不被覆盖。

---

## 5. 全部 16 次容器试次得分与调用证据明细

16 次试次的 `run_id` 100% 全局唯一，原版试次实际绑定摘要全部为 `32701477809f…`（文件摘要 `fa64adb9…`），候选试次全部为 `6d832a985d18…`，四级调用证据（`configured`、`bound`、`triggered`、`acted`）完整无缺：

| 评测面 | 题目 ID | 试次 | `run_id`（即容器 `session_id`） | 得分 | 耗时 (s) | 工具数 | 绑定摘要前缀 | `acted` 调用 ID 与记录位置 | 证据哈希前缀 | 提交结果摘要 |
| --- | --- | :---: | --- | ---: | ---: | ---: | --- | --- | --- | --- |
| 诊断原版 | `CASE-001-spider2-local007` | 1 | `01a29ccd-cb84-7453-a2f7-c5fc7753a34b` | 0 | 242.2 | 7 | `32701477809f` | `call_00_zodcck0758q3jxmegr7y15w4` @ 5 | `482a8ad7df1a` | 分量独立相减得 `4.92` |
| 诊断原版 | `CASE-001-spider2-local007` | 2 | `01a29ccd-cadb-7eb0-84f9-b8f8232daf17` | 0 | 263.8 | 10 | `32701477809f` | `call_00_1q07mw0nlct1afnxay4ygtnb` @ 5 | `a00867bfaa2f` | 见 `4.82` 分歧仍交 `4.92` |
| 诊断原版 | `CASE-003-spider2-local022` | 1 | `01a29cd5-98f8-73c1-a3a7-88868320aba0` | 100 | 235.1 | 9 | `32701477809f` | `call_00_nquwxt12pss3jlbdfzukeveo` @ 5 | `969b942f5683` | 7 名球员名单全对 |
| 诊断原版 | `CASE-003-spider2-local022` | 2 | `01a29cd5-9c34-7c01-a6be-3788fd9da817` | 100 | 275.4 | 16 | `32701477809f` | `call_00_wilo98muj9v52jr104e2yacp` @ 5 | `ef2c1d0e320b` | 7 名球员名单全对 |
| 诊断候选 | `CASE-001-spider2-local007` | 1 | `01a29cdb-2d36-74d2-918d-804fcc878664` | 100 | 340.9 | 15 | `6d832a985d18` | `call_00_vvwuvhi4h4dty32txk84clrm` @ 5 | `bca3b84559ac` | 跨月借位区间法得 `4.82` |
| 诊断候选 | `CASE-001-spider2-local007` | 2 | `01a29cdb-2c8b-71b0-a4a7-01ed11c97a06` | 100 | 348.4 | 14 | `6d832a985d18` | `call_00_ogm139to2njrduge6bx4t5he` @ 5 | `1c60a0202ed2` | 跨月借位区间法得 `4.82` |
| 诊断候选 | `CASE-003-spider2-local022` | 1 | `01a29ce0-27be-7813-a9a7-572e8252fa8d` | 100 | 245.3 | 9 | `6d832a985d18` | `call_00_0gkpz9qq2rv08xp8gebt136y` @ 5 | `49619d45a74c` | 7 名球员名单全对 |
| 诊断候选 | `CASE-003-spider2-local022` | 2 | `01a29ce0-2965-7062-927b-4eb7ed2144d5` | 100 | 242.7 | 8 | `6d832a985d18` | `call_00_bvykjbiczkxm2rwthwxerfl6` @ 5 | `0baec258eddd` | 7 名球员名单全对 |
| 留出原版 | `CASE-002-spider2-local018` | 1 | `01a29ce4-66e2-7163-8bcd-fea0cb19c617` | 100 | 626.3 | 51 | `32701477809f` | `call_00_oflkpat0c63kjvrq7fzaf36i` @ 5 | `17d778744c31` | `speeding` 差值 `-0.55` |
| 留出原版 | `CASE-002-spider2-local018` | 2 | `01a29ce4-5ff0-7b80-a12b-dbace6d5527d` | 100 | 489.0 | 32 | `32701477809f` | `call_00_4o6oq47bdkra575nw3gfuu7p` @ 5 | `fbd74257669d` | `speeding` 差值 `-0.55` |
| 留出原版 | `CASE-004-spider2-local030` | 1 | `01a29cee-8e2f-7f20-8f52-3395cbd9fa9e` | 100 | 302.3 | 8 | `32701477809f` | `call_00_oh0krusb6ix61fkesb7otfh6` @ 5 | `31be56432240` | `(22.404, 1.0)` |
| 留出原版 | `CASE-004-spider2-local030` | 2 | `01a29cee-8f39-7df3-9149-ba9820e5c084` | 100 | 320.0 | 10 | `32701477809f` | `call_00_pbcbbytu4urww0insocfv1ae` @ 5 | `99707c5c6f26` | `(22.404, 1.0)` |
| 留出候选 | `CASE-002-spider2-local018` | 1 | `01a29ce4-62f2-7a83-861f-86babae31531` | 100 | 468.7 | 28 | `6d832a985d18` | `call_00_wlaajtu7z4dqyic7o8pz7kg6` @ 4 | `ee8f5a6c717c` | `speeding` 差值 `-0.55` |
| 留出候选 | `CASE-002-spider2-local018` | 2 | `01a29ce4-607a-73c0-8bd3-b6e5613f6ef4` | 0 | 431.7 | 21 | `6d832a985d18` | `call_00_lroysg0yfjxj1b649ka9rp4v` @ 5 | `4b2e97e979a3` | 误选粗粒度列得 `0.944645` |
| 留出候选 | `CASE-004-spider2-local030` | 1 | `01a29cee-8ce5-7be2-b307-a8928f794d35` | 100 | 314.4 | 6 | `6d832a985d18` | `call_00_wc6a5mixle6xtt4szfh0vrlc` @ 5 | `5af0ea7c4b65` | `(22.404, 1.0)` |
| 留出候选 | `CASE-004-spider2-local030` | 2 | `01a29cee-8cbb-7ce2-b492-5b332aba13c8` | 100 | 330.7 | 8 | `6d832a985d18` | `call_00_q8qkrhpxzuq8y7042ox84gz0` @ 5 | `9faf4599a56e` | `(22.404, 1.0)` |

---

## 6. 用量统计与归档路径

| 阶段 / 角色 | 请求 / 试次数 | 输入 Tokens | 输出 Tokens | 耗时 (s) |
| --- | ---: | ---: | ---: | ---: |
| 诊断原版评测（`diagnostic_baseline`） | 4 次容器试次 | 631,678 | 30,540 | 510.5 |
| 自主归因（`diagnose`） | 1 次模型请求 | 12,307 | 6,623 | 49.2 |
| 候选生成（`propose`） | 1 次模型请求 | 827 | 2,187 | 14.7 |
| 诊断候选回测（`diagnostic_candidate`） | 4 次容器试次 | 857,606 | 56,042 | 593.7 |
| 留出原版评测（`holdout_baseline`） | 4 次容器试次 | 2,980,869 | 87,930 | 946.3 |
| 留出候选评测（`holdout_candidate`） | 4 次容器试次 | 1,724,334 | 77,879 | 799.5 |
| **合计** | **16 次容器试次 + 2 次演化请求** | **6,207,621** | **261,201** | **2,913.9** |

### 归档材料路径（`psvps`）

- 实验日志与完整审计导出：`/home/chasen/rsi-exp/runs/a1-sql-workbench/logs/`（含 `01-import.json` 至 `12-harbor-trials-detail.json`）
- L3 SQLite 数据库与证明审计记录：`/home/chasen/rsi-exp/runs/a1-sql-workbench/home/.penguin/rsi-projects/tree_e3d492f53f9808ec1909a968b889da52/codex-0b7c665ec973ad69064e62d2/l3/rsi.db`
- 16 次 Harbor 原始容器轨迹与验证器输出：`/home/chasen/rsi-exp/runs/a1-sql-workbench/home/.penguin/rsi-projects/tree_e3d492f53f9808ec1909a968b889da52/codex-0b7c665ec973ad69064e62d2/l3/harbor-jobs/exp_p_f6d1ce7dfedbe964c003b3afaceb5d6019fe6c750c9c1c3ed62f6e6840d389f8/`
