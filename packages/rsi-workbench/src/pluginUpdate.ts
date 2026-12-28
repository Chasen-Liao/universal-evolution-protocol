import { navigateHost, parseWorkbenchMount, type HostFetch, type WindowLike } from './penguinDispatch.js';

const plugin = 'rsi-experiment-workbench';
const packageName = '@penguinharness/' + plugin;
const workbench = 'rsi-experiment';
const versionPath = '/rsi-workbench/version';

/** Only the frame mount identifies the owner. A chat or an RSI source can belong to another Agent. */
export function pluginTarget(win: WindowLike | undefined = globalThis.window) {
  try {
    if (!win?.parent || win.parent === win || !win.location.origin || win.location.origin === 'null' ||
        win.parent.location.origin !== win.location.origin) return;
    const url = new URL(win.location.href);
    const { apiBase, projectId, agentId } = parseWorkbenchMount(url.pathname, workbench);
    const machine = apiBase?.match(/^\/server\/([\w-]+)\/api$/)?.[1];
    if (!apiBase || (!machine && apiBase !== '/api') || !projectId || !agentId ||
        [agentId, projectId].some(id => id === '.' || id === '..' || /[\\/\x00-\x1f]/.test(id)) ||
        !url.pathname.startsWith(apiBase + '/projects/')) return;
    const activeProject = win.document?.documentElement?.getAttribute('data-project-id');
    if (activeProject && activeProject !== projectId) return;
    const query = new URLSearchParams({ tab: 'plugins', plugin });
    if (machine) query.set('machine', machine);
    const to = `/agents/${encodeURIComponent(agentId)}?${query}` as const;
    return { projectId, agentId, apiBase, machine, to, rev: url.searchParams.get('rev') };
  } catch {
    return;
  }
}

type Target = NonNullable<ReturnType<typeof pluginTarget>>;

type Row = Record<string, unknown>;
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];
}

async function readHost(url: string, request: HostFetch, signal: AbortSignal): Promise<Row | null> {
  try {
    const response = await request(url, {
      method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
    });
    // v0.3.3 has the stack route but no version route. Keep that distinct from a failed read.
    if (response.status === 404 && url.endsWith(versionPath)) return {};
    if (!response.ok) return null;
    const value = await response.json();
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export async function openPlugin(target: Target, win: WindowLike = window, request: HostFetch = fetch) {
  try {
    if (!win.parent || pluginTarget(win)?.to !== target.to) return false;
    // Penguin's full-screen /app route lives outside its project selector. On return
    // the shell restores the last project, or the first accessible one on a fresh profile.
    if (new URL(win.parent.location.href).pathname.startsWith('/app/')) {
      const remembered = win.parent.localStorage?.getItem('penguin.lastProjectId');
      const selected = remembered ?? rows((await readHost('/api/projects', request, AbortSignal.timeout(4000)))?.projects)[0]?.projectId;
      if (selected !== target.projectId) return false;
    }
    const current = pluginTarget(win);
    return current?.projectId === target.projectId && current.to === target.to && navigateHost(current.to, win);
  } catch {
    return false;
  }
}

function version(value: unknown) {
  return typeof value === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value) ? value : undefined;
}

// Receipts use component dates. Only Penguin decides the direction of an update.
function sameComponent(part: Row, copy: Row | undefined) {
  const normalize = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})\./, '$1.$2.$3.');
  return typeof part.version === 'string' && part.version.length > 0 && typeof copy?.version === 'string' &&
    normalize(part.version) === normalize(copy.version);
}

export interface PluginCheck {
  hasUpdate: boolean;
  pending: boolean;
  packageLabel: string;
  packageHint?: string;
  agentLabel?: string;
  pageHint?: string;
  serviceHint?: string;
  verifiedLocalUrl?: string;
}

function localService(service: Row | undefined, address: unknown) {
  return service?.healthy === true && typeof service.pid === 'number' && Number.isSafeInteger(service.pid) &&
    service.pid > 0 && typeof service.port === 'number' && Number.isInteger(service.port) &&
    service.port > 0 && service.port <= 65535 && address === `http://127.0.0.1:${service.port}`;
}

