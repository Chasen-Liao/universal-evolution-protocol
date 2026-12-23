import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { expect, it, onTestFinished } from 'vitest';
import { legacyProjects } from '../src/legacy.js';

it('archives offline copies under separate worktrees, never reissues credentials or overwrites history', async () => {
  const home = mkdtempSync(join(tmpdir(),'legacy-'));
  onTestFinished(() => rmSync(home,{recursive:true,force:true}));
  const source = 'codex-'+'a'.repeat(24);
  const dest = join(home,'.penguin','rsi-server');
  mkdirSync(dest,{recursive:true,mode:0o700});
  const target = join(dest,'rsi.db');
  new DatabaseSync(target).close();
  const dirs = ['b','c'].map(char => {
    const tree = 'tree_'+char.repeat(32);
    const dir = join(home,'.penguin','rsi-projects',tree,source,'l3');
    mkdirSync(dir,{recursive:true,mode:0o700});
    const db = new DatabaseSync(join(dir,'rsi.db'));
    db.exec(`CREATE TABLE rsi_sources(source_id,project_id,agent_id,harness_type,control_token_enc);
      CREATE TABLE rsi_tokens(secret); INSERT INTO rsi_tokens VALUES('private');
      CREATE TABLE rsi_experiment_runs(run_id); INSERT INTO rsi_experiment_runs VALUES('run1');`);
    db.prepare('INSERT INTO rsi_sources VALUES(?,?,?,?,?)').run(source,tree,null,'codex','private');
    db.close(); return dir;
  });
  expect((await legacyProjects(home)).map(e=>e.duplicate_source)).toEqual([true,true]);
  expect((await legacyProjects(home,true)).map(e=>e.imported)).toEqual([true,true]);
  expect((await legacyProjects(home,true)).map(e=>e.imported)).toEqual([false,false]);
  const db = new DatabaseSync(target,{readOnly:true});
  const rows = JSON.stringify(db.prepare('SELECT payload FROM rsi_legacy_history').all());
  db.close(); expect(rows).not.toContain('private'); expect(rows).toContain('run1');
  const changed = new DatabaseSync(join(dirs[0]!,'rsi.db'));
  changed.exec("INSERT INTO rsi_experiment_runs VALUES('run2')"); changed.close();
  await expect(legacyProjects(home,true)).rejects.toThrow(/changed/);
  writeFileSync(join(dirs[0]!,'server.lock'),'active');
  await expect(legacyProjects(home)).rejects.toThrow(/Stop/);
});
