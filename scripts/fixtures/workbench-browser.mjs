/** Drive headless Chrome via CDP to verify real Workbench DOM rendering, buttons, and modals. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

export function findChromeBinary() {
  return CHROME_CANDIDATES.find(bin => existsSync(bin)) ?? null;
}

export async function startWorkbenchBrowser() {
  const bin = findChromeBinary();
  if (!bin) return null;
  const profileDir = mkdtempSync(join(tmpdir(), "uep-chrome-"));
  const proc = spawn(bin, [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  let stderr = "";
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Chrome DevTools port: " + stderr)), 15000);
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", chunk => {
      stderr += chunk;
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(stderr);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    proc.once("exit", code => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}: ${stderr}`));
    });
  });

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(t => t.type === "page");
  assert(page?.webSocketDebuggerUrl, "Missing Chrome page target");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", event => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("Browser evaluation failed: " + (res.exceptionDetails.exception?.description ?? res.exceptionDetails.text));
    }
    return res.result?.value;
  }

  async function snapshot() {
    return evaluate(`(() => {
      const app = document.getElementById("app");
      const notice = document.getElementById("notice");
      const modal = document.getElementById("modal");
      const box = app?.querySelector(".summary > .box");
      return {
        busy: app?.getAttribute("aria-busy") === "true",
        currentExpId: sessionStorage.getItem("experiment") ?? "",
        connection: document.getElementById("connection")?.textContent ?? "",
        title: app?.querySelector(".context h1")?.textContent ?? "",
        decision: box?.querySelector("b")?.textContent ?? "",
        tone: box ? box.className.replace(/^box\\s*/, "").trim() : "",
        losses: Array.from(box?.querySelectorAll("p") ?? []).map(n => n.textContent),
        reasons: box?.querySelector(".path")?.textContent ?? "",
        footerLabel: app?.querySelector("footer > .small")?.textContent ?? "",
        buttons: Array.from(app?.querySelectorAll("footer > .tools button") ?? []).map(b => ({
          text: b.textContent,
          disabled: b.disabled,
        })),
        modalOpen: Boolean(modal?.open),
        modalTitle: modal?.querySelector("#dialog-title")?.textContent ?? "",
        modalButtons: Array.from(modal?.querySelectorAll(".actions button") ?? []).map(b => b.textContent),
        noticeHidden: Boolean(notice?.hidden),
        noticeText: notice?.textContent ?? "",
      };
    })()`);
  }

  async function waitIdle(predicate) {
    for (let i = 0; i < 100; i++) {
      const state = await snapshot();
      if (!state.busy && state.title && (!predicate || predicate(state))) return state;
      await delay(50);
    }
    assert.fail("Timed out waiting for Workbench DOM state: " + JSON.stringify(await snapshot()));
  }

  return {
    async open(url, expId) {
      await send("Page.navigate", { url: "about:blank" });
      await delay(30);
      await send("Page.navigate", { url });
      let state = await waitIdle();
      if (expId && (state.title !== "审阅验证结果" || state.currentExpId !== expId)) {
        const shortId = expId.slice(6, 15);
        await evaluate(`(() => {
          const hist = document.getElementById("history");
          if (!hist || hist.hidden) throw new Error("History button not visible");
          hist.click();
        })()`);
        await waitIdle(s => s.modalOpen && s.modalTitle === "当前目录的运行");
        await evaluate(`(() => {
          const rows = Array.from(document.querySelectorAll("#modal button.history"));
          const match = rows.find(r => r.textContent.includes(${JSON.stringify(shortId)})) ?? rows[0];
          if (!match) throw new Error("Experiment history row not found for " + ${JSON.stringify(shortId)});
          match.click();
        })()`);
        state = await waitIdle(s => !s.modalOpen && s.title === "审阅验证结果" && s.currentExpId === expId);
      }
      return state;
    },
    async clickFooterButton(label) {
      await evaluate(`(() => {
        const btn = Array.from(document.querySelectorAll("#app footer > .tools button")).find(b => b.textContent === ${JSON.stringify(label)});
        if (!btn) throw new Error("Footer button not found: " + ${JSON.stringify(label)});
        btn.click();
      })()`);
      return waitIdle();
    },
    async clickModalButton(label) {
      await evaluate(`(() => {
        const btn = Array.from(document.querySelectorAll("#modal .actions button")).find(b => b.textContent === ${JSON.stringify(label)});
        if (!btn) throw new Error("Modal button not found: " + ${JSON.stringify(label)});
        btn.click();
      })()`);
      return waitIdle(s => !s.modalOpen);
    },
    snapshot,
    async close() {
      try { ws.close(); } catch {}
      proc.kill("SIGKILL");
      await new Promise(resolve => proc.once("exit", resolve));
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
