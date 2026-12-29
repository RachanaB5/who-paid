// Stop it anywhere: it must finish with the same answer, repeat no finished batch and use no payment twice.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { finishedBatches, runMatch } from "../lib/run.js";
import { answersOf, filesOf } from "./helpers.mjs";
import { score } from "../lib/score.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const paid = (r) => r.signups.filter((s) => s.status === "matched").map((s) => [s.row, s.lines]);
const onceEach = (r) => { const used = r.payments.filter((p) => p.rows.length); assert.equal(new Set(used.flatMap((p) => p.rows)).size, used.flatMap((p) => p.rows).length); };

test("from every single save point: finished work is kept, nothing is repeated, everyone is settled", async () => {
  const files = filesOf("practice"), saves = [];
  const whole = await runMatch({ files, provider: null, save: (s) => { saves.push(JSON.stringify(s)); } });
  assert.ok(saves.length > 10);
  for (const s of saves) {
    const saved = JSON.parse(s), done = finishedBatches(saved.checkpoint), repeated = [];
    const again = await runMatch({ files, saved, provider: null, tell: (e) => { if (e.kind === "batch" && done.has(e.batch)) repeated.push(e.batch); } });
    assert.deepEqual(repeated, []); onceEach(again);
    const kept = new Set(again.decisions.map((d) => JSON.stringify(d))); for (const list of done.values()) for (const d of list) assert.ok(kept.has(JSON.stringify(d)), "finished work changed");
    assert.equal(again.decisions.flatMap((d) => d.rows).length, whole.counts.signups); assert.deepEqual(paid(again), paid(whole)); assert.equal(again.totals.arrived, whole.totals.arrived);
  }
});

test("saved progress from other files is refused", async () => {
  let saved; await runMatch({ files: filesOf("unseen"), provider: null, save: (s) => { saved = s; } });
  await assert.rejects(runMatch({ files: filesOf("practice"), saved, provider: null }), /different files/);
});

test("a real process killed halfway finishes when started again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "paidproof-"));
  const start = (killAfter) => new Promise((resolve) => {
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, PAIDPROOF_DIR: dir, PAIDPROOF_SLOW_MS: "60" };
    const child = spawn(process.execPath, ["paidproof.mjs", "data/practice/signups.csv", "data/practice/statement.csv", join(dir, "report.csv")], { cwd: root, env });
    let out = ""; child.stdout.on("data", (d) => { out += d; if (killAfter && out.split("Batch ").length > killAfter) child.kill("SIGKILL"); });
    child.on("exit", (code, signal) => resolve({ out, code, signal }));
  });
  const first = await start(4);
  assert.equal(first.signal, "SIGKILL"); assert.ok(!/Saved to/.test(first.out));
  const file = readdirSync(dir).find((f) => f.endsWith(".json")); const done = finishedBatches(JSON.parse(readFileSync(join(dir, file), "utf8")).checkpoint);
  assert.ok(done.size >= 1, "some work was saved");
  const second = await start();
  assert.equal(second.code, 0); assert.match(second.out, /Carrying on/);
  for (const b of done.keys()) assert.ok(!second.out.includes(`Batch ${b + 1}:`), `batch ${b + 1} was done again`);
  const report = readFileSync(join(dir, "report.csv"), "utf8");
  const files = filesOf("practice"); const whole = await runMatch({ files, provider: null });
  assert.match(second.out, new RegExp(`${whole.counts.matched} of ${whole.counts.signups} sign ups matched`));
  assert.ok(report.split("\n").length > whole.counts.signups);
  rmSync(dir, { recursive: true });
});

test("no false match in any practice fest, and every rupee is in one place", async () => {
  for (const f of ["practice", "big", "unseen"]) { const r = await runMatch({ files: filesOf(f), provider: null }); assert.equal(score(r, answersOf(f)).matched.wrong, 0); assert.equal(r.totals.arrived, r.totals.matched + r.totals.waiting + r.totals.extra); onceEach(r); }
});
