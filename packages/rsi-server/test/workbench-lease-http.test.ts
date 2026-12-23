import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { startRsiServer } from '../src/server.js';

it('protects managed leases and only releases the exact authenticated client', async () => {
  const dataDir = mkdtempSync(join(tmpdir(),'uep-lease-'));
  let now = Date.now();
  const server = await startRsiServer({ dataDir, port:0, managed:true, now:()=>new Date(now) });
  try {
    const call = (action:string, clientId:string, token?:string, origin?:string) => fetch(`${server.url}/stack/${action}`, {
      method:'POST', headers:{'content-type':'application/json',...(token ? { authorization:`Bearer ${token}` } : {}),
        ...(origin ? { origin } : {})},body:JSON.stringify({clientId}),
    });
    const token = server.adminToken;
    expect((await call('heartbeat','page')).status).toBe(401);
    expect((await call('heartbeat','page',token,'https://example.org')).status).toBe(403);
    for (const id of ['page','other-page']) expect((await call('heartbeat',id,token)).ok).toBe(true);
    expect(server.lifetime.activeLeaseCount()).toBe(2);
    await call('release','page',token);
    await call('release','page',token);
    expect(server.lifetime.activeLeaseCount()).toBe(1);
    now += 599_999;
    expect(server.lifetime.readyToExit()).toBe(false);
    now += 1;
    expect(server.lifetime.activeLeaseCount()).toBe(0);
    expect(server.lifetime.readyToExit()).toBe(false);
    now += 5000;
    expect(server.lifetime.readyToExit()).toBe(true);
  } finally { await server.close(); rmSync(dataDir,{recursive:true,force:true}); }
});
