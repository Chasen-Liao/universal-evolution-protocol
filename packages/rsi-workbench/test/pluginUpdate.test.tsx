import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { HostFetch, WindowLike } from '../src/penguinDispatch';
import { checkPlugin, openPlugin, pluginTarget } from '../src/pluginUpdate';
import { PluginUpdates } from '../src/PluginUpdates';

const origin = 'https://penguin.example';
const project = '/projects/team';
const agent = project + '/agents/owner';
const page = agent + '/workbenches?id=rsi-experiment';
const mount = agent + '/workbenches/rsi-experiment/ui/index.html?rev=ui1';
const name = 'rsi-experiment-workbench';
const specifier = '@penguinharness/' + name;
const localUrl = 'http://127.0.0.1:7373';

function frame(path = '/api' + mount) {
  return {
    location: { origin, href: origin + path },
    document: { documentElement: { getAttribute: () => 'team' } },
    parent: { location: { origin, href: origin + '/chat/different-agent' }, postMessage: vi.fn() },
  } satisfies WindowLike;
}

const target = pluginTarget(frame())!;
const workbench = { name: 'rsi-experiment', version: '2026.12.27.9' };
const skill = { name: 'rsi-workbench', version: '2026.12.27.1' };
const entry = {
  name: specifier, version: '0.3.3', channels: [{ kind: 'github' }],
  localInstall: { version: '0.3.3', updateAvailable: false, libraryOnly: false },
};
const update = { ...entry, version: '0.3.4', localInstall: { ...entry.localInstall, updateAvailable: true } };
const owner = { agentId: 'owner', pluginUpdates: [], pluginsAhead: [] };
const receipts = {
  workbenches: [{ ...workbench, plugin: name, pluginVersion: '0.3.2' }],
  skills: [{ ...skill, pluginVersion: '0.3.2' }],
  modules: [{ package: specifier, state: 'running' }],
};
const status = {
  plugin_version: '0.3.3', handoff: { valid: true }, l3_url: localUrl, l2_url: 'http://127.0.0.1:7474',
  l3: { healthy: true, pid: 17, port: 7373, version: '0.3.3' },
  l2: { healthy: true, pid: 18, port: 7474, version: '0.3.3' },
};

function inspect(overrides: Record<string, unknown> = {}, options = { details: true, target, localUrl: '' }) {
  const data: Record<string, unknown> = {
    '/plugins/registry': { plugins: [entry], failures: [], pending: [] },
    [project + '/agents']: { agents: [owner] },
    '/plugins': { groups: [{ plugins: [
      { name, package: specifier, version: '0.3.3', workbenches: [workbench], skills: [skill] },
    ] }] },
    [agent + '/plugins']: receipts,
    [project + '/plugins/installed']: { plugins: [{ specifier, active: true }] },
    [page]: { enabled: true, workbenches: [{ id: workbench.name, version: '1.0.0', uiRev: 'ui1' }] },
    '/rsi-workbench/stack/status': status,
    '/rsi-workbench/version': { plugin_version: '0.3.3' },
    '/me': { user: { isAdmin: true } },
    ...overrides,
  };
  const request = vi.fn<HostFetch>(async url => {
    const body = data[url.slice(options.target.apiBase.length)];
    if (body instanceof Error) throw body;
    if (body instanceof Response) return body;
    return body ? Response.json(body) : new Response(null, { status: 403 });
  });
  const signal = new AbortController().signal;
  const check = checkPlugin(options.target, { ...options, signal, request });
  return { request, check };
}

