import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { it, expect, vi, onTestFinished } from 'vitest';
import { browserUrl, chooseWorkspace } from '../src/browser.js';
import type { RsiUpResult } from '../src/stack.js';

it('keeps the Console secret out of browser launch URLs and rejects mismatched handoffs before fetch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-'));
  onTestFinished(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
  const handoff_file = join(dir, 'handoff.json');
  const local = { l3_url:'http://127.0.0.1:7373', project_id:'project', source_id:'source', agent_id:null };
  const stack = { ...local, ok:true, handoff_file } as RsiUpResult;
  const token = 'not-a-ticket';
  writeFileSync(handoff_file, JSON.stringify({...local,console_token:token}), {mode:0o600});
  const ticket = 'd'.repeat(64);
  const request = vi.fn(async () => Response.json({ticket}));
  vi.stubGlobal('fetch',request);
  await expect(browserUrl({...stack,project_id:'other'})).rejects.toThrow(/match/);
  await expect(browserUrl({...stack,l3_url:'https://example.org'})).rejects.toThrow(/unavailable/);
  expect(request).not.toHaveBeenCalled();
  expect(await browserUrl(stack)).toBe(local.l3_url + '/workbench/#' + ticket);
  expect(request).toHaveBeenCalledWith(local.l3_url + '/workbench/ticket', expect.objectContaining({
    redirect:'error', headers:{ authorization:'Bearer '+token },
  }));
});

function installFakeZenity(script: string) {
  const dir = mkdtempSync(join(tmpdir(), 'picker-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const zenity = join(dir, 'zenity');
  writeFileSync(zenity, script);
  chmodSync(zenity, 0o755);
  const previous = process.env.PATH;
  process.env.PATH = dir + ':' + previous;
  onTestFinished(() => { process.env.PATH = previous; });
}

it('treats a cancelled Linux folder picker as no selection', async () => {
  if (process.platform === 'win32' || process.platform === 'darwin') return;
  installFakeZenity('#!/bin/sh\nexit 1\n');
  await expect(chooseWorkspace()).resolves.toBeUndefined();
});

it('treats a Linux folder picker cancel that only writes Gtk-Message as no selection', async () => {
  if (process.platform === 'win32' || process.platform === 'darwin') return;
  installFakeZenity('#!/bin/sh\necho "Gtk-Message: GtkDialog mapped without a transient parent. This is discouraged." >&2\nexit 1\n');
  await expect(chooseWorkspace()).resolves.toBeUndefined();
});

it('does not treat a Linux folder picker display failure as a cancel', async () => {
  if (process.platform === 'win32' || process.platform === 'darwin') return;
  installFakeZenity('#!/bin/sh\necho "(zenity): Gtk-WARNING **: Failed to open display" >&2\nexit 1\n');
  await expect(chooseWorkspace()).rejects.toThrow();
});

it('throws when the Linux folder picker command is missing', async () => {
  if (process.platform === 'win32' || process.platform === 'darwin') return;
  const dir = mkdtempSync(join(tmpdir(), 'picker-missing-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const previous = process.env.PATH;
  process.env.PATH = dir;
  try {
    await expect(chooseWorkspace()).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    process.env.PATH = previous;
  }
});
