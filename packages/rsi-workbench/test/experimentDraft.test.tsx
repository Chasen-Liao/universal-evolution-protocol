import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api, Draft, Experiment, Overview, SessionRef } from '../src/contract';
import {
  addCanvas, archiveCanvas, bindCanvasExperiment, computeNodeStates, loadWorkspace, openRunRecord,
  reconcileOverview, removeLocalCanvas, saveWorkspace, setCanvasDraft, storageKeyForNamespace,
  unsyncedExperiments,
} from '../src/canvasState';
import { ExperimentSync } from '../src/ExperimentSync';
import { importSessions, readTask, reviewEvidence, sessionKey, sessionPage } from '../src/sessionTasks';
import { selectSavedBank } from '../src/selection';
import { selectSkill, selectSource } from '../src/skillCatalog';
import Panel from '../src/Panel';

const source = { source_id: 'src', name: 'Codex', driver: 'codex' };
const target = { source_id: 'src', target_id: 'skill:orders', scope: 'default', version: 'old:1' };
const bank = { benchmark_id: 'bank', name: 'Orders', diagnostic: 1, holdout: 1 };
const overview: Overview = {
  namespace: 'test', sources: [source], targets: [target], experiments: [], benchmarks: [bank], session: {},
};
const ref: SessionRef = {
  source_id: 'src', session_id: 'saved', stored_revision: 3, turn: 1,
  content_sha256: 'digest', metadata_sha256: 'metadata',
};
const live = { source_id: 'src', session_id: 'other', on_demand: true };
const signal = new AbortController().signal;
const questions = [{ role: 'user', text: 'First question' }, { role: 'user', text: 'Private second task' }];
const exp: Experiment = {
  exp_id: 'external', current_round: 1, name: 'External', status: 'running',
  source_id: 'src', target_id: 'skill:orders', benchmark_id: 'bank',
};

function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
}

afterEach(() => vi.unstubAllGlobals());