describe('native Penguin plugin updates', () => {
  it('opens the mounted Agent plugin by short name, retaining its machine and ignoring the chat', async () => {
    const win = frame('/server/mac-1/api' + mount.replace('owner', 'a%2Bb') + '&machine=wrong');
    const remote = pluginTarget(win)!;
    expect(remote).toMatchObject({ projectId: 'team', agentId: 'a+b', apiBase: '/server/mac-1/api' });
    expect(await openPlugin(remote, win)).toBe(true);
    expect(win.parent.postMessage).toHaveBeenCalledWith({
      type: 'penguin:navigate', to: '/agents/a%2Bb?tab=plugins&plugin=rsi-experiment-workbench&machine=mac-1',
    }, origin);
    win.document.documentElement.getAttribute = () => 'changed';
    expect(await openPlugin(remote, win)).toBe(false);
    expect(win.parent.postMessage).toHaveBeenCalledTimes(1);
  });

  it('never sends a full-screen workbench to a same-named Agent in a different project', async () => {
    const win = frame();
    win.parent.location.href = origin + '/app/team/owner/rsi-experiment';
    const request = vi.fn<HostFetch>(async () => Response.json({ projects: [{ projectId: 'other' }] }));
    const saved = (id: string) => ({ ...win, parent: { ...win.parent, localStorage: { getItem: () => id } } });
    expect(await openPlugin(target, saved('other'), request)).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(await openPlugin(target, win, request)).toBe(false);
    expect(request).toHaveBeenCalledWith('/api/projects', expect.objectContaining({ method: 'GET' }));
    expect(win.parent.postMessage).not.toHaveBeenCalled();
    expect(await openPlugin(target, saved('team'), request)).toBe(true);
    expect(win.parent.postMessage).toHaveBeenCalledTimes(1);
  });

  it('declines ambiguous mounts and foreign parents before making any calls', () => {
    for (const path of [mount, '/prefix/api' + mount, '/api' + mount.replace('owner', '%2F'),
      '/api' + mount.replace('rsi-experiment', 'another'), '/api' + mount.replace('team', 'other')]) {
      expect(pluginTarget(frame(path)), path).toBeUndefined();
    }
    const win = frame();
    win.parent.location.origin = 'https://other.example';
    expect(pluginTarget(win)).toBeUndefined();
    expect(pluginTarget({ location: win.location })).toBeUndefined();
    expect(win.parent.postMessage).not.toHaveBeenCalled();
  });

  it('limits the initial read to Penguin’s decisions, scoped to this Agent and package', async () => {
    const { check, request } = inspect({
      '/plugins/registry': { plugins: [{ ...update, name: '@penguinharness/rsi-workbench' }, entry] },
      [project + '/agents']: { agents: [{ agentId: 'other', pluginUpdates: [{ name }] }, owner] },
    }, { target, details: false, localUrl });
    expect((await check).hasUpdate).toBe(false);
    expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/plugins/registry', '/api/projects/team/agents']);
  });

  it('respects native package updates, permissions, machine scoping and linked development packages', async () => {
    const available = { '/plugins/registry': { plugins: [update] } };
    const admin = inspect(available);
    expect(await admin.check).toMatchObject({
      hasUpdate: true, packageLabel: 'v0.3.3 → v0.3.4', packageHint: expect.stringContaining('共享'),
    });
    expect(admin.request.mock.calls.some(([url]) => url.includes('stack/'))).toBe(false);
    const member = await inspect({ ...available, '/me': { user: { isAdmin: false } } }).check;
    expect(member.packageHint).toContain('管理员');
    const remote = inspect(available, { target: pluginTarget(frame('/server/mac-1/api' + mount))!, details: true, localUrl: '' });
    expect((await remote.check).packageHint).toContain('所在机器');
    for (const [url, init] of remote.request.mock.calls) {
      expect(url).toMatch(/^\/server\/mac-1\/api\//);
      expect(url).not.toContain('/me');
      expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
      expect(init?.body).toBeUndefined();
      expect(init?.headers).toBeUndefined();
    }
    const linked = await inspect({ ...available, [project + '/plugins/installed']: { plugins: [{ specifier, linked: true }] } }).check;
    expect(linked).toMatchObject({ hasUpdate: false, packageHint: expect.stringContaining('开发链接') });
  });

  it('does not confuse a manual installation, a pending index or a failed source with an up-to-date release', async () => {
    for (const [registry, expected] of [
      [{ plugins: [{ ...entry, listedBy: 'builtin', channels: [] }] }, '索引未收录'],
      [{ plugins: [], pending: ['source'] }, '索引'],
      [{ plugins: [entry], failures: [{ error: 'private' }] }, '暂不可用'],
      [new Error('private'), '暂不可用'],
      [null, '暂不可用'],
    ] as const) {
      const check = await inspect({ '/plugins/registry': registry }).check;
      expect(check.packageHint).toContain(expected);
      expect(check.packageHint).not.toContain('private');
      expect(check.hasUpdate).toBe(false);
    }
  });

  it('separates the package, Agent component versions, and loaded page revision', async () => {
    // Server-only release: the receipts can still name an earlier package.
    const current = await inspect().check;
    expect(current.hasUpdate).toBe(false);
    expect(current.agentLabel).toContain('版本一致');
    expect(current.pageHint).toBeUndefined();
    const old = await inspect({
      [project + '/agents']: { agents: [{ ...owner, pluginUpdates: [{ name }] }] },
      [page]: { workbenches: [{ id: workbench.name, uiRev: 'ui2' }] },
    }).check;
    expect(old).toMatchObject({ hasUpdate: true, packageLabel: 'v0.3.3' });
    expect(old.agentLabel).toContain('覆盖');
    expect(old.pageHint).toContain('旧界面');
    const ahead = await inspect({ [project + '/agents']: { agents: [{ ...owner, pluginsAhead: [{ name }] }] } }).check;
    expect(ahead.agentLabel).toContain('避免降级');
    expect(ahead.hasUpdate).toBe(false);
    const missing = await inspect({ [agent + '/plugins']: { ...receipts, skills: [] } }).check;
    expect(missing.agentLabel).toContain('缺失');
    expect(missing.hasUpdate).toBe(true);
  });

  it('does not claim success when component evidence conflicts, is unavailable or cannot load', async () => {
    for (const body of [null, {}, { ...receipts, skills: [{ ...skill, version: '2026.12.22.1' }] }]) {
      const check = await inspect({ [agent + '/plugins']: body, [page]: null }).check;
      expect(check.agentLabel).toContain('核对');
      expect(check.pageHint).toContain('核对');
      expect(check.hasUpdate).toBe(false);
    }
    const disabled = await inspect({ [page]: { enabled: false, workbenches: [] } }).check;
    expect(disabled.pageHint).toContain('停用');
    const failed = await inspect({ [page]: { workbenches: [{ id: workbench.name, error: 'private' }] } }).check;
    expect(failed.pageHint).toContain('加载失败');
    expect(failed.pageHint).not.toContain('private');
  });

  it('checks the loaded module and owned local processes without starting or interrupting services', async () => {
    const options = { details: true, target, localUrl };
    const { check, request } = inspect({}, options);
    expect((await check).serviceHint).toContain('均在运行 v0.3.3');
    expect((await check).verifiedLocalUrl).toBe(localUrl);
    expect(request.mock.calls.every(([url, init]) => url.startsWith('/api/') && init?.method === 'GET')).toBe(true);
    const restart = await inspect({ [agent + '/plugins']: {
      ...receipts, modules: [{ package: specifier, state: 'restart' }],
    } }, options).check;
    expect(restart.serviceHint).toContain('重启 Penguin');
    for (const [change, expected] of [
      [{ plugin_version: '0.3.2' }, '重启 Penguin'],
      [{ plugin_version: undefined, l2: { ...status.l2, version: undefined } }, '重启 Penguin'],
      [{ l3_url: 'http://127.0.0.1:9999' }, '无法核对'],
      [{ handoff: { valid: false } }, '归属'],
      [{ l3: { ...status.l3, pid: -1 } }, '归属'],
      [{ l2: { ...status.l2, version: '0.3.2' } }, '重启本地 RSI 栈'],
      [{ l3: { ...status.l3, version: undefined } }, '未报告版本'],
      [{ workbench_notice: 'private' }, '工作台'],
    ] as const) {
      const result = await inspect({ '/rsi-workbench/stack/status': { ...status, ...change } }, options).check;
      expect(result.verifiedLocalUrl).toBeUndefined();
      expect(result.serviceHint).toContain(expected);
      expect(result.serviceHint).not.toContain('private');
    }
  });

  it('detects a legacy module even if Penguin reports it running, without probing an unrelated stack', async () => {
    for (const version of [new Response(null, { status: 404 }), { plugin_version: '0.3.2' }]) {
      const { request, check } = inspect({ '/rsi-workbench/version': version });
      expect((await check).serviceHint).toContain('重启 Penguin');
      expect(request.mock.calls.some(([url]) => url.includes('/stack/'))).toBe(false);
    }
    const forbidden = await inspect({ '/rsi-workbench/version': null }).check;
    expect(forbidden.serviceHint).toContain('重新检查');
    expect(forbidden.serviceHint).not.toContain('重启');
  });

  it('offers read-only guidance outside Penguin and blocks leaving during an experiment', async () => {
    const check = await inspect({ '/plugins/registry': { plugins: [update] } }).check;
    const updates = { target, check, host: 'penguin' as const, checking: false, refresh: vi.fn() };
    const busy = renderToStaticMarkup(<PluginUpdates updates={updates} busy />);
    expect(busy).toMatch(/disabled=""[^>]*>在 Penguin 中查看更新/);
    expect(busy).toContain('实验正在运行');
    const browser = renderToStaticMarkup(<PluginUpdates updates={{ ...updates, host: 'browser', target: undefined }} busy={false} />);
    expect(browser).toContain('独立安装');
    expect(browser).not.toContain('<button');
  });
});
