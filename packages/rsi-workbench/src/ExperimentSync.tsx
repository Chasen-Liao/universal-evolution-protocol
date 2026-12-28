import { useEffect, useRef, useState } from 'react';
import type { Api, Experiment, Overview } from './contract';
import { SvgIcon } from './boardIcons';

// Idle workbenches have no running experiment to drive the normal overview refresh.
// Probe just the list. Only a fresh, scope-filtered overview may supply actual canvases.
export function useExperimentDiscovery(
  api: Api, overview: Overview | null, paused: boolean, refresh: () => Promise<Overview | undefined>,
) {
  const lastProbe = useRef('');
  useEffect(() => {
    if (!overview || paused || overview.session.connected === false ||
        overview.session.authorized === false || overview.session.project_interface_only) return;
    const scopes = overview.session.scopes;
    if (Array.isArray(scopes) && !scopes.includes('experiment:read')) return;
    const existing = new Map(overview.experiments.map(exp => [exp.exp_id, exp]));
    const controller = new AbortController();
    const { signal } = controller;
    let checking = false;
    const check = async () => {
      if (document.hidden || checking || signal.aborted) return;
      checking = true;
      try {
        const { experiments } = await api<{ experiments: Experiment[] }>('/experiments', undefined, signal);
        if (signal.aborted) return;
        // A source can be registered between checks. Refresh once for new IDs,
        // even if the scoped overview subsequently filters some of them out.
        const changes = experiments.flatMap(exp => {
          const prior = existing.get(exp.exp_id);
          return !prior || prior.status !== exp.status || prior.current_round !== exp.current_round
            ? [[exp.exp_id, exp.status, exp.current_round]] : [];
        });
        const key = JSON.stringify([overview.namespace, changes]);
        if (key === lastProbe.current) return;
        if (changes.length) {
          const next = await refresh();
          if (next?.namespace !== overview.namespace || next.session.degraded) return;
        }
        lastProbe.current = key;
      } catch {
        // Leave the current work intact during a transient disconnect.
      } finally {
        checking = false;
      }
    };
    const interval = window.setInterval(check, 15_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [api, overview, paused, refresh]);
}

export function ExperimentSync({ pending, sync }: { pending: Experiment[]; sync: () => void }) {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const ids = pending.map(exp => exp.exp_id);
  if (!ids.some(id => !dismissed.includes(id))) return null;
  return <aside className="experiment-sync" aria-label="同步实验">
    <SvgIcon id="refresh" size={17} />
    <span role="status">有 {ids.length} 个实验可同步</span>
    <button type="button" className="sync-now" onClick={sync}>同步到画布</button>
    <button type="button" className="tool" aria-label="暂不提醒，可从运行记录打开"
      onClick={() => setDismissed(ids)}><SvgIcon id="close" size={14} /></button>
  </aside>;
}
