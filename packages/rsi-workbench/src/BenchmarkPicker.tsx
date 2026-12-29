import { useEffect, useRef, useState } from 'react';
import type { Benchmark, Draft, PanelProps } from './contract';
import { bankSummary, type Bank } from './selection';

type Group = 'diagnostic' | 'holdout';
type Item = {case_id: string; question: string; rubric: string};
type Upload = {benchmark_id: string; name: string} & Record<Group, Item[]>;
type Preview = {kind:'reuse'; bank: Benchmark} | {kind:'import'; bank: Benchmark; upload: Upload};
const labels = {diagnostic:'训练集', holdout:'测试集'};

function cases(input: unknown, label: string): Item[] {
  if (!Array.isArray(input) || !input.length) throw new Error(`${label}为空或未指定划分。`);
  return input.map((item, i) => {
    const {case_id, question, rubric} = item ?? {};
    if (![case_id, question, rubric].every(value => typeof value === 'string' && value.trim())) {
      throw new Error(`${label}第 ${i+1} 题需要 case_id、question 和 rubric。`);
    }
    return {case_id, question, rubric};
  });
}

export function parseBenchmark(input: Record<string, unknown>): Upload {
  const diagnostic = cases(input.diagnostic, labels.diagnostic);
  const holdout = cases(input.holdout, labels.holdout);
  const all = [...diagnostic, ...holdout];
  if (new Set(all.map(item => item.case_id.trim())).size !== all.length ||
      new Set(all.map(item => item.question.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase())).size !== all.length) {
    throw new Error('训练集或测试集有重复题目或 ID，请检查两个分组。');
  }
  if (typeof input.benchmark_id !== 'string' || !input.benchmark_id.trim() || typeof input.name !== 'string' || !input.name.trim()) {
    throw new Error('请填写题库 ID 和名称。');
  }
  return {benchmark_id:input.benchmark_id.trim(), name:input.name.trim(), diagnostic, holdout};
}

async function readGroup(files: File[], group: Group) {
  if (!files.length) throw new Error(`请选择${labels[group]}目录。`);
  const rows: unknown[] = [];
  for (const file of files) {
    if (!file.name.endsWith('.json')) throw new Error(`${labels[group]}中有不支持的文件 ${file.name}。`);
    try {
      const data = JSON.parse(await file.text());
      rows.push(...(Array.isArray(data) ? data : [data]));
    } catch { throw new Error(`${labels[group]} ${file.name} 不是有效 JSON。`); }
  }
  return rows;
}

