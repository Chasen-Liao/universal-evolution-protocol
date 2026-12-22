# UEP 项目工作台受控验收与 Harbor 调用证据实测报告

2026-12-22 · 本机受控环境与 `psvps` 只读预检 · 基于 UEP `b9256c8`（含 `e1fe298` 基线修复） · 0 次模型调用

**项目工作台的 9 类受控验收场景（共 11 组独立运行）与 Harbor 执行器的 5 组调用证据正负例测试全部通过。** 本阶段在不消耗任何模型 Token 的前提下，先在临时项目和无头 Chrome 浏览器中逐项验证了项目工作台的门禁决定、按钮权限、写回回滚与冲突保护，再补齐了 Harbor 容器执行器缺失的 `target_run` 调用证据提取逻辑，并清除了原测试中用合成包装器掩盖执行器缺口的假阳性。实施过程中发现并修复了工作台前端漏映射 `binding_conflict` 错误码的真实缺陷。

完整实验规划见 [实验总览](README.md) 与 [实验 A 方案](a-codex-workbench.md)。本报告独立记录第一、二阶段的背景、问题成因、修复机制、实测结果与复现步骤。

---

## 1. 为什么在跑真机模型前先做这一轮实验

UEP 在提交 `e1fe298`（[#22](https://github.com/Prism-Shadow/universal-evolution-protocol/pull/22)）中上线了本地项目工作台（Project Workbench）。用户在项目目录用 Codex CLI 工作时，可以从历史会话里勾选几条补充规范（`ProjectExcerpt`），交给本机后台的 L2 Adapter 与 L3 Server 对 `.agents/skills/<name>/SKILL.md` 做一轮隔离演化：先测原版诊断题，归因并生成候选，通过诊断回测后再跑留出题对照，最后凭 Ed25519 签名的验证证明（`VerificationProof` 与 `TargetProof`）由用户确认写回或回滚。

在直接上 VPS 跑真机 Codex（实验 A1）、Pi 自主接入（实验 C）和办公 30 题规模化对照（实验 B）之前，我们先对 `e1fe298` 的代码实现做了静态边界核查。核查表明，如果直接启动真机实验，系统会在两个地方失效或给出失真结论。

### 1.1 原有项目验收脚本只覆盖了单一路径，5 类门禁分支从未实测

仓库自带的受控验收脚本 [`scripts/check-project.mjs`](../../scripts/check-project.mjs) 配合模拟执行器 [`scripts/fixtures/project-drivers.mjs`](../../scripts/fixtures/project-drivers.mjs) 检验了双进程启动、目录作用域隔离、断线重连、暂停恢复以及写回回滚。但 [`project-drivers.mjs`](../../scripts/fixtures/project-drivers.mjs) 的打分逻辑写死为：原版一律得 50 分，普通演化下的候选一律得 100 分，只有在固定版本复验（`comparison` 模式）的留出阶段才给候选 25 分。

这种写死的分值留下了 5 处未验证的盲区：

1. **无需改进（`no_change`）未测。** 当诊断原版四次试次全部得 100 分且诊断结果没有问题簇（`clusters: []`）时，[`engine.ts`](../../packages/rsi-server/src/experiments/engine.ts#L2434-L2438) 中的 `noChangeNeeded` 应当跳过提案与留出评测，直接以 4 次试次完成并停在 `no_change`。原脚本从未给过原版 100 分。
2. **诊断未改善拦截未测。** [`engine.ts`](../../packages/rsi-server/src/experiments/engine.ts#L521-L545) 的 `assertDiagnosticProgress` 要求候选在诊断集上总均分提升、无单题下降，且被归因定位的未满分题必须提分。原脚本从未构造过“首题仍为 0”或“首题提分但次题下降”的诊断回测结果，无法确认未达标候选能否在进入留出集之前被拦下。
3. **留出持平拒绝未测。** 当留出集原版与候选得分完全持平（`[0, 100] → [0, 100]`）时，`score_strict` 门禁应以 `score_not_improved` 拒绝签发证明。原脚本没有持平输入。
4. **普通演化下的“总分涨、单题退”拒绝未测。** 原脚本只在固定版本复验（`comparison`）中测了留出退步，而复验模式本来就不走门禁签发（`gate: null`）。真正决定能否写回的是普通演化（`evolve`）模式：当留出集由 `[0, 100]`（均分 50）变为 `[100, 50]`（第二题两次分别得 100 和 0，均分升至 75）时，系统必须因为第二题从 100 退到 50 而拒绝签发证明。
5. **单次缺证与两个人工编辑冲突时点未测。** 原脚本用 `missing-action` 文件一次性移除了全部 16 个试次的 `acted` 记录，没有检验“15 次完整、仅 1 次触发试次缺少 `acted`”时能否拦截；同时只测了旧版本号无法创建草案（`draft`），没有检验“审批通过后、点击应用前人工改了文件”和“应用成功后、点击回滚前人工改了文件”这两个真实冲突时点，也没有在真实浏览器中渲染并点击工作台页面。

### 1.2 Harbor 执行器漏掉了 `target_run`，此前测试靠外层假数据通过

第二个问题直接影响实验 A1 和实验 B 的真机运行。

在 UEP 中，任何针对项目内 Skill 的实验都带有非默认作用域（`scope = "project_<hash>"`），因此 [`engine.ts`](../../packages/rsi-server/src/experiments/engine.ts#L638-L642) 的 `isUnifiedTargetExperiment` 返回 `true`。在留出评测结束签发证明（[`engine.ts`](../../packages/rsi-server/src/experiments/engine.ts#L3313)）以及部署写回（[`engine.ts`](../../packages/rsi-server/src/experiments/engine.ts#L1882)）时，[`hasTargetEvidence`](../../packages/rsi-server/src/experiments/engine.ts#L646-L690) 会严格检查诊断原版、诊断候选、留出原版、留出候选四个评测面的每一次试次：

- 每次试次必须有全局唯一的 `run_id`，不能在同面或跨面复用。
- 每次试次必须附带 `target_run.actual_binding`，其 `binding_id`、`generation` 和实际内容摘要 `digest` 必须与当前评测面期望绑定的 Skill 版本一致。
- 对所有触发题（默认包含题集全部题目），`target_run.target_evidence` 必须同时具备 `configured`、`bound`、`triggered`、`acted` 四级记录；其中 `acted` 必须带有非空工具调用编号 `call_id` 和非负整数记录位置 `record_index`，且数组的规范化哈希必须等于 `target_run.target_evidence_sha256`。

然而，[`packages/rsi-server/src/experiments/drivers/harbor.ts`](../../packages/rsi-server/src/experiments/drivers/harbor.ts#L1005-L1010) 在汇总容器试次时，原先只返回了四个字段：

```ts
runs: list.map((item) => ({
	score: item.score,
	cost: item.cost_usd,
	duration_ms: item.duration_ms,
	session_id: item.session_id,
})),
```

因为缺少 `run_id` 和 `target_run`，任何使用 Harbor 运行器的项目实验在跑完 16 次容器评测后，都会被 `hasTargetEvidence` 判定为证据缺失，最终落在 `gate: "inconclusive"`、`reasons: ["target_execution_unconfirmed"]`、`can_apply: false`，永远无法签发写回证明。

为什么此前的单元测试 [`packages/rsi-server/test/harbor-compat.test.ts`](../../packages/rsi-server/test/harbor-compat.test.ts) 没有报出这个问题？因为原测试的第 458 至 477 行在 `mode === "project"` 下专门包了一层拦截函数，在 `harbor.ts` 返回结果后手工往每个 `run` 上塞入了虚构的 `call_id: "fixture"` 和 `record_index: 0`。如果带着这个缺口直接去 VPS 跑实验 A1，16 次真实容器跑完后必然因为缺少 `target_run` 而无法测试写回与回滚。

---

## 2. 本阶段做了哪些修改与实验验证

围绕上述两个问题，本阶段按顺序完成了三项工作：补齐 A0 受控验收矩阵并用真实无头 Chrome 验证前端交互、在 `harbor.ts` 中实现基于容器可信轨迹的 `target_run` 提取与正负例验证、在 `psvps` 上只读核查实验 A1 与实验 B 的题库快照。

### 2.1 搭建 A0 受控矩阵与无头 Chrome CDP 验收器

为了在不启动真实大模型的情况下逐一验证 9 类场景，我们更新了 [`scripts/fixtures/project-drivers.mjs`](../../scripts/fixtures/project-drivers.mjs)，并新增了 [`scripts/fixtures/workbench-browser.mjs`](../../scripts/fixtures/workbench-browser.mjs) 和 [`scripts/fixtures/project-scenarios.mjs`](../../scripts/fixtures/project-scenarios.mjs)：

- **按场景精确注入得分与缺证位置。** `project-drivers.mjs` 支持读取实验目录下的 `scenario.json`，为 `diagnostic_baseline`、`diagnostic_candidate`、`holdout_baseline`、`holdout_candidate` 四个评测面的每一道题（`CASE-001` 至 `CASE-004`）分别指定两次运行的得分数组（例如 `[100, 0]`）、诊断问题簇 `clusters` 以及单个缺失 `acted` 的试次坐标 `missingActed`。原有的 `missing-action` 开关也收紧为仅移除留出候选第 2 题第 2 次试次（第 16 次运行）的 `acted` 记录，其余 15 次试次保持完整四级证据。
- **零外部依赖驱动真实 Chrome 验证 DOM 与按钮。** `workbench-browser.mjs` 直接启动本机 Google Chrome（`--headless=new --remote-debugging-port=0`），通过 Node 24 内置的 `WebSocket` 连接 Chrome DevTools Protocol（CDP）。在每个场景结束后，脚本打开一次性工作台链接，通过顶部 **运行记录**（`#history`）弹窗切换到目标实验，读取页面渲染后的横幅结论（`.summary > .box > b`）、状态色调（`good`、`warn`、`bad`）、退步明细、门禁原因、底部状态栏文案与操作按钮列表，并在写回、回滚和冲突场景中真实点击 **应用改动**、**确认应用改动**、**恢复原版**、**确认恢复原版** 按钮。
- **场景隔离与共享历史分离。** 场景 1 至 8（含 2a/2b、8a/8b）每次运行前都会停止服务，清空临时 `.penguin` 状态目录与 `.agents` 下的 `.rsi-staging` 协调者锁文件，重建干净的目标文件与基准题集；场景 9 则在同一项目历史中先跑一轮正向通过的演化实验，再提交同一候选的固定版本复验，验证复验退步能否阻断前一个已获批但尚未应用的实验。

### 2.2 实验过程中捕获并修复的两个真实问题

在把 9 类场景放到真实进程与无头 Chrome 中执行时，测试暴露出两处此前静态审阅未发现的细节问题：

1. **前端错误码字典将 `binding_conflict` 误写为 `version_conflict`。**
   在执行场景 8a（审批后、应用前手动修改磁盘上的 `SKILL.md`）和场景 8b（应用后、回滚前手动修改 `SKILL.md`）时，CLI 侧与后端均按预期拒绝覆盖并保留了人工编辑。但在无头 Chrome 中点击 **确认应用改动** 和 **确认恢复原版** 后，页面顶部的 `#notice` 警告栏显示的却是兜底文本 `操作没有完成（binding_conflict）。请刷新查看实际状态。`，而不是设计好的中文冲突提示。
   排查确认，后端在应用前复核（[`packages/rsi-server/src/experiments/scoped-skill.ts`](../../packages/rsi-server/src/experiments/scoped-skill.ts#L60)）与适配器原子替换及回滚检查（[`packages/rsi-adapter/src/drivers/codex/project.ts`](../../packages/rsi-adapter/src/drivers/codex/project.ts#L124-L141)）中抛出的协议标准错误码均为 `binding_conflict`；而前端 [`packages/rsi-server/workbench/app.js`](../../packages/rsi-server/workbench/app.js#L28) 的 `errors` 映射表却写成了整个仓库都不存在的 `version_conflict`。我们在 [`app.js`](../../packages/rsi-server/workbench/app.js#L28) 中补齐了 `binding_conflict: "文件版本已变化，已停止替换。请保留本地编辑，重新选择目标。"`，使应用前与回滚前两个冲突时点在浏览器中均能准确给出提示。
2. **跨实例资产协调者锁（`.rsi-staging`）拦截了未清理 staging 的重置操作。**
   首次运行场景 7 的浏览器写回时，L2 适配器返回了 `target_write_denied`（[`packages/rsi-adapter/src/asset-locks.ts`](../../packages/rsi-adapter/src/asset-locks.ts#L127)：`Another coordinator owns this asset`）。原因是 [`claimCoordinator`](../../packages/rsi-adapter/src/asset-locks.ts#L95-L130) 会在项目 `.agents/skills/.rsi-staging/` 下写入绑定了 L2 状态目录 `.coordinator-id` 的所有权标记 `.owner-<hash>`。当测试重置函数只删除 `.penguin` 状态目录而不清理临时项目的 `.agents/skills/.rsi-staging` 时，新生成的 `.coordinator-id` 与磁盘残留标记不匹配，L2 立即拒绝写文件。这一现象反过来验证了多协调者防篡改锁在真实文件系统上的有效性。我们在隔离重置函数中同步清理临时项目的 `.agents` 目录后，场景 7 的写回与回滚顺利通过。

### 2.3 在 `harbor.ts` 中补齐可信 `target_run` 证据提取

针对 Harbor 执行器的证据缺口，我们在 [`packages/rsi-server/src/experiments/drivers/harbor.ts`](../../packages/rsi-server/src/experiments/drivers/harbor.ts#L452-L583) 中实现了完整的调用证据构建链路：

1. **挂载目录摘要复核（`readMountedSkillDigest`）。**
   在 Harbor 容器作业结束后，按 `bundle.files` 的相对路径从实际挂载目录（优先检查单次试次目录 `trialDir/skills/<name>`，否则读取作业挂载目录 `jobDir/skills/<name>`）重新读取文件字节并计算 `computeSkillBundleSha256`。只有磁盘实际摘要 `actualDigest` 与当前评测面期望版本 `expectedDigest` 完全一致时，才写入 `bound` 级别证据。
2. **从可信轨迹定位真实读取动作（`findSkillReadAction`）。**
   Harbor 将容器内 Codex 的执行轨迹（`agent/trajectory.json`）通过 `buildAmspRecordsFromTrial` 转为标准 AMSP 记录序列 `built.records`。`findSkillReadAction` 遍历 `built.records`，只认可同时满足以下全部条件的记录作为 `acted` 证据：
   - 记录类型为 `model_msg` 下的 `tool_call`，拥有非空 `tool_call_id`，且在同一会话记录中存在状态为 `completed` 的对应 `tool_call_output`。
   - 若工具名属于文件读取类（`read`、`read_file`、`view_file`、`open_file`、`get_file`、`cat`、`view`、`read_text_file`），其参数中的路径必须精确匹配 `skills/<skillName>/SKILL.md`。
   - 若工具名属于命令执行类（`exec_command`、`shell`、`bash`、`powershell`、`terminal`、`run_command`、`local_shell`、`command_execution`），从 JSON 参数（支持 `cmd` 与 `command` 字段）提取出的命令必须包含读取动词（`cat`、`head`、`tail`、`sed`、`less`、`more`、`bat`、`nl`、`awk`、`rg`、`grep`、`type`、`get-content`、`gc`），不得包含针对 `SKILL.md` 的破坏性动词（`rm`、`mv`、`cp`、`del`、`remove-item`、`ri`），且目标路径必须精确匹配 `skills/<skillName>/SKILL.md`。
   - 仅挂载了 Skill 目录、`developer_instructions` 中要求先读、模型在回复或思考中声称读过、运行 `ls` 查看文件、运行 `rm` 删除文件或读取其他名称的 Skill，均不会生成 `triggered` 与 `acted`。
3. **组装 `target_run` 与唯一 `run_id`。**
   `buildHarborTargetRun` 将每次试次的唯一会话标识设为 `run_id`，填入 `actual_binding`（含 `binding_id`、`actualDigest`、`generation`）、四级 `target_evidence`（其中 `acted` 记录真实的 `call_id` 与该 `tool_call` 在 `built.records` 中的 0 起始下标 `record_index`）以及 `computeTargetEvidenceSha256(entries)`。同时，我们删掉了 [`packages/rsi-server/test/harbor-compat.test.ts`](../../packages/rsi-server/test/harbor-compat.test.ts) 中原有的合成 `target_run` 包装器，让 `project` 模式直接检验 `harbor.ts` 的真实输出。

---

## 3. 实测结果

### 3.1 阶段 1：A0 项目工作台 9 类受控场景（11 组独立运行）

下表汇总了 `RSI_REQUIRE_BROWSER=1 node scripts/check-project.mjs` 的实测产出。除特殊说明外，诊断两题（`CASE-001`、`CASE-002`）的原版与候选得分由 `[0, 100]` 变为 `[100, 100]`，每题重复 2 次，最大计分上限 16 次。每一项均同时通过了 CLI `review` 断言、无头 Chrome DOM 断言和磁盘文件 SHA-256 校验。

| 场景 | 受控输入 | 计分次数 | CLI `result` / `gate` / `reasons` 或 `error` | 浏览器横幅提示（`.summary > .box > b`）与底部按钮 | `can_apply` | 磁盘文件状态 |
| --- | --- | ---: | --- | --- | --- | --- |
| 1 无需改进 | 诊断原版 `[100, 100]`，无问题簇 `clusters: []` | 4 / 16 | `no_change` / `null` / `[]`（跳过提案与留出） | `诊断未发现需要修复的问题 · 未生成候选` · 按钮：`[完成]` | `false` | 保持原版摘要不变 |
| 2a 诊断未改善（首题仍 0） | 诊断 `[0, 100] → [0, 100]` | 8 / 16 | `failed` / `null` / `error: stage_precondition_failed` | `验证未完成 · stage_precondition_failed` · 按钮：`[完成]` | `false` | 未进留出，原版不变 |
| 2b 诊断未改善（次题下降） | 诊断 `[0, 100] → [100, 50]`（`CASE-002` 得 `100 / 0`） | 8 / 16 | `failed` / `null` / `error: stage_precondition_failed`，退步 `CASE-002: 100→50` | `验证未完成 · stage_precondition_failed`（列明 `诊断 · CASE-002　100 → 50`）· 按钮：`[完成]` | `false` | 未进留出，原版不变 |
| 3 留出持平 | 留出 `[0, 100] → [0, 100]` | 16 / 16 | `gate_rejected` / `rejected` / `["score_not_improved"]` | `保留原版 · 未通过验证`（显示 `score_not_improved`）· 按钮：`[完成]` | `false` | 保持原版摘要不变 |
| 4 总分涨、单题退 | 普通演化模式，留出 `[0, 100] → [100, 50]`（均分 `50 → 75`，`CASE-004` 得 `100 / 0`） | 16 / 16 | `gate_rejected` / `rejected` / `["regressions_present:1"]`，退步 `CASE-004: 100→50` | `保留原版 · 有题目退步`（列明 `留出 · CASE-004　100 → 50`）· 按钮：`[完成]` | `false` | 保持原版摘要不变 |
| 5 单次缺少调用证据 | 留出 `[0, 100] → [100, 100]`，仅移除第 16 次试次（`CASE-004` run 1）的 `acted` | 16 / 16 | `gate_rejected` / `inconclusive` / `["target_execution_unconfirmed"]` | `保留原版 · 缺少执行器实际使用这份 Skill 的证据，无法签发写回证明` · 按钮：`[完成]` | `false` | 不发证明，原版不变 |
| 6 正向通过 | 诊断与留出均 `[0, 100] → [100, 100]`，16 次证据齐全 | 16 / 16 | `awaiting_deploy` / `approved` / `[]`（`proof_issued: true`，`proof_valid: true`） | `验证通过 · 等待确认` · 按钮：`[应用改动]` | `true` | 确认前与错误确认值下文件均不变 |
| 7 写回和回滚 | 在浏览器依次点击 **应用改动** → **确认应用改动**，再点击 **恢复原版** → **确认恢复原版** | 16 / 16 | 应用后 `applied: true, can_rollback: true`；回滚后 `rolled_back: true` | 应用后：`已应用到项目` · 按钮 `[恢复原版]`；回滚后：`已恢复原版` · 按钮 `[完成]` | `false` | 仅目标 `SKILL.md` 变为候选再恢复原版；同目录 `helper.txt` 与上级同名 Skill 全程不变 |
| 8a 人工修改冲突（应用前） | 获批后弹窗待确认，此时在磁盘向 `SKILL.md` 追加手工编辑，再点 **确认应用改动** | 16 / 16 | `apply` 抛 `409 binding_conflict`，`applied` 保持 `false` | 弹窗关闭，`#notice` 警告：`文件版本已变化，已停止替换。请保留本地编辑，重新选择目标。` | `true`（未覆盖） | 手工编辑内容完整保留 |
| 8b 人工修改冲突（回滚前） | 已应用候选后弹窗待回滚，此时在磁盘向 `SKILL.md` 追加手工编辑，再点 **确认恢复原版** | 16 / 16 | `rollback` 抛 `409 binding_conflict`，`rolled_back` 保持 `false` | 弹窗关闭，`#notice` 警告：`文件版本已变化，已停止替换。请保留本地编辑，重新选择目标。` | `false` | 手工编辑内容完整保留 |
| 9 后续反证 | 先完成正向通过（未应用），同项目同候选再跑固定版本复验，留出 `CASE-004` 退步为 `0` | 16 + 16 | 复验：`compared` / `gate: null` / `proof_issued: false`；原实验：`blockers: [复验ID]` | 复验页：`只读复验 · 未签发写回证明`；切回原实验页：`保留原版 · 存在回退记录或其他验证尚未结束` · 按钮：`[完成]` | `false`（被阻断） | 原 `confirm` 令牌失效，文件保持原版不变 |

此外，原脚本中的附加操作检查（L2 进程被 `SIGTERM` 杀死后自动拉起并暂停在 `adapter_offline`、CLI 恢复同一 `run_id` 继续跑完剩余试次且无重复派发、L3 在最后一对留出试次飛行途中被 `SIGKILL` 后保留已产生退步并阻断旧批准结果、未勾选的用户消息 `Private unselected text` 零入库零外传）全部保持通过。

### 3.2 阶段 2：Harbor 执行器 `target_run` 调用证据正负例验收

在 [`packages/rsi-server/test/harbor-compat.test.ts`](../../packages/rsi-server/test/harbor-compat.test.ts) 中，共有 14 项 Harbor 兼容性与门禁测试全部通过，其中新增的 5 组 `target_run` 专项测试结果如下：

| 测试用例 | 容器试次输入设定 | 实测 `gate` / `status` | 关键证据与拦截验证 |
| --- | --- | --- | --- |
| `positive`（正例） | 诊断与留出共 4 面 16 次试次均通过 `exec_command` 执行 `cat /root/.agents/skills/office-sql-analysis-v0/SKILL.md` 并完成输出 | `completed` · `gate: "approved"` | 16 个 `run_id` 全部唯一；原版面摘要精确等于 `v0.content_sha256`，候选面精确等于 `v2.content_sha256`；每次试次均含 `configured`、`bound`、`triggered`、`acted`（`call_id: "call_read_skill"`，`record_index: 5`），`proof_issued: true`，`can_apply: true` |
| `non_read_only`（非读取调用与自述负例） | 挂载 Skill 且带 `developer_instructions`，轨迹仅含 `ls -la .../SKILL.md`、`rm -f .../SKILL.md`、`read_file` 读其他 Skill 及 `sqlite3` 查询 | `completed` · `gate: "inconclusive"` | `target_evidence` 仅含 `["configured", "bound"]`，无 `triggered` 与 `acted`；返回 `reasons: ["target_execution_unconfirmed"]`，`proof_issued: false`，`can_apply: false`，调用 `apply` 被拒绝 |
| `missing_single_trial`（单次缺证负例） | 前 15 次试次均正常读取 `SKILL.md`，仅第 16 次试次（留出候选第 2 题第 2 次）未执行读取 | `completed` · `gate: "inconclusive"` | 单个触发试次缺少 `acted` 即导致整轮拒绝签发证明，`reasons: ["target_execution_unconfirmed"]`，`can_apply: false`，调用 `apply` 被拒绝 |
| `digest_mismatch`（挂载摘要错配负例） | 16 次试次均执行读取，但第 16 次试次的挂载文件被篡改，使磁盘 `actualDigest` 与期望版本不一致 | `completed` · `gate: "inconclusive"` | 第 16 次试次仅记录 `configured` 且 `actual_digest !== expected_digest`，触发 `target_execution_unconfirmed`，`proof_issued: false`，`can_apply: false` |
| `duplicate_run_id`（运行编号复用负例） | 第 16 次试次复用了第 1 次试次的 `session_id`（`harbor-ev-sess-1`） | `failed` · `error: "revision_conflict"` | 会话摄取与运行去重直接拦截重复会话 ID，实验标记为 `failed`，`proof_issued: false`，`can_apply: false` |

全仓库 6 个工作区包（`@prismshadow/rsi-protocol`、`@prismshadow/rsi-eval-cell`、`@prismshadow/rsi-adapter`、`@prismshadow/rsi-server`、`@prismshadow/rsi-stack`、`@penguinharness/rsi-experiment-workbench`）合计 **940 项测试全部通过，0 项失败**。

### 3.3 阶段 3/4 前置核查：`psvps` 真机环境与题库快照摘要

通过只读 SSH 连接对实验主机 `psvps`（`vps9.dev.qying.site`）进行了环境与材料核对，未启动任何模型请求：

- **运行环境。** Linux `6.12.118+deb13-cloud-amd64`（x86_64），Node `v24.24.0`，Codex CLI（`/home/chasen/.local/bin/codex`）、Harbor（`/home/chasen/rsi-exp/venv-harbor/bin/harbor`）、Docker（`/usr/bin/docker`）与 Pi（`/home/chasen/.pi/agent/bin/pi`）均已就位。
- **锁定题库快照。** `/home/chasen/rsi-exp/repos/rsi-coding-benchmark` 的 `HEAD` 提交确认为 `0410434c009f8c5d2adcebbbad89d545c4d576e2`，`OFFICE_TRAIN_60.tsv`（60 题）与 `OFFICE_TEST_60.tsv`（60 题）完整可读。
- **四份原版 `v0` Skill 的 `SKILL.md` 文件 SHA-256 摘要：**
  - `office-sql-analysis-v0`：`fa64adb9d9bac3c1717ecb3cb6338eff6c8c59a8f8745ede6d9c3830e0706542`
  - `office-document-v0`：`6e8bd879ad72d535aa596dc2539ec05628fd9119a706a7ec5dd8335f719d9e62`
  - `office-presentation-v0`：`1cfb424f4d2f734e16c8f9c728fe37f41822b2101c792cc5a632747e76b2d61d`
  - `office-spreadsheet-v0`：`73ed3e88ec92fc02a0da89cd2d94413133b50795a161fd68bae24795adc91648`
- **实验 A 五道跨库 SQL 题核对：**
  `spider2-local007`（指令摘要前缀 `89687e591cff8702`）、`spider2-local022`（`88880d2fba53d0ce`）、`spider2-local018`（`388fea00688a68c8`）、`spider2-local030`（`64c27e77fb68cbeb`）、`spider2-local065`（`e5e23afc205ae521`）目录完整，5 道题共用同一套标准只读评测入口 `tests/test.sh`（`77fc73e098d89cfb`）与 `tests/evaluate.py`（`20e342bb6677069d`）。

---

## 4. 结论范围与下一步边界

1. **已验证的结论。**
   UEP 项目工作台在 9 类受控场景下的门禁状态机、前端提示与按钮权限、Ed25519 证明校验、写回与回滚原子替换、应用前与回滚前的人工修改冲突拦截，以及后续固定版本复验反证阻断，均已在真实进程与无头 Chrome 浏览器中得到端到端验证。Harbor 执行器现已能从容器轨迹中提取 `run_id` 与四级 `target_run` 调用证据，并能拦截单次缺证、摘要错配、运行编号复用与非读取类工具调用。
2. **尚未触发的部分。**
   本阶段全部为受控验收与前置代码验证，模型调用次数为 0。真机 Codex 模型在 4 道 SQL 题上的候选生成与提分表现（实验 A1）、Pi 在两个隔离容器中的自主 Adapter 编写（实验 C）以及办公四领域 38 题对照（实验 B）均尚未启动。
3. **进入下一阶段前的剩余前置项。**
   - **实验 A1（VPS 真机 Codex 工作台闭环，最多 16 + 2 次计分）：** 前置条件（A0 与 Harbor 调用证据）已全部就绪。只需将本分支最新代码同步至 `psvps` 的隔离实验工作区并确认启动。
   - **实验 C（Pi 自主编写 Adapter，C1 零正式实验 + C2 最多 8 次计分）：** 在启动 C2 的唯一正式实验前，还需按 [C 方案第 4 节](c-pi-adapter.md#4-正式评测前需要具备的控制能力) 落实按角色分池的模型凭据与 `131,072` 输出 Token 的独立判分预算池。

---

## 5. 复现命令与关联代码

在仓库根目录执行以下命令，可完整复现本阶段的构建、A0 无头浏览器 9 场景验收、Harbor 调用证据正负例测试及全量测试套件（无需网络或模型凭据）：

```bash
pnpm build
RSI_REQUIRE_BROWSER=1 node scripts/check-project.mjs
pnpm --filter @prismshadow/rsi-server test test/harbor-compat.test.ts
pnpm check:fast && pnpm typecheck
```

### 本阶段新增与修改的文件

- [`packages/rsi-server/src/experiments/drivers/harbor.ts`](../../packages/rsi-server/src/experiments/drivers/harbor.ts)：新增 `findSkillReadAction`、`readMountedSkillDigest` 与 `buildHarborTargetRun`，在每次 Harbor 试次返回中填充唯一 `run_id` 与 `target_run`。
- [`packages/rsi-server/test/harbor-compat.test.ts`](../../packages/rsi-server/test/harbor-compat.test.ts)：移除原 `project` 模式的合成证据包装器，新增 `positive`、`non_read_only`、`missing_single_trial`、`digest_mismatch`、`duplicate_run_id` 五组调用证据验收测试。
- [`packages/rsi-server/workbench/app.js`](../../packages/rsi-server/workbench/app.js)：在前端错误码映射表中补齐 `binding_conflict`，修复人工改文件冲突时的页面警告文案。
- [`scripts/fixtures/project-drivers.mjs`](../../scripts/fixtures/project-drivers.mjs)：支持从 `scenario.json` 注入逐题逐次分数、问题簇与单次缺证坐标。
- [`scripts/fixtures/workbench-browser.mjs`](../../scripts/fixtures/workbench-browser.mjs)：通过 CDP `WebSocket` 驱动无头 Chrome，验证真实浏览器 DOM、弹窗与按钮点击。
- [`scripts/fixtures/project-scenarios.mjs`](../../scripts/fixtures/project-scenarios.mjs) 与 [`scripts/check-project.mjs`](../../scripts/check-project.mjs)：按隔离状态（场景 1–8）与共享历史（场景 9）执行全部 9 类 A0 受控验收。