describe('shared workbench resources', () => {
  it('lists saved metadata without scanning and never reimports a stored revision in a mixed selection', async () => {
    const saved = { ...live, on_demand: false, stored_revision: 1 };
    const api = vi.fn(async (path: string, body?: unknown) => {
      if (path === '/sessions?source_id=src&limit=25&offset=0&stored=1') {
        return { sessions: [ref, live, { ...ref, source_id: 'other' }], total: 3 };
      }
      if (path === '/sessions/materialize') {
        expect(body).toEqual({ source_id: 'src', session_ids: ['other'] });
        return { sessions: [saved] };
      }
      if (path === '/sessions/src/saved?revision=3') return { session: ref, records: questions };
      if (path === '/sessions/src/other?revision=1') return { session: saved, records: questions };
      throw new Error('Unexpected request ' + path);
    });
    const read = api as Api;
    expect(await sessionPage(read, 'src', 0, signal, true)).toEqual({ items: [ref], next: null, stored: true });
    const tasks = await importSessions(read, [ref, live], [], new Map([[sessionKey(ref), 1]]), new Map(), signal);
    expect(tasks.map(t => [t.session_id, t.statement, t.stored_revision])).toEqual([
      ['saved', 'Private second task', 3], ['other', 'First question', 1],
    ]);
    expect(api).toHaveBeenCalledTimes(4);
    const same = await importSessions(read, tasks, tasks, new Map(), new Map(), signal);
    expect(same[0]).toBe(tasks[0]);
    expect(api).toHaveBeenCalledTimes(4);
    const edited = { ...same[0]!, statement: 'manual', edits: { statement: 'manual', rubric: 'edited' } };
    const changed = await importSessions(read, [edited], [edited], new Map([[sessionKey(edited), 0]]), new Map(), signal);
    expect(changed[0]?.statement).toBe('First question');
    expect(changed[0]?.rubric).not.toBe('edited');
    expect(changed[0]?.edits).toBeUndefined();
  });

  it('rejects a mismatched preview, missing materialization or different version, without silently using live records', async () => {
    const api = vi.fn(async () => ({ session: ref, records: questions })) as Api;
    await expect(readTask(api, ref, signal, 'Old title')).rejects.toThrow('预览后变化');
    await expect(readTask(api, { ...ref, stored_revision: 2 }, signal)).rejects.toThrow('已变化');
    await expect(readTask(api, { ...ref, content_sha256: 'newer' }, signal)).rejects.toThrow('已变化');
    await expect(importSessions(api, [live], [], new Map(), new Map(), signal)).rejects.toThrow('保存失败');
    const task = await readTask(api, ref, signal);
    await expect(reviewEvidence(api, task, signal)).resolves.toBeUndefined();
    await expect(reviewEvidence(api, { ...task, metadata_sha256: 'changed' }, signal)).rejects.toThrow('不一致');
  });

  it('opens a bank on a new canvas, preserves it through target selection, and clears old evidence when switching banks', () => {
    const html = renderToStaticMarkup(<Panel canvasId="c" node="bench" overview={overview} draft={{}}
      api={vi.fn()} setDraft={vi.fn()} bind={vi.fn()} round={1} setRound={vi.fn()} open={vi.fn()} refresh={vi.fn()}/>);
    expect(html).toContain('选择已有题库');
    expect(html).toContain(bank.name);
    const picked = selectSavedBank({ evidence: ['old'], pendingBenchmarkId: 'late' }, bank);
    expect(computeNodeStates({ ...reconcileOverview(null, overview).items[0]!, draft: picked }, overview).bench).toBe('complete');
    expect(picked.evidence).toBeUndefined();
    expect(picked.pendingBenchmarkId).toBeUndefined();
    const draft = selectSkill(selectSource(picked, source), source, target);
    expect(draft.benchmark).toBe(bank);
    expect(computeNodeStates({ ...reconcileOverview(null, overview).items[0]!, draft }, overview).engine).toBe('current');
  });

  it('restores immutable references and tab edits but no trace text, scan cache, evidence or plan authorization', async () => {
    const local = storage();
    const tab = storage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', tab);
    const original = reconcileOverview(null, overview);
    const draft: Draft = {
      source, target, benchmark: bank, runs: '4', algorithm: 'SkillOpt', mode: 'comparison',
      concurrency: '2', candidate: 'local candidate', improvementGoal: 'custom goal',
      sessionIndex: { items: [{ ...live, title: 'unselected title' }], next: null },
      selectedSessions: [ref, live], selectedTurns: { [sessionKey(live)]: 2 },
      imported: [{ ...ref, title: 'private title', statement: 'Private second task', rubric: 'edited',
        edits: { rubric: 'edited' } }],
      evidence: ['sensitive opt-in'], pendingBenchmarkId: 'pending',
      bankEditor: { title: 'untitled', diagnostic: [{ statement: 'test input', rubric: '' }], holdout: [] },
    };
    const ws = setCanvasDraft(original, original.currentId!, draft);
    expect(saveWorkspace(ws)).toBe(true);
    const key = storageKeyForNamespace(overview.namespace);
    expect(local.getItem(key)).not.toMatch(/unselected|private|opt-in|edited|custom goal|test input|candidate|Skill body/i);
    expect(tab.getItem(key)).not.toMatch(/private|opt-in|unselected/i);
    const reload = reconcileOverview(loadWorkspace(overview.namespace), {
      ...overview, targets: [{ ...target, version: 'new:2' }],
    }).items[0]!.draft;
    expect(reload).toMatchObject({
      source, target, benchmark: bank, mode: 'comparison', runs: '4', algorithm: 'SkillOpt', concurrency: '2',
      candidate: 'local candidate', improvementGoal: 'custom goal', bankEditor: draft.bankEditor,
      selectedTurns: { [sessionKey(live)]: 2 }, restoredBenchmarkId: 'pending',
    });
    expect(reload.selectedSessions?.map(sessionKey)).toEqual([sessionKey(ref),sessionKey(live)]);
    expect(reload.evidence).toBeUndefined();
    expect(reload.pendingBenchmarkId).toBeUndefined();
    expect(reload.sessionIndex).toBeUndefined();
    expect(reload.imported).toBeUndefined();
    const api = vi.fn(async () => ({ session: ref, records: questions })) as Api;
    expect(await readTask(api, reload.restoreSessions![0]!, signal)).toMatchObject({
      statement: 'Private second task', rubric: 'edited', stored_revision: 3, turn: 1,
    });
    expect(api).toHaveBeenCalledExactlyOnceWith('/sessions/src/saved?revision=3', undefined, signal);
    expect(loadWorkspace('another')).toBeNull();
    vi.stubGlobal('sessionStorage', storage());
    const otherTab = loadWorkspace(overview.namespace)!.items[0]!.draft;
    expect(otherTab.restoreSessions![0]!.edits).toBeUndefined();
    expect(otherTab.candidate).toBeUndefined();
    expect(otherTab.benchmark?.benchmark_id).toBe('bank');
  });
});

