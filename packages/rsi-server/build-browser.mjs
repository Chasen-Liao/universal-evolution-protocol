import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'tsup';

const plugin = '../../plugins/rsi-experiment-workbench';
const root = `${plugin}/workbenches/rsi-experiment`;
const out = process.argv[2] || 'dist/browser';
mkdirSync(out, { recursive: true });
await build({ entry: { bridge: `${root}/index.ts` }, outDir: out, config: false, clean: false,
  format: ['esm'], target: 'node24', platform: 'node', splitting: false, dts: false });
const penguin = `${plugin}/node_modules/@prismshadow/penguin-server`;
copyFileSync(`${penguin}/web-dist/workbench-ui.css`, `${out}/workbench-ui.css`);
copyFileSync(`${penguin}/LICENSE`, `${out}/Penguin-LICENSE`);
const template = readFileSync(`${root}/ui/index.html`, 'utf8');
// The shared canvas reads shortcuts.hidden even when there is no host assistant.
const html = template.replace('    <script defer src="./agent.js"></script>\n', '')
  .replace(/^ *<button [^>]*data-action="open-browser".*<\/button>\n/m, '')
  .replace(/<aside id="assistant">[\s\S]*?<\/aside>/, '<div id="shortcuts" hidden></div>');
if (html.includes('open-browser') || html.includes('agent.js') || html.includes('id="assistant"') || !html.includes('id="shortcuts" hidden></div>')) {
  throw new Error('Review the standalone assistant boundary after changing the workbench template.');
}
writeFileSync(`${out}/index.html`, html);
for (const [, name] of html.matchAll(/(?:href|src)="\.\/([\w.-]+)"/g)) {
  const source = name === 'uep.js' ? 'workbench/app.js' : name === 'uep.css' ? 'workbench/style.css' : `${root}/ui/${name}`;
  copyFileSync(source, `${out}/${name}`);
}
