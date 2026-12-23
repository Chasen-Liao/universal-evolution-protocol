// This random key lives only for the lifetime of this workbench page. The host
// stores the corresponding project grants. Neither is sent to the Console.
const projectPageKey = (() => {
  let page;
  return () => page ??= Array.from(crypto.getRandomValues(new Uint8Array(32)),
    b => b.toString(16).padStart(2, "0")).join("");
})();

function sharedRoot(host, project = false) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.replaceChildren(field("uep-style").content.cloneNode(true));
  if (project) root.append(field("project-view").content.cloneNode(true));
  else {
    const app = document.createElement("div");
    app.id = "app";
    root.append(app);
  }
  return root;
}

const projectViews = (() => {
  let selected, current, refreshing;
  const connections = new Set();
  const route = (id, action) => "/projects/" + encodeURIComponent(id) + "/" + action;
  const error = message => {
    field("project-error").hidden = !message;
    field("project-error").textContent = message;
  };

  function projectRow(project, history) {
    const id = esc(project.id);
    const open = `data-action="open-projects" data-project="${id}"`;
    const title = project.online ? project.project : "项目连接已断开";
    const runs = project.experiments ?? [];
    const subtitle = project.online
      ? [project.cwd, project.permissions?.length ? "已授权" : "只读", runs.length + " 条记录"].join(" · ")
      : "请在原目录重新获取接入码。";
    return `<div class="uep-project">
      <div class="between"><div><h3>${esc(title)}</h3><p>${esc(subtitle)}</p></div>
        ${project.online ? `<button class="btn" ${open}>进入项目</button>` : ""}
        ${history ? "" : `<button class="flat" data-action="disconnect-project" data-project="${id}">断开</button>`}
      </div>
      ${history ? runs.map(e => `<div class="between">
        <div><b>${esc(e.path || e.skill_name)}</b><p>${esc([e.benchmark_id, e.exp_id, e.status].join(" · "))}</p></div>
        <button class="btn" ${open} data-experiment="${esc(e.exp_id)}">查看报告</button></div>`).join("") : ""}
    </div>`;
  }

  async function list(history = false) {
    const host = field(history ? "project-history" : "project-list");
    if (!host?.isConnected || (history && (field("page").hidden || field("page").dataset.renderedView !== "history"))) return;
    try {
      const { projects } = await (refreshing ??= api("/projects").finally(() => { refreshing = null; }));
      if (!host.isConnected) return;
      const html = projects.map(p => projectRow(p, history)).join("") ||
        (history ? '<p class="muted">接入项目后，这里将同步显示当前目录的运行记录。</p>' : "");
      if (host.innerHTML !== html) host.innerHTML = html;
    } catch (err) {
      host.textContent = err.message;
    }
  }

  const drivers = { codex: "Codex", claude_code: "Claude Code", opencode: "OpenCode" };
  let choosing = false;

  async function workspaces(signal, added = []) {
    const hint = field("workspace-hint");
    const list = field("workspace-list");
    const picker = field("choose-workspace");
    list.replaceChildren();
    picker.hidden = true;
    hint.textContent = "正在读取已授权的项目…";
    try {
      const result = await api("/workspaces", { signal });
      if (signal.aborted) return;
      picker.hidden = !result.picker;
      const groups = new Map();
      for (const item of result.workspaces) {
        if (!groups.has(item.tree)) groups.set(item.tree, []);
        groups.get(item.tree).push(item);
      }
      hint.textContent = !result.local ? "请先在连接设置中切换到本机 RSI，或使用下方的接入码。"
        : groups.size ? "选择项目下的来源，查看它的 Skill 和会话。"
        : result.picker ? "选择项目目录即可查看已有的 Skill，无需历史会话。"
        : "暂无已授权的项目。请从本机工作台启动器选择目录。";
      const rows = [...groups.values()];
      const recent = row => row.some(item => added.includes(item.id));
      rows.sort((a, b) => Number(recent(b)) - Number(recent(a)));
      list.innerHTML = rows.map(row => {
        const { name, tree } = row[0];
        const duplicate = rows.some(other => other !== row && other[0].name === name);
        const buttons = row.map(({ id, driver }) => {
          const active = state?.selection?.selected_source_id === id;
          const suffix = row.filter(item => item.driver === driver).length > 1 ? ` · ${esc(id.slice(-6))}` : "";
          return `<button type="button" class="btn" data-workspace="${esc(id)}" aria-pressed="${active}">${esc(drivers[driver])}${suffix}${active ? " · 当前" : ""}</button>`;
        });
        return `<div class="uep-project"><div class="between"><h3>${esc(name)}${duplicate ? ` · ${esc(tree.slice(-6))}` : ""}</h3>${recent(row) ? '<span class="muted">已选择</span>' : ""}</div><div class="row">${buttons.join("")}</div></div>`;
      }).join("");
      if (added.length && !rows.some(recent)) error("未找到新项目的来源，请检查本机连接后重试。");
    } catch (err) {
      if (!signal.aborted) {
        hint.textContent = err.message;
        picker.hidden = !embedded;
      }
    }
  }

  async function choose() {
    if (choosing || !current) return;
    const { signal } = current;
    const picker = field("choose-workspace");
    choosing = picker.disabled = true;
    picker.textContent = "正在选择并连接项目…";
    error("");
    try {
      const result = await api("/workspaces/choose", { body: {} });
      if (!signal.aborted && !result.cancelled) await workspaces(signal, result.sources);
    } catch (err) {
      if (!signal.aborted) error(err.message);
    } finally {
      choosing = picker.disabled = false;
      picker.textContent = "＋ 选择本机项目目录";
    }
  }

  function clear() {
    current?.abort();
    current = selected = null;
    field("project-host").shadowRoot?.replaceChildren();
    field("project-code").value = "";
    error("");
  }

  async function open(id, initialId) {
    const dialog = field("project-dialog");
    if (field("agent-onboard-dialog").open) field("agent-onboard-dialog").close();
    clear();
    field("project-picker").hidden = !!id;
    const host = field("project-host");
    host.hidden = field("project-back").hidden = !id;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    current = new AbortController();
    const { signal } = current;
    if (!id) {
      field("project-legacy").open = false;
      return Promise.all([list(), workspaces(signal)]);
    }
    selected = id;
    const root = sharedRoot(host, true);
    try {
      if (!globalThis.UEPWorkbench) await import("./uep.js");
      if (!signal.aborted) await globalThis.UEPWorkbench({
        root, signal, initialId,
        request: (action, body) => api(route(id, action), { body, signal }),
      });
    } catch (err) {
      if (!signal.aborted) error(err.message);
    }
  }

  async function disconnect(id) {
    try {
      await api(route(id, "disconnect"), { body: {} });
    } catch (err) {
      if (err.status !== 401) return error(err.message);
    }
    connections.delete(id);
    if (id === selected) return open();
    await list();
  }

  function setup() {
    const dialog = field("project-dialog");
    if (!dialog) return;
    dialog.addEventListener("close", () => {
      clear();
      void list(true);
    });
    field("project-back").onclick = () => open();
    field("choose-workspace").onclick = choose;
    field("workspace-list").onclick = async ev => {
      const button = ev.target.closest("button[data-workspace]");
      if (!button || actionPending || choosing || !current) return;
      const { signal } = current;
      const id = button.dataset.workspace;
      selectedSessionKeys.clear();
      selectedTraceTurns.clear();
      sessionsSkillFilter = "";
      await canvasView.selectWorkspace(id);
      if (signal.aborted) return;
      if (state?.selection?.selected_source_id === id && state.session) dialog.close();
      else error("未能连接所选来源，请检查本机服务后重试。");
    };
    const bin = "plugins/node_modules/@penguinharness/rsi-experiment-workbench/dist/uep-rsi.js";
    const command = navigator.platform?.startsWith("Win")
      ? 'node "$(if ($env:PENGUIN_HOME) { $env:PENGUIN_HOME } else { "$HOME/.penguin/data" })/' + bin + '" project open --penguin'
      : 'node "${PENGUIN_HOME:-$HOME/.penguin/data}/' + bin + '" project open --penguin';
    field("project-command").textContent = command;
    field("copy-project").onclick = () => copyText(command);
    const form = field("project-connect");
    form.onsubmit = async ev => {
      ev.preventDefault();
      const submit = form.querySelector("[type=submit]");
      if (submit.disabled) return;
      const input = field("project-code");
      const code = input.value.trim();
      input.value = "";
      error("");
      submit.disabled = true;
      try {
        const { id } = await api("/projects/connect", { body: { code } });
        connections.add(id);
        if (dialog.open && !selected) await open(id);
        else await list(true);
      } catch (err) {
        if (dialog.open) error(err.message);
      } finally { submit.disabled = false; }
    };
    window.addEventListener("pagehide", e => {
      if (e.persisted) return;
      current?.abort();
      for (const id of connections) {
        void api(route(id, "disconnect"), { body: {}, keepalive: true }).catch(() => {});
      }
    });
  }

  function sync() {
    if (!connections.size || selected || document.hidden) return;
    if (field("project-dialog")?.open) void list();
    else if (!field("page").hidden && field("page").dataset.renderedView === "history") void list(true);
  }
  return { setup, open, disconnect, list, sync };
})();
