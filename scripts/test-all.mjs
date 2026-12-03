// Runs every test script (scripts/*test.ts and servertest.mjs) one after another and sums up. `npm test` runs this.
// Left out: balancetest.ts (a long balance report, not pass/fail) and nettest.mjs (needs a running server).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const skip = new Set(["balancetest.ts", "nettest.mjs"]);
const tests = fs.readdirSync(dir).filter((f) => /test\.(ts|mjs)$/.test(f) && !skip.has(f)).sort();
const failed = [];
for (const t of tests) {
  const started = Date.now();
  const cmd = t.endsWith(".mjs") ? ["node", [path.join(dir, t)]] : ["npx", ["tsx", path.join(dir, t)]];
  const r = spawnSync(cmd[0], cmd[1], { encoding: "utf8", shell: process.platform === "win32" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const tally = out.match(/(\d+) passed, (\d+) failed/);
  const ok = r.status === 0 && (!tally || tally[2] === "0");
  console.log(`${ok ? "ok  " : "FAIL"}  ${t.padEnd(18)} ${tally ? tally[0] : ""}  (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  if (!ok) { failed.push(t); console.log(out.split("\n").filter((l) => /FAIL|Error/.test(l)).slice(0, 15).join("\n")); }
}
console.log(failed.length ? `\n${failed.length} script(s) failed: ${failed.join(", ")}` : `\nAll ${tests.length} test scripts passed.`);
process.exit(failed.length ? 1 : 0);
