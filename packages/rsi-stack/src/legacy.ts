import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

const tables = ['rsi_sessions', 'rsi_revisions', 'rsi_revision_pins', 'rsi_experiments', 'rsi_experiment_runs',
  'rsi_targets', 'rsi_target_versions', 'rsi_target_writes'];
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
function check(path: string, directory = true) {
  const stat = lstatSync(path);
  if ((directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
      (process.platform !== 'win32' && (stat.uid !== process.getuid!() || (stat.mode & 0o022)))) {
    throw new Error('Unsafe legacy path.');
  }
  return stat;
}
function offline(dir: string) {
  for (const file of ['server.lock', 'rsi.db-wal', 'rsi.db-journal']) {
    if (existsSync(join(dir, file))) throw new Error('Stop the local stack and checkpoint its database first.');
  }
}

// Never attach an old database to the active connection. Only inert history is imported;
// its proofs, source identities and rollback receipts cannot authorize runtime operations.
async function snapshot(dir: string, tree: string, source: string, includeFiles: boolean) {
  const l3 = join(dir, 'l3');
  check(dir); check(l3); offline(l3);
  if (existsSync(join(dir, 'l2', 'adapter.lock'))) throw new Error('Legacy adapter is still running.');
  const file = join(l3, 'rsi.db');
  const before = check(file, false);
  const temp = mkdtempSync(join(tmpdir(), 'uep-inventory-'));
  try {
    const copy = join(temp, 'snapshot.db');
    copyFileSync(file, copy);
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      db.exec('PRAGMA trusted_schema=OFF');
      if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
        throw new Error('Damaged legacy database.');
      }
      const sources = db.prepare('SELECT source_id, project_id, agent_id, harness_type FROM rsi_sources').all();
      if (sources.length !== 1 || sources[0]?.project_id !== tree || sources[0].source_id !== source) {
        throw new Error('Unexpected legacy binding.');
      }
      const counts: Record<string, number> = {};
      const records: Record<string, unknown> = {};
      for (const table of tables) {
        if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)) continue;
        counts[table] = Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
        if (includeFiles) records[table] = db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
      }
      const files: Record<string, string> = {};
      function collect(relative: string) {
        const path = join(l3, relative);
        check(path);
        for (const name of readdirSync(path).sort()) {
          const child = join(path, name);
          const key = relative + '/' + name;
          if (lstatSync(child).isDirectory()) collect(key);
          else {
            check(child, false);
            files[key] = readFileSync(child).toString('base64');
          }
        }
      }
      if (includeFiles) {
        if (existsSync(join(l3, 'benchmarks'))) collect('benchmarks');
        if (counts.rsi_revisions) {
          check(join(l3, 'blobs'));
          const { RsiBlobStore } = await import('@prismshadow/rsi-server');
          const store = new RsiBlobStore(l3);
          for (const { blob_sha256: digest } of db.prepare('SELECT DISTINCT blob_sha256 FROM rsi_revisions ORDER BY blob_sha256').all()) {
            if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid evidence reference.');
            const path = join(l3, 'blobs', digest + '.json');
            check(path, false);
            const verified = await store.readRecords(digest);
            if (!verified) throw new Error('Missing session evidence.');
            files[`blobs/${digest}.json`] = Buffer.from(JSON.stringify(verified)).toString('base64');
          }
        }
        if (counts.rsi_experiments) for (const { benchmark_id } of db.prepare('SELECT DISTINCT benchmark_id FROM rsi_experiments').all()) {
          if (!Object.keys(files).some(name => name.startsWith(`benchmarks/${tree}/${benchmark_id}/`))) throw new Error('Missing legacy benchmark.');
        }
      }
      offline(l3);
      const after = check(file, false);
      if (before.ino !== after.ino || before.mtimeMs !== after.mtimeMs || before.size !== after.size) throw new Error('Legacy database changed.');
      return { tree, source, counts, payload: includeFiles ? JSON.stringify({ sources, records, files }) : undefined };
    } finally { db.close(); }
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

export async function legacyProjects(home: string, archive = false) {
  const root = join(home, '.penguin', 'rsi-projects');
  if (!existsSync(root)) return [];
  check(join(home, '.penguin')); check(root);
  const entries: Awaited<ReturnType<typeof snapshot>>[] = [];
  for (const tree of readdirSync(root).sort().filter(name => /^tree_[a-f0-9]{32}$/.test(name))) {
    check(join(root, tree));
    for (const source of readdirSync(join(root, tree)).sort().filter(name => /^codex-[a-f0-9]{24}$/.test(name))) {
      const dir = join(root, tree, source);
      check(dir);
      if (existsSync(join(dir, 'l3', 'rsi.db'))) entries.push(await snapshot(dir, tree, source, archive));
    }
  }
  const report = entries.map(({tree,source,counts}) => ({tree,source,counts,
    duplicate_source: entries.some(other => other.tree !== tree && other.source === source), imported: false }));
  if (!archive || !report.length) return report;
  const dest = join(home, '.penguin', 'rsi-server');
  check(dest); offline(dest);
  const target = join(dest, 'rsi.db');
  check(target, false);
  const db = new DatabaseSync(target);
  try {
    db.exec(`PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS rsi_legacy_history (tree TEXT, source TEXT, digest TEXT NOT NULL,
        payload TEXT NOT NULL, PRIMARY KEY(tree,source));`);
    for (const [i, {tree, source, payload}] of entries.entries()) {
      const digest = hash(payload!);
      const prev = db.prepare('SELECT digest FROM rsi_legacy_history WHERE tree=? AND source=?').get(tree, source);
      if (prev && prev.digest !== digest) throw new Error('Legacy snapshot changed; previous history retained.');
      if (prev) continue;
      db.prepare('INSERT INTO rsi_legacy_history VALUES(?,?,?,?)').run(tree, source, digest, payload!);
      report[i]!.imported = true;
    }
    db.exec('COMMIT');
    return report;
  } finally { db.close(); }
}
