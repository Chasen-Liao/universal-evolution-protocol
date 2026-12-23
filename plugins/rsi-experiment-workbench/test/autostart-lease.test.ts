import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RsiWorkbenchConfigReader } from "../src/config.js";
import { RsiStackService } from "../src/stack-service.js";

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function config(autoStart: boolean, l3Port: number, l2Port: number): RsiWorkbenchConfigReader {
  return {
    get: () => ({
      autoStart,
      driver: "codex",
      l3Port,
      l2Port,
      projectId: "default_project",
    }),
    watch: () => () => {},
  };
}

async function healthy(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/healthz`)).ok;
  } catch {
    return false;
  }
}

async function waitForHealth(port: number, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await healthy(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

describe("Penguin auto-start lease", () => {
  it("keeps an auto-started managed stack alive past the idle timeout", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "rsi-autostart-"));
    homes.push(home);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("RSI_SERVER_HOME", path.join(home, ".penguin", "rsi-server"));
    vi.stubEnv("RSI_STACK_IDLE_MS", "400");
    vi.stubEnv("RSI_RELEASE_GRACE_MS", "50");

    const l3Port = 17973;
    const service = new RsiStackService(config(true, l3Port, 17974));
    try {
      service.startInBackgroundIfNeeded();
      expect(await waitForHealth(l3Port, 20_000)).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      expect(await healthy(l3Port)).toBe(true);
    } finally {
      await service.down().catch(() => undefined);
    }
  }, 30_000);

  it("still idle-stops a managed stack when auto-start is off and no lease is held", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "rsi-autostart-off-"));
    homes.push(home);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("RSI_SERVER_HOME", path.join(home, ".penguin", "rsi-server"));
    vi.stubEnv("RSI_STACK_IDLE_MS", "800");
    vi.stubEnv("RSI_RELEASE_GRACE_MS", "50");

    const l3Port = 17983;
    const service = new RsiStackService(config(false, l3Port, 17984));
    try {
      const up = await service.up();
      expect(up.ok).toBe(true);
      expect(await waitForHealth(l3Port, 5_000)).toBe(true);
      const started = Date.now();
      while (Date.now() - started < 4_000 && (await healthy(l3Port))) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(await healthy(l3Port)).toBe(false);
    } finally {
      await service.down().catch(() => undefined);
    }
  }, 30_000);
});
