import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { it, expect, vi, onTestFinished } from 'vitest';
import { browserUrl } from '../src/browser.js';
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