describe('one canvas per experiment', () => {
  it('offers only new experiment IDs and synchronizes once without replacing the current draft', () => {
    const ws = reconcileOverview(null, overview);
    const original = setCanvasDraft(ws, ws.currentId!, { source, target, benchmark: bank });
    const next = { ...overview, experiments: [exp, exp] };
    const discovered = reconcileOverview(original, next, false);
    const pending = unsyncedExperiments(discovered, next);
    expect(pending).toEqual([exp]);
    expect(unsyncedExperiments(discovered, { ...next, namespace: 'other' })).toEqual([]);
    expect(discovered.items).toHaveLength(1);
    expect(renderToStaticMarkup(<ExperimentSync pending={pending} sync={vi.fn()}/>)).toContain('有 1 个实验可同步');
    const synced = reconcileOverview(discovered, next);
    expect(synced.currentId).toBe(original.currentId);
    expect(synced.items[0]!.draft).toEqual(original.items[0]!.draft);
    expect(synced.items[1]!.draft).toMatchObject({ source, target, benchmark: bank });
    expect(reconcileOverview(synced, next).items).toHaveLength(2);
    const archived = archiveCanvas(synced, synced.items[1]!.id);
    expect(unsyncedExperiments(archived, next)).toEqual([]);
    const removed = removeLocalCanvas(archived, synced.items[1]!.id);
    expect(unsyncedExperiments(removed, next)).toEqual([]);
    const fromHistory = openRunRecord(removed, exp, next);
    expect(fromHistory.items).toHaveLength(2);
    expect(fromHistory.items.find(item => item.id === fromHistory.currentId)?.draft)
      .toMatchObject({ source, target, benchmark: bank });
    expect(openRunRecord(removed, exp, { ...next, namespace: 'other' })).toBe(removed);
    expect(removed.items[0]!.draft.benchmark).toEqual(bank);
  });

  it('keeps an allocated ID through reload without accepting a rejected plan or carrying evidence consent', () => {
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    const allocated = { ...exp, status: 'draft' };
    const next = { ...overview, experiments: [allocated] };
    const original = reconcileOverview(null, overview);
    const allocatedDraft = { source, target, benchmark: bank, reservedExpId: allocated.exp_id };
    const pending = setCanvasDraft(original, original.currentId!, allocatedDraft);
    expect(saveWorkspace(pending)).toBe(true);
    const reload = reconcileOverview(loadWorkspace(overview.namespace), next, false);
    expect(reload.items[0]?.expId).toBeUndefined();
    expect(reload.items[0]?.draft.reservedExpId).toBe(allocated.exp_id);
    expect(unsyncedExperiments(reload, next)).toEqual([]);
    expect(openRunRecord(reload, allocated, next).items).toHaveLength(1);
    const edited = setCanvasDraft(reload, reload.currentId!, draft => ({ ...draft, runs: '5' }));
    expect(unsyncedExperiments(edited, next)).toEqual([allocated]);
    saveWorkspace(setCanvasDraft(original, original.currentId!, { ...allocatedDraft, evidence: ['one'] }));
    expect(loadWorkspace(overview.namespace)?.items[0]?.draft.reservedExpId).toBeUndefined();
    const changed = { ...next, experiments: [{ ...allocated, benchmark_id: 'other' }] };
    expect(unsyncedExperiments(reconcileOverview(pending, changed, false), changed)).toEqual(changed.experiments);
  });

  it('does not offer a locally allocated experiment or duplicate a card that raced with binding', () => {
    const original = reconcileOverview(null, overview);
    const next = { ...overview, experiments: [exp] };
    const ws = setCanvasDraft(original, original.currentId!, { source, target, reservedExpId: exp.exp_id });
    expect(unsyncedExperiments(ws, next)).toEqual([]);
    const raced = reconcileOverview(original, next);
    const bound = bindCanvasExperiment(raced, original.currentId!, exp);
    expect(bound.items).toHaveLength(1);
    expect(bound.items[0]!.expId).toBe(exp.exp_id);
    expect(bindCanvasExperiment(bound, original.currentId!, { ...exp, exp_id: 'another' })).toBe(bound);
    expect(bindCanvasExperiment(bound, 'removed', exp)).toBe(bound);
    expect(unsyncedExperiments(bound, next)).toEqual([]);
    expect(addCanvas(bound, bound.items[0]).items[0]!.expId).toBeUndefined();
  });
});
