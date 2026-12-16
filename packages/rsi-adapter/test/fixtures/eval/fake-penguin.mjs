#!/usr/bin/env node
/**
 * Stand-in for `penguin run --json` in the Penguin eval cell tests.
 * It does not pretend to be Docker. It checks that the cell home already holds the
 * candidate skill and the copied project credential, then prints `{sessionId, status, text}`.
 *
 * argv: node fake-penguin.mjs <work> <home>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";

const work = process.argv[2];
const home = process.argv[3];

await new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", () => undefined);
  rl.on("close", () => resolve(undefined));
});

function hasNeedle(rel, needle) {
  if (home === undefined || rel === undefined || rel === "") return false;
  const file = path.join(home, rel);
  if (!existsSync(file)) return false;
  if (needle === undefined || needle === "") return true;
  return readFileSync(file, "utf8").includes(needle);
}

const skillOk = hasNeedle(process.env.MOCK_PENGUIN_SKILL_REL, process.env.MOCK_PENGUIN_SKILL_NEEDLE);
const credOk = hasNeedle(process.env.MOCK_PENGUIN_CRED_REL, process.env.MOCK_PENGUIN_CRED_NEEDLE);
writeFileSync(path.join(work, "seen.txt"), `skill=${skillOk} cred=${credOk}\n`);

const output = Buffer.from(
  `${JSON.stringify({
    sessionId: process.env.MOCK_PENGUIN_SESSION ?? "ses_mock_penguin",
    status: "completed",
    text: "企鹅回答",
  })}\n`,
);
// Exercise a pipe boundary inside the first multibyte character.
const split = output.indexOf("企") + 1;
process.stdout.write(output.subarray(0, split));
await new Promise((resolve) => setTimeout(resolve, 20));
process.stdout.write(output.subarray(split));