export default function BenchmarkPicker(p: PanelProps & {onSave: (draft: Draft) => void}) {
  const [files, setFiles] = useState<Record<Group,File[]>>({diagnostic:[], holdout:[]});
  const [full, select] = useState<File>();
  const [id, identify] = useState('');
  const [name, title] = useState('');
  const [preview, inspect] = useState<Preview>();
  const [busy, pending] = useState(false);
  const [error, fail] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const ac = new AbortController();
    controller.current = ac; pending(true); fail('');
    try { await task(ac.signal); }
    catch (err) { if (!ac.signal.aborted) fail(err instanceof Error ? err.message : '请核对原题库后重新检查。'); }
    finally { pending(false); controller.current = null; }
  }
  function preflight() {
    inspect(undefined);
    void run(async signal => {
      const upload = parseBenchmark(full ? JSON.parse(await full.text()) : {
        benchmark_id:id, name, diagnostic:await readGroup(files.diagnostic,'diagnostic'), holdout:await readGroup(files.holdout,'holdout'),
      });
      signal.throwIfAborted();
      const bank = await p.api<Benchmark>('/benchmarks/import', {...upload, preview:true}, signal);
      signal.throwIfAborted();
      if (!bank.content_sha256 || !bank.split_digest || bank.benchmark_id !== upload.benchmark_id ||
          bank.diagnostic !== upload.diagnostic.length || bank.holdout !== upload.holdout.length) throw new Error('题库划分无法核实。');
      inspect({kind:'import', bank, upload});
    });
  }
  function reuse(summary: Benchmark) {
    inspect(undefined);
    void run(async signal => {
      const {benchmark} = await p.api<{benchmark: Bank & Pick<Benchmark,'content_sha256'|'split_digest'>}>(`/benchmarks/${encodeURIComponent(summary.benchmark_id)}`, undefined, signal);
      signal.throwIfAborted();
      if (benchmark.benchmark_id !== summary.benchmark_id || (summary.content_sha256 && summary.content_sha256 !== benchmark.content_sha256)) throw new Error('题库版本变化，请刷新后重选。');
      inspect({kind:'reuse', bank:{...summary, ...bankSummary(benchmark), content_sha256:benchmark.content_sha256, split_digest:benchmark.split_digest ?? summary.split_digest}});
    });
  }
  function confirm(choice: Preview) {
    void run(async signal => {
      const {bank} = choice;
      if (choice.kind === 'import') {
        const saved = await p.api<Benchmark>('/benchmarks/import', {...choice.upload, preview:false}, signal);
        signal.throwIfAborted();
        if (saved.benchmark_id !== bank.benchmark_id || saved.content_sha256 !== bank.content_sha256 || saved.split_digest !== bank.split_digest) throw new Error('导入回执不一致，请核对已导入版本。');
        p.refresh();
      }
      p.onSave({...p.draft, benchmark:bank, useExistingBank:true, pendingNoticeBenchmark:undefined, pendingBenchmarkId:undefined});
    });
  }
  const bank = preview?.bank;
  const valid = bank && !bank.draft_only && !!bank.diagnostic && !!bank.holdout;
  return <section className="desktop-tools step-form" aria-busy={busy}>
    <fieldset disabled={busy} onChange={() => inspect(undefined)}><legend>导入完整题库</legend>
      <small>单个 JSON 清单，包含 benchmark_id、name、diagnostic 和 holdout。每题含 case_id、question、rubric。不自动划分。</small>
      <label>选择清单<input type="file" accept=".json" onChange={e => select(e.target.files?.[0])}/></label>
      <label>选择完整目录<input type="file" {...{webkitdirectory:''}} onChange={e => {
        const list = Array.from(e.target.files ?? []);
        if (list.length !== 1 || !list[0]?.name.endsWith('.json')) { select(undefined); fail('完整目录须仅含一个 JSON 清单。多文件请分别导入。'); return; }
        fail(''); select(list[0]);
      }}/></label>
      {full && <p>{full.webkitRelativePath || full.name} <button onClick={() => {select(undefined);inspect(undefined);}}>改用双目录</button></p>}
    </fieldset>
    <fieldset disabled={busy || !!full} onChange={() => inspect(undefined)}><legend>分别导入训练集与测试集</legend>
      <label>题库 ID<input value={id} onChange={e => identify(e.target.value)}/></label><label>名称<input value={name} onChange={e => title(e.target.value)}/></label>
      {(['diagnostic','holdout'] as const).map(group => <label key={group}>{labels[group]} · {files[group][0]?.webkitRelativePath.split('/')[0]} {files[group].length} 个文件
        <input type="file" multiple {...{webkitdirectory:''}} onChange={e => {
          setFiles({...files,[group]:Array.from(e.target.files ?? [])}); e.target.value='';
        }}/></label>)}
      <button onClick={() => {inspect(undefined);setFiles({diagnostic:files.holdout,holdout:files.diagnostic});}}>交换目录</button>
    </fieldset>
    <button disabled={busy} onClick={preflight}>{error ? '重新检查' : '预检题库'}</button>
    <strong>复用已有题库</strong>
    {p.overview.benchmarks.map(b => <button key={b.benchmark_id} disabled={busy || b.draft_only} onClick={() => reuse(b)}>{b.name} · {b.benchmark_id} · 训练 {b.diagnostic} / 测试 {b.holdout} · {b.draft_only ? '仅草稿' : '查看划分'}</button>)}
    {!p.overview.benchmarks.length && <small>暂无已导入版本</small>}
    <small>从 Trace 提取（实验性）：{p.draft.materialAllowed ? '仅可作为出题草稿' : '未授权提题素材'}</small>
    {bank && <div role="status"><strong>{bank.name} · {bank.benchmark_id} · 训练 {bank.diagnostic} / 独立测试 {bank.holdout}</strong>
      <p>内容 {bank.content_sha256 ?? '未提供'} · 划分 {bank.split_digest ?? '未提供'}</p>
      <p>{!valid ? '缺少有效划分，不可用于正式实验' : preview.kind === 'import' ? '可导入' : '已导入'} · 可评测与正式实验资格在引擎预检</p></div>}
    {error && <p role="alert">{error}</p>}
    <footer><button onClick={() => p.open(null)}>取消</button><button className="primary" disabled={!valid || busy} onClick={() => preview && confirm(preview)}>{preview?.kind === 'reuse' ? '确认使用此版本' : '确认导入并使用'}</button></footer>
  </section>;
}
