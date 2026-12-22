/** Execute and verify all 9 controlled scenarios from a-codex-workbench.md Section 5. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorkbenchBrowser } from "./workbench-browser.mjs";

const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");

const BASE_SCORES = {
  diagnostic_baseline: { "CASE-001": [0, 0], "CASE-002": [100, 100] },
  diagnostic_candidate: { "CASE-001": [100, 100], "CASE-002": [100, 100] },
  holdout_baseline: { "CASE-003": [0, 0], "CASE-004": [100, 100] },
  holdout_candidate: { "CASE-003": [100, 100], "CASE-004": [100, 100] },
};

export async function runControlledScenarioMatrix({
  call, until, fixture, home, root, cwd, l3, benchmarkDir,
}) {
  const browser = await startWorkbenchBrowser();
  if (process.env.RSI_REQUIRE_BROWSER === "1") {
    assert(browser, "Chrome binary is required when RSI_REQUIRE_BROWSER=1");
  }
  const report = [];

  function resetIsolated(scenarioConfig) {
    try { call("stop"); } catch {}
    rmSync(join(home, ".penguin"), { recursive: true, force: true });
    rmSync(join(root, ".agents"), { recursive: true, force: true });
    rmSync(join(cwd, ".agents"), { recursive: true, force: true });
    fixture();
    call("import", {}, "--dir", benchmarkDir);
    writeFileSync(join(l3, "scenario.json"), JSON.stringify(scenarioConfig));
    const catalog = call("catalog");
    const { scope, target_id, path: targetPath } = catalog.targets[0];
    const { session_id, turn, digest } = call("preview", { session_id: "local" }).excerpts[1];
    const selected = { scope, target_id, excerpts: [{ session_id, turn, digest }] };
    const input = { ...selected, benchmark_id: "demo-codex-skill" };
    const skill = join(root, targetPath);
    const helper = join(cwd, ".agents/skills/report/helper.txt");
    const rootSkill = join(root, ".agents/skills/report/SKILL.md");
    return {
      input, skill, helper, rootSkill,
      beforeSha: sha256(skill),
      helperSha: sha256(helper),
      rootSkillSha: sha256(rootSkill),
    };
  }

  async function runToTerminal(input) {
    const plan = call("plan", input);
    assert.equal(plan.can_start, true);
    const { exp_id } = call("start", { ...input, plan_id: plan.plan_id, max_trials: plan.max_trials });
    return until(() => {
      const rev = call("review", { exp_id });
      return (rev.status === "completed" || rev.status === "failed") && rev;
    });
  }

  async function inspectInBrowser(expId) {
    if (!browser) return null;
    const { workbench } = call("open");
    return browser.open(workbench, expId);
  }

  try {
    // Scenario 1: 无需改进 (no_change)
    {
      const ctx = resetIsolated({
        clusters: [],
        scores: {
          ...BASE_SCORES,
          diagnostic_baseline: { "CASE-001": [100, 100], "CASE-002": [100, 100] },
        },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "completed");
      assert.equal(rev.result, "no_change");
      assert.equal(rev.stage, "diagnose");
      assert.equal(rev.completed, 4);
      assert.equal(rev.gate, null);
      assert.equal(rev.proof_issued, false);
      assert.equal(rev.can_apply, false);
      assert.equal(rev.confirm, null);
      assert.equal(rev.diagnostic.baseline.score, 100);
      assert.equal(rev.diagnostic.candidate, null);
      assert.equal(rev.holdout.baseline, null);
      assert.equal(rev.holdout.candidate, null);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "诊断未发现需要修复的问题 · 未生成候选");
        assert.equal(ui.tone, "");
        assert.equal(ui.footerLabel, "尚未修改项目");
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "1 无需改进", exp_id: rev.exp_id, result: rev.result, gate: rev.gate, completed: rev.completed, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 2a: 诊断未改善 (首题仍为 0)
    {
      const ctx = resetIsolated({
        scores: {
          ...BASE_SCORES,
          diagnostic_candidate: { "CASE-001": [0, 0], "CASE-002": [100, 100] },
        },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "failed");
      assert.equal(rev.result, "failed");
      assert.equal(rev.stage, "propose");
      assert.equal(rev.error, "stage_precondition_failed");
      assert.equal(rev.completed, 8);
      assert.equal(rev.holdout.baseline, null);
      assert.equal(rev.holdout.candidate, null);
      assert.equal(rev.proof_issued, false);
      assert.equal(rev.can_apply, false);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "验证未完成 · stage_precondition_failed");
        assert.equal(ui.tone, "bad");
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "2a 诊断未改善(首题仍为0)", exp_id: rev.exp_id, result: rev.result, error: rev.error, completed: rev.completed, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 2b: 诊断未改善 (第二题下降)
    {
      const ctx = resetIsolated({
        scores: {
          ...BASE_SCORES,
          diagnostic_candidate: { "CASE-001": [100, 100], "CASE-002": [100, 0] },
        },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "failed");
      assert.equal(rev.result, "failed");
      assert.equal(rev.stage, "propose");
      assert.equal(rev.error, "stage_precondition_failed");
      assert.equal(rev.completed, 8);
      assert.deepEqual(rev.regressions, [{ split: "diagnostic", case_id: "CASE-002", baseline_score: 100, candidate_score: 50 }]);
      assert.equal(rev.holdout.baseline, null);
      assert.equal(rev.holdout.candidate, null);
      assert.equal(rev.can_apply, false);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "验证未完成 · stage_precondition_failed");
        assert.equal(ui.tone, "bad");
        assert.deepEqual(ui.losses, ["诊断 · CASE-002　100 → 50"]);
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "2b 诊断未改善(次题下降)", exp_id: rev.exp_id, result: rev.result, error: rev.error, completed: rev.completed, regressions: rev.regressions, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 3: 留出持平 ([0,100] -> [0,100])
    {
      const ctx = resetIsolated({
        scores: {
          ...BASE_SCORES,
          holdout_candidate: { "CASE-003": [0, 0], "CASE-004": [100, 100] },
        },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "completed");
      assert.equal(rev.result, "gate_rejected");
      assert.equal(rev.stage, "holdout_eval");
      assert.equal(rev.completed, 16);
      assert.equal(rev.gate, "rejected");
      assert(rev.reasons.includes("score_not_improved"));
      assert.deepEqual(rev.regressions, []);
      assert.equal(rev.proof_issued, false);
      assert.equal(rev.can_apply, false);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "保留原版 · 未通过验证");
        assert.equal(ui.tone, "warn");
        assert(ui.reasons.includes("score_not_improved"));
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "3 留出持平", exp_id: rev.exp_id, result: rev.result, gate: rev.gate, reasons: rev.reasons, completed: rev.completed, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 4: 总分涨、单题退 (普通演化模式 [0,100] -> [100,50]，第二题两次 100 和 0)
    {
      const ctx = resetIsolated({
        scores: {
          ...BASE_SCORES,
          holdout_candidate: { "CASE-003": [100, 100], "CASE-004": [100, 0] },
        },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.mode, "evolve");
      assert.equal(rev.status, "completed");
      assert.equal(rev.result, "gate_rejected");
      assert.equal(rev.gate, "rejected");
      assert.equal(rev.holdout.baseline.score, 50);
      assert.equal(rev.holdout.candidate.score, 75);
      assert.deepEqual(rev.holdout.candidate.cases.find(c => c.case_id === "CASE-004").runs, [100, 0]);
      assert.deepEqual(rev.reasons, ["regressions_present:1"]);
      assert.deepEqual(rev.regressions, [{ split: "holdout", case_id: "CASE-004", baseline_score: 100, candidate_score: 50 }]);
      assert.equal(rev.proof_issued, false);
      assert.equal(rev.can_apply, false);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "保留原版 · 有题目退步");
        assert.equal(ui.tone, "bad");
        assert.deepEqual(ui.losses, ["留出 · CASE-004　100 → 50"]);
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "4 总分涨单题退(普通演化)", exp_id: rev.exp_id, mode: rev.mode, result: rev.result, gate: rev.gate, reasons: rev.reasons, regressions: rev.regressions, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 5: 缺少调用证据 (留出提分，仅移除单个触发试次的 acted)
    {
      const ctx = resetIsolated({
        scores: BASE_SCORES,
        missingActed: { split: "holdout", side: "candidate", case_id: "CASE-004", run: 1 },
      });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "completed");
      assert.equal(rev.result, "gate_rejected");
      assert.equal(rev.gate, "inconclusive");
      assert.deepEqual(rev.reasons, ["target_execution_unconfirmed"]);
      assert.equal(rev.proof_issued, false);
      assert.equal(rev.can_apply, false);
      assert.equal(rev.confirm, null);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      const ui = await inspectInBrowser(rev.exp_id);
      if (ui) {
        assert.equal(ui.decision, "保留原版 · 缺少执行器实际使用这份 Skill 的证据，无法签发写回证明");
        assert.equal(ui.tone, "warn");
        assert.equal(ui.reasons, "target_execution_unconfirmed");
        assert.deepEqual(ui.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "5 单次缺少acted证据", exp_id: rev.exp_id, result: rev.result, gate: rev.gate, reasons: rev.reasons, can_apply: rev.can_apply, ui_decision: ui?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 6 & 7: 正向通过 + 写回和回滚
    {
      const ctx = resetIsolated({ scores: BASE_SCORES });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.status, "completed");
      assert.equal(rev.result, "awaiting_deploy");
      assert.equal(rev.gate, "approved");
      assert.deepEqual(rev.reasons, []);
      assert.deepEqual(rev.regressions, []);
      assert.equal(rev.proof_issued, true);
      assert.equal(rev.proof_valid, true);
      assert.equal(rev.can_apply, true);
      assert.equal(rev.can_rollback, false);
      assert(rev.confirm);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      assert.throws(() => call("apply", { exp_id: rev.exp_id, confirm: "wrong-confirm" }));
      assert.equal(sha256(ctx.skill), ctx.beforeSha);

      const uiApproved = await inspectInBrowser(rev.exp_id);
      if (uiApproved) {
        assert.equal(uiApproved.decision, "验证通过 · 等待确认");
        assert.equal(uiApproved.tone, "good");
        assert.equal(uiApproved.footerLabel, "尚未修改项目");
        assert.deepEqual(uiApproved.buttons.map(b => b.text), ["应用改动"]);
      }
      report.push({ scenario: "6 正向通过", exp_id: rev.exp_id, result: rev.result, gate: rev.gate, proof_issued: rev.proof_issued, proof_valid: rev.proof_valid, can_apply: rev.can_apply, ui_decision: uiApproved?.decision ?? null, file_unchanged_before_confirm: sha256(ctx.skill) === ctx.beforeSha });

      // Scenario 7: Confirm apply and rollback (through Browser UI if available, else CLI)
      if (browser) {
        const modalApply = await browser.clickFooterButton("应用改动");
        assert.equal(modalApply.modalOpen, true);
        assert.equal(modalApply.modalTitle, "应用改动");
        assert.deepEqual(modalApply.modalButtons, ["取消", "确认应用改动"]);
        const uiApplied = await browser.clickModalButton("确认应用改动");
        assert.equal(uiApplied.noticeHidden, true, "Apply failed in UI: " + uiApplied.noticeText);
        assert.equal(uiApplied.decision, "已应用到项目");
        assert.equal(uiApplied.tone, "good");
        assert.equal(uiApplied.footerLabel, "已写入一份项目文件");
        assert.deepEqual(uiApplied.buttons.map(b => b.text), ["恢复原版"]);
      } else {
        assert(call("apply", { exp_id: rev.exp_id, confirm: rev.confirm }).applied);
      }
      const afterApply = call("review", { exp_id: rev.exp_id });
      assert.equal(afterApply.applied, true);
      assert.equal(afterApply.can_apply, false);
      assert.equal(afterApply.can_rollback, true);
      assert.equal(readFileSync(ctx.skill, "utf8"), rev.candidate);
      assert.notEqual(sha256(ctx.skill), ctx.beforeSha);
      assert.equal(sha256(ctx.helper), ctx.helperSha);
      assert.equal(sha256(ctx.rootSkill), ctx.rootSkillSha);

      if (browser) {
        const modalRollback = await browser.clickFooterButton("恢复原版");
        assert.equal(modalRollback.modalOpen, true);
        assert.equal(modalRollback.modalTitle, "恢复原版");
        assert.deepEqual(modalRollback.modalButtons, ["取消", "确认恢复原版"]);
        const uiRolledBack = await browser.clickModalButton("确认恢复原版");
        assert.equal(uiRolledBack.decision, "已恢复原版");
        assert.equal(uiRolledBack.tone, "good");
        assert.equal(uiRolledBack.footerLabel, "已回滚");
        assert.deepEqual(uiRolledBack.buttons.map(b => b.text), ["完成"]);
      } else {
        assert(call("rollback", { exp_id: rev.exp_id, confirm: afterApply.confirm }).rolled_back);
      }
      const afterRollback = call("review", { exp_id: rev.exp_id });
      assert.equal(afterRollback.rolled_back, true);
      assert.equal(afterRollback.applied, false);
      assert.equal(afterRollback.can_apply, false);
      assert.equal(afterRollback.can_rollback, false);
      assert.equal(sha256(ctx.skill), ctx.beforeSha);
      assert.equal(sha256(ctx.helper), ctx.helperSha);
      assert.equal(sha256(ctx.rootSkill), ctx.rootSkillSha);
      report.push({ scenario: "7 写回和回滚", exp_id: rev.exp_id, applied_verified: true, rolled_back_verified: true, restored_sha_matches: sha256(ctx.skill) === ctx.beforeSha });
    }

    // Scenario 8a: 人工修改冲突 (审批后、应用前改动文件)
    {
      const ctx = resetIsolated({ scores: BASE_SCORES });
      const rev = await runToTerminal(ctx.input);
      assert.equal(rev.can_apply, true);
      const uiBefore = await inspectInBrowser(rev.exp_id);
      if (uiBefore) {
        const modal = await browser.clickFooterButton("应用改动");
        assert.equal(modal.modalOpen, true);
      }
      writeFileSync(ctx.skill, rev.before + "\nManual edit before apply\n");
      const manualSha = sha256(ctx.skill);
      let uiAfter = null;
      if (browser) {
        uiAfter = await browser.clickModalButton("确认应用改动");
        assert.equal(uiAfter.noticeHidden, false);
        assert.equal(uiAfter.noticeText, "文件版本已变化，已停止替换。请保留本地编辑，重新选择目标。");
      }
      assert.throws(() => call("apply", { exp_id: rev.exp_id, confirm: rev.confirm }));
      assert.equal(sha256(ctx.skill), manualSha);
      assert.equal(call("review", { exp_id: rev.exp_id }).applied, false);
      report.push({ scenario: "8a 人工修改冲突(应用前)", exp_id: rev.exp_id, conflict_blocked: true, manual_edit_preserved: sha256(ctx.skill) === manualSha, ui_notice: uiAfter?.noticeText ?? null });
    }

    // Scenario 8b: 人工修改冲突 (应用后、回滚前改动文件)
    {
      const ctx = resetIsolated({ scores: BASE_SCORES });
      const rev = await runToTerminal(ctx.input);
      assert(call("apply", { exp_id: rev.exp_id, confirm: rev.confirm }).applied);
      const undo = call("review", { exp_id: rev.exp_id });
      assert.equal(undo.can_rollback, true);
      const uiBefore = await inspectInBrowser(rev.exp_id);
      if (uiBefore) {
        const modal = await browser.clickFooterButton("恢复原版");
        assert.equal(modal.modalOpen, true);
      }
      writeFileSync(ctx.skill, undo.candidate + "\nManual edit before rollback\n");
      const manualSha = sha256(ctx.skill);
      let uiAfter = null;
      if (browser) {
        uiAfter = await browser.clickModalButton("确认恢复原版");
        assert.equal(uiAfter.noticeHidden, false);
        assert.equal(uiAfter.noticeText, "文件版本已变化，已停止替换。请保留本地编辑，重新选择目标。");
      }
      assert.throws(() => call("rollback", { exp_id: rev.exp_id, confirm: undo.confirm }));
      assert.equal(sha256(ctx.skill), manualSha);
      assert.equal(call("review", { exp_id: rev.exp_id }).rolled_back, false);
      report.push({ scenario: "8b 人工修改冲突(回滚前)", exp_id: rev.exp_id, conflict_blocked: true, manual_edit_preserved: sha256(ctx.skill) === manualSha, ui_notice: uiAfter?.noticeText ?? null });
    }

    // Scenario 9: 后续反证 (共享同一份历史：已通过未应用，固定版本复验退步阻断旧结果)
    {
      const ctx = resetIsolated({ scores: BASE_SCORES });
      const rev1 = await runToTerminal(ctx.input);
      assert.equal(rev1.gate, "approved");
      assert.equal(rev1.can_apply, true);
      assert(rev1.confirm);

      // Update scenario in the SAME project history so fixed-version comparison regresses on holdout
      writeFileSync(join(l3, "scenario.json"), JSON.stringify({
        scores: {
          ...BASE_SCORES,
          holdout_candidate: { "CASE-003": [100, 100], "CASE-004": [0, 0] },
        },
      }));
      const rev2 = await runToTerminal({ ...ctx.input, candidate: rev1.candidate });
      assert.equal(rev2.mode, "comparison");
      assert.equal(rev2.result, "compared");
      assert.equal(rev2.gate, null);
      assert.equal(rev2.proof_issued, false);
      assert.equal(rev2.can_apply, false);
      assert.deepEqual(rev2.regressions, [{ split: "holdout", case_id: "CASE-004", baseline_score: 100, candidate_score: 0 }]);

      const ui2 = await inspectInBrowser(rev2.exp_id);
      if (ui2) {
        assert.equal(ui2.decision, "只读复验 · 未签发写回证明");
        assert.equal(ui2.tone, "bad");
        assert.deepEqual(ui2.losses, ["留出 · CASE-004　100 → 0"]);
        assert.deepEqual(ui2.buttons.map(b => b.text), ["完成"]);
      }

      const blocked1 = call("review", { exp_id: rev1.exp_id });
      assert.deepEqual(blocked1.blockers, [rev2.exp_id]);
      assert.equal(blocked1.can_apply, false);
      assert.equal(blocked1.confirm, null);
      assert.throws(() => call("apply", { exp_id: rev1.exp_id, confirm: rev1.confirm }));
      assert.equal(sha256(ctx.skill), ctx.beforeSha);

      const ui1 = await inspectInBrowser(rev1.exp_id);
      if (ui1) {
        assert.equal(ui1.decision, "保留原版 · 存在回退记录或其他验证尚未结束");
        assert.equal(ui1.tone, "bad");
        assert.deepEqual(ui1.buttons.map(b => b.text), ["完成"]);
      }
      report.push({ scenario: "9 后续反证", approved_exp_id: rev1.exp_id, comparison_exp_id: rev2.exp_id, blockers: blocked1.blockers, can_apply_after_blocker: blocked1.can_apply, ui_decision: ui1?.decision ?? null, file_unchanged: sha256(ctx.skill) === ctx.beforeSha });
    }

    if (process.env.RSI_A0_REPORT_FILE) {
      writeFileSync(process.env.RSI_A0_REPORT_FILE, JSON.stringify({ browser_verified: Boolean(browser), scenarios: report }, null, 2) + "\n");
    }
    return report;
  } finally {
    if (browser) await browser.close();
  }
}
