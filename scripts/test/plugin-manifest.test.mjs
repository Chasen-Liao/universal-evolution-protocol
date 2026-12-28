import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the GitHub release manifest uses the plugin index fields and the packed bytes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "uep manifest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const pkg = JSON.parse(readFileSync("plugins/rsi-experiment-workbench/package.json", "utf8"));
  const file = `penguinharness-rsi-experiment-workbench-${pkg.version}.tgz`;
  const tarball = join(dir, file);
  const card = {
    id: "rsi-experiment-workbench.card", title: "UEP Workbench", titleZh: "UEP工作台", descriptionZh: "工作台说明",
  };
  mkdirSync(join(dir, "package"));
  const pack = (manifest) => {
    writeFileSync(join(dir, "package/package.json"), JSON.stringify(manifest));
    writeFileSync(join(dir, "package/ifaces.json"), JSON.stringify({
      modules: { RsiWorkbenchPlugin: { contributes: { "PluginLibraryModule.cards": [card] } } },
    }));
    execFileSync("tar", ["-czf", file, "package/package.json", "package/ifaces.json"], { cwd: dir });
    return readFileSync(tarball);
  };
  const bytes = pack(pkg);
  const render = (...args) => execFileSync(process.execPath, [
    "scripts/render-plugin-index-manifest.mjs", "--tarball", tarball, ...args,
  ], { encoding: "utf8", stdio: "pipe" });

  const tag = `v${pkg.version}`;
  const repo = "https://github.com/Prism-Shadow/universal-evolution-protocol";
  const manifest = render("--tag", tag);
  assert.equal(render(), manifest);
  // The index rejects unknown fields. All package metadata must precede [[channels]].
  assert.deepEqual(manifest.split(/\r?\n/).filter(line => line && !line.startsWith("#")), [
    `name = "${pkg.name}"`,
    `version = "${pkg.version}"`,
    `description = ${JSON.stringify(pkg.description)}`,
    `authors = ["${pkg.author.name} <${pkg.author.url}>"]`,
    `license = "${pkg.license}"`,
    `repository = "${repo}"`,
    `homepage = "${repo}/tree/${tag}/${pkg.repository.directory}"`,
    `title = "${card.title}"`,
    `title_zh = "${card.titleZh}"`,
    `description_zh = "${card.descriptionZh}"`,
    `keywords = [${pkg.keywords.slice(0, 5).map(word => JSON.stringify(word)).join(", ")}]`,
    'categories = ["rsi"]',
    'owners = ["Chasen-Liao"]',
    `integrity = "sha512-${createHash("sha512").update(bytes).digest("base64")}"`,
    "[[channels]]",
    'kind = "github"',
    `url = "${repo}/releases/download/${tag}/${file}"`,
  ]);
  assert.throws(() => render("--tag", "v0.0.0"), /must match/);
  assert.throws(() => render("--tag", tag + "-preview"), /must match/);
  pack({ ...pkg, version: "0.0.0" });
  assert.throws(() => render(), /packed plugin must match/);
});