function serviceWarning(status: Row, address: string, loaded: string) {
  if (status.l3_url !== address) return '无法核对当前连接的本机服务。';
  const l3 = status.l3 as Row | undefined;
  const l2 = status.l2 as Row | undefined;
  if (!l3?.healthy && !l2?.healthy) return '本地 RSI 服务未就绪。检查更新不会启动服务。';
  if ((status.handoff as Row)?.valid !== true || !localService(l3, address)) return '无法确认当前本机服务的归属。';
  const server = version(l3?.version);
  const adapterReady = localService(l2, status.l2_url);
  const adapter = adapterReady ? version(l2?.version) : undefined;
  if ((server && server !== loaded) || (adapter && adapter !== loaded)) {
    return [server && `服务端 v${server}`, adapter && `适配器 v${adapter}`].filter(Boolean).join(' · ') +
      '。请等实验结束后重启本地 RSI 栈。';
  }
  if (status.workbench_notice) return '无法确认本机工作台脚本与插件一致。请等实验结束后重启本地 RSI 栈。';
  if (!adapterReady) return '本机适配器尚未就绪。';
  if (!server || !adapter) return '部分服务未报告版本。若刚更新插件，请等实验结束后重启本地 RSI 栈。';
}

/** Read the same decisions as Penguin's Plugins tab. All writes and confirmations stay in the host. */
export async function checkPlugin(
  target: Target,
  options: { signal: AbortSignal; details: boolean; localUrl?: string; request?: HostFetch },
): Promise<PluginCheck> {
  const { apiBase, projectId, agentId, machine, rev } = target;
  const project = '/projects/' + encodeURIComponent(projectId);
  const agent = project + '/agents/' + encodeURIComponent(agentId);
  const { details, localUrl, request = fetch } = options;
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(8000)]);
  const read = (path: string) => readHost(apiBase + path, request, signal);

  const [registry, agents, library, receipts, deployment, page, status, me] = await Promise.all([
    read('/plugins/registry'),
    read(project + '/agents'),
    details ? read('/plugins') : null,
    details ? read(agent + '/plugins') : null,
    details ? read(project + '/plugins/installed') : null,
    details ? read(agent + '/workbenches?id=' + workbench) : null,
    details ? read(localUrl ? '/rsi-workbench/stack/status' : versionPath) : null,
    details && !machine ? read('/me') : null,
  ]);
  const entry = rows(registry?.plugins).find(row => row.name === packageName);
  const local = entry?.localInstall as Row | undefined;
  const candidate = version(entry?.version);
  const installed = rows(deployment?.plugins).find(row => row.specifier === packageName);
  const item = rows(library?.groups).flatMap(group => rows(group.plugins)).find(row => row.package === packageName);
  const current = version(item?.version) ?? version(local?.version);
  const linked = installed?.linked === true;
  const pending = Array.isArray(registry?.pending) && registry.pending.length > 0;
  const failed = !Array.isArray(registry?.plugins) || (Array.isArray(registry?.failures) && registry.failures.length > 0);
  const available = !linked && !!candidate && candidate !== current && local?.updateAvailable === true;
  const owner = rows(agents?.agents).find(row => row.agentId === agentId);
  const behind = rows(owner?.pluginUpdates).some(row => row.name === plugin);
  const ahead = rows(owner?.pluginsAhead).some(row => row.name === plugin);
  const label = current ? `v${current}` : '版本未知';
  const result: PluginCheck = {
    hasUpdate: available || behind,
    pending,
    packageLabel: available ? `${label} → v${candidate}` : label,
  };
  if (!details) return result;

  if (linked) result.packageHint = '开发链接，由本地目录提供。';
  else if (available) result.packageHint = machine ? '请在工作台所在机器的 Penguin 中更新服务端插件包。'
    : (me?.user as Row)?.isAdmin === true ? '服务端插件包由本机各项目共享，加载时可能中断任务。'
    : '服务端插件包需要本机管理员更新。';
  else if (pending) result.packageHint = 'Penguin 插件索引尚未就绪，稍后可重新检查。';
  else if (failed) result.packageHint = '插件索引暂不可用，稍后可重新检查。';
  // Side-loaded packages appear in the registry too, as builtin rows without a release channel.
  else if (!entry || (entry.listedBy === 'builtin' && !rows(entry.channels).length)) {
    result.packageHint = '当前索引未收录 UEP，无法判断是否有新版。';
  } else if (candidate && local?.updateAvailable === false && candidate === current) result.packageHint = '与 Penguin 插件索引版本一致。';
  else result.packageHint = 'Penguin 暂未提供可用的插件包更新。';

  const expected = rows(item?.workbenches).find(row => row.name === workbench);
  const receipt = rows(receipts?.workbenches).find(row => row.name === workbench && row.plugin === plugin);
  const skills = rows(receipts?.skills);
  const parts = rows(item?.skills).map(part => ({ part, copy: skills.find(skill => skill.name === part.name) }));
  if (behind) result.agentLabel = '有更新，确认后将覆盖工作台和随附 Skill 的本地修改。';
  else if (ahead) result.agentLabel = '副本比插件库新，请保留本地修改，避免降级。';
  else if (!expected || !Array.isArray(item?.skills) || !Array.isArray(receipts?.skills) ||
      !Array.isArray(receipts?.workbenches) || !Array.isArray(owner?.pluginUpdates)) {
    result.agentLabel = '暂时无法核对副本。';
  } else if (!receipt || parts.some(({ copy }) => !copy)) {
    result.agentLabel = '工作台或随附 Skill 缺失，请在插件详情中核对。';
    result.hasUpdate = true;
  } else if (!sameComponent(expected, receipt) || parts.some(({ part, copy }) => !sameComponent(part, copy))) {
    result.agentLabel = '副本版本与插件库记录不一致，请在插件详情中核对。';
  } else result.agentLabel = '工作台和随附 Skill 与插件库版本一致。';

  const running = rows(page?.workbenches).find(row => row.id === workbench);
  if (page?.enabled === false || running?.enabled === false) result.pageHint = '工作台已停用，请在 Penguin 中检查工作台设置。';
  else if (running?.error) result.pageHint = '工作台加载失败，请在 Penguin 中检查工作台状态。';
  else if (!rev || typeof running?.uiRev !== 'string' || !running.uiRev) result.pageHint = '暂时无法核对当前标签页的版本。';
  else if (running.uiRev !== rev) {
    result.pageHint = '当前标签页仍是旧界面。请保留草稿，关闭后重新打开工作台。';
  }
  const module = rows(receipts?.modules).find(row => row.package === packageName);
  // Even "running" can be the previous module after the server package was replaced.
  const loaded = version(status?.plugin_version);
  if (module?.state === 'restart') result.serviceHint = '请等任务结束后重启 Penguin，加载已安装的插件。';
  else if ((module && module.state !== 'running') || installed?.active === false) {
    result.serviceHint = '服务端插件未正常加载，请在 Penguin 中检查插件状态。';
  } else if (!status) {
    result.serviceHint = '暂时无法读取 Penguin 插件状态，请稍后重新检查。';
  } else if (!loaded) {
    result.serviceHint = '无法核对 Penguin 已加载的插件版本。若刚更新，请等任务结束后重启 Penguin，再检查版本。';
  } else if (!current) {
    result.serviceHint = '无法核对已安装的插件版本。';
  } else if (loaded !== current) {
    result.serviceHint = `Penguin 仍在使用插件 v${loaded}。请等任务结束后重启 Penguin，再检查版本。`;
  } else if (localUrl) {
    const warning = serviceWarning(status, localUrl, loaded);
    result.serviceHint = warning ?? `本机服务端和适配器均在运行 v${current}。`;
    if (!warning) result.verifiedLocalUrl = localUrl;
  } else result.serviceHint = `Penguin 已加载插件 v${loaded}。`;
  return result;
}
