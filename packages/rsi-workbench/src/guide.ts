import type { Draft, Experiment, NodeId, Overview } from './contract.js';
import {
  isAppliedStatus,
  isFailedStatus,
  isFinishedStatus,
} from './canvasState.js';
import { globalSources } from './skillCatalog.js';

export const GUIDE_STORAGE_KEY = 'uep-workbench-guide-v1';

export interface GuideStep {
  title: string;
  body: string;
}

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: '连接环境',
    body:
      '在「连接 Agent」启动扫描全局 Skills → 选择 Harness → 连接；同时装了 Codex 和 Claude Code 时可以切换。本机还没有来源时，先检查本机 Agent 或授权项目目录。',
  },
  {
    title: '准备实验',
    body:
      '选择要优化的 Target（整份或其中一节）。扫描历史会话，勾选 1–32 条后点「让 Penguin 提题」，或「导入所选会话」手动整理题目，再生成测试题库；训练集与测试集分开。',
  },
  {
    title: '自动进化',
    body:
      '到「自进化引擎」核对计划与预算，确认后启动。候选在隔离环境中评测，不会自动改动原文件。',
  },
  {
    title: '验证与应用',
    body:
      '到「验证与应用」看得分和退步题，确认没有退步后再写回，写回后可回滚；哪一步报错，都可以点「让 Penguin 协助排查」。',
  },
];

export const GUIDE_LEAD =
  'UEP 是装在 Penguin 里的改进工作台：选一个优化目标和测试题库，它在隔离环境里自动迭代候选方案，用独立测试集验证；确认没有退步后，再由你确认写回原文件，写回后可以回滚。';

export const GUIDE_TARGET_NOTE =
  '优化对象是 Target，不限于 Skill：协议定义了 Skill、Prompt、Loop、上下文记忆、工具策略五类；目前可迭代优化的是 Skill、Prompt、Loop，工作台当前从全局 Skill 中选择。';

export function guideDismissed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(GUIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissGuide(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(GUIDE_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted or private browser modes.
  }
}

export function isFreshCanvas(draft: Draft, openNode: NodeId | null, hasExperiment: boolean): boolean {
  if (openNode || hasExperiment) return false;
  return (
    !draft.source &&
    !draft.target &&
    !draft.catalog &&
    !draft.sessionIndex &&
    !draft.selectedSessions?.length &&
    !draft.imported?.length &&
    !draft.benchmark &&
    !draft.pendingNoticeBenchmark &&
    !draft.pendingBenchmarkId &&
    !draft.evidence?.length &&
    !draft.improvementGoal
  );
}

export function shouldAutoShowGuide(opts: {
  dismissed: boolean;
  draft: Draft;
  openNode: NodeId | null;
  hasExperiment: boolean;
}): boolean {
  return !opts.dismissed && isFreshCanvas(opts.draft, opts.openNode, opts.hasExperiment);
}

export type GuideAction =
  | { type: 'scanSkills' }
  | { type: 'scanSessions' }
  | { type: 'open'; node: NodeId };

export function nextGuideAction(
  draft: Draft,
  overview: Overview,
  experiment?: Experiment,
): GuideAction {
  if (!draft.source) {
    return globalSources(overview).length > 0
      ? { type: 'scanSkills' }
      : { type: 'open', node: 'agent' };
  }
  if (!draft.target) {
    return draft.catalog?.skills.length ? { type: 'open', node: 'skill' } : { type: 'scanSkills' };
  }
  if (!draft.imported?.length) {
    return draft.sessionIndex ? { type: 'open', node: 'sessions' } : { type: 'scanSessions' };
  }
  if (!draft.benchmark) return { type: 'open', node: 'sessions' };
  if (!experiment) return { type: 'open', node: 'engine' };
  const atDelivery =
    isAppliedStatus(experiment.status) ||
    isFinishedStatus(experiment.status) ||
    isFailedStatus(experiment.status);
  return { type: 'open', node: atDelivery ? 'delivery' : 'engine' };
}

