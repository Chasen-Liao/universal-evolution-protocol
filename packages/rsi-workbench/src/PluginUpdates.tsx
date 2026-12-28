import { useEffect, useReducer, useRef, useState } from 'react';
import { checkPlugin, openPlugin, pluginTarget, type PluginCheck } from './pluginUpdate.js';

export function usePluginUpdates(host: 'penguin' | 'browser', open: boolean, session?: Record<string, unknown>) {
  const [last, setLast] = useState<{ scope: string; check: PluginCheck }>();
  const [checking, setChecking] = useState(false);
  const [attempt, refresh] = useReducer(value => value + 1, 0);
  const target = host === 'penguin' ? pluginTarget() : undefined;
  const scope = target && JSON.stringify([target.projectId, target.to, target.rev]);
  const check = last && last.scope === scope ? last.check : undefined;
  const completed = useRef<{ scope: string; attempt: number }>(undefined);
  const localUrl = open && session?.source === 'local_handoff' && typeof session.l3_url === 'string'
    ? session.l3_url : undefined;

  useEffect(() => {
    if (!scope || !target) return;
    // Closing settings keeps the more precise result, including missing Agent components.
    if (!open && completed.current?.scope === scope && completed.current.attempt === attempt) {
      setChecking(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    const load = async (retries: number) => {
      setChecking(true);
      const result = await checkPlugin(target, { details: open, localUrl, signal });
      if (signal.aborted) return;
      completed.current = { scope, attempt };
      setLast({ scope, check: result });
      setChecking(false);
      // The first registry response can contain only bundled plugins while sources load.
      if (result.pending && retries > 0) timer = window.setTimeout(() => void load(retries - 1), 3000);
    };
    void load(2);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [scope, open, localUrl, attempt]);

  useEffect(() => {
    if (!target) return;
    let timer: number | undefined;
    const changed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (event.type === 'penguin:workbench-updated') {
        if (detail?.projectId !== target.projectId || detail.agentId !== target.agentId ||
            (detail.machineId ?? undefined) !== target.machine) return;
      } else if (detail !== target.projectId) return;
      // A reload can announce every workbench on this Agent in quick succession.
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 120);
    };
    const resume = () => { if (!document.hidden) refresh(); };
    const parent = window.parent;
    parent.addEventListener('penguin-server-plugins-changed', changed);
    parent.addEventListener('penguin:workbench-updated', changed);
    document.addEventListener('visibilitychange', resume);
    if (open) window.addEventListener('focus', resume);
    return () => {
      window.clearTimeout(timer);
      parent.removeEventListener('penguin-server-plugins-changed', changed);
      parent.removeEventListener('penguin:workbench-updated', changed);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
    };
  }, [scope, open]);

  return { host, target, check, checking, refresh };
}

export function PluginUpdates({ updates, busy }: {
  updates: ReturnType<typeof usePluginUpdates>;
  busy: boolean;
}) {
  const { host, target, check, checking, refresh } = updates;
  const [unavailable, setUnavailable] = useState(false);
  return (
    <section className="modal-section plugin-updates" aria-labelledby="plugin-heading">
      <div className="between">
        <h4 id="plugin-heading">插件与更新</h4>
        {target && <button type="button" className="top-btn" onClick={refresh} disabled={checking}>
          {checking ? '检查中…' : '检查更新'}
        </button>}
      </div>
      {!target ? (
        <p>{host === 'browser' ? '浏览器页面不能更新插件。' : '无法确认当前 Penguin 工作台的归属。'}
          请在 Penguin 的「智能体 → 插件」中选择当前 Agent 的「UEP工作台」。独立安装请使用原安装方式更新。
        </p>
      ) : (
        <div className="plugin-details">
          <div role="status">
            <div className="between"><strong>UEP 工作台</strong><strong>{check?.packageLabel ?? '正在核对版本…'}</strong></div>
            {check?.packageHint && <p>{check.packageHint}</p>}
            {check?.agentLabel && <p>Agent · {target.agentId}　{check.agentLabel}</p>}
            {check?.pageHint && <p className="plugin-warning">{check.pageHint}</p>}
            {check?.serviceHint && <p>{check.serviceHint}</p>}
          </div>
          <div className="plugin-actions">
            <p>{busy ? '实验正在运行，请等实验结束后再更新。' : '离开前请保留草稿，更新前请备份本地修改。'}</p>
            <button type="button" className={check?.hasUpdate ? 'primary' : 'top-btn'}
              disabled={busy} onClick={async () => setUnavailable(!await openPlugin(target))}>
              {check?.hasUpdate ? '在 Penguin 中查看更新' : '查看插件详情'}
            </button>
          </div>
          {unavailable && <p role="alert">无法直接打开。请在 Penguin 中切换到项目 {target.projectId}，再从 {target.agentId} 的「插件」打开 UEP工作台。</p>}
        </div>
      )}
    </section>
  );
}
