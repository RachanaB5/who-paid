// The web endpoint, over real HTTP on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { filesOf } from "./helpers.mjs";

process.env.PAIDPROOF_SLOW_MS = "60";
const { respond } = await import("../lib/handler.js");
for (const k of ["GEMINI_API_KEY", "PAIDPROOF_MODEL"]) delete process.env[k];
async function serve(options, fn) {
  const server = createServer((req, res) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => { let body = null; try { body = JSON.parse(Buffer.concat(parts)); } catch { /* bad on purpose */ } respond(req, res, body, options); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const post = async (body, who = "1.1.1.1") => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/run`, { method: "POST", headers: { "x-forwarded-for": who }, body: typeof body === "string" ? body : JSON.stringify(body) }); const text = await r.text(); return { status: r.status, text, lines: r.headers.get("content-type").includes("ndjson") ? text.trim().split("\n").map((l) => JSON.parse(l)) : null }; };
  try { await fn(post); } finally { server.close(); }
}
const files = filesOf("unseen");

test("a run streams its steps, saves and result", () => serve({}, async (post) => {
  const { status, lines } = await post({ files }); assert.equal(status, 200);
  assert.ok(lines.some((l) => l.type === "step")); assert.ok(lines.filter((l) => l.type === "save").length >= 3);
  const done = lines.at(-1); assert.equal(done.type, "done"); assert.equal(done.decisions.flatMap((d) => d.rows).length, 79); assert.equal(done.modelUsed, false);
}));
test("a run can carry on from a save it sent", () => serve({}, async (post) => {
  const first = (await post({ files })).lines, saves = first.filter((l) => l.type === "save");
  const again = (await post({ files, saved: saves[Math.floor(saves.length / 2)].state })).lines.at(-1); assert.equal(again.type, "done"); assert.equal(again.decisions.flatMap((d) => d.rows).length, 79);
}));
test("bad requests get a clear answer", () => serve({}, async (post) => {
  assert.equal((await post("{nope")).status, 400); assert.match((await post({ files: { signups: "a,b\n1,2" } })).text, /bank statement/);
  assert.match((await post({ files: { signups: "%PDF-1.7 x", statement: "a" } })).text, /CSV/); assert.equal((await post({ files: { signups: "x".repeat(1_600_000), statement: "a" } })).status, 413);
  const other = (await post({ files, saved: { v: 1, id: "zzz", checkpoint: { state: {} } } })).lines.at(-1); assert.match(other.error, /other files/);
}));
test("columns nobody can read are handed back to choose", () => serve({}, async (post) => {
  const last = (await post({ files: { signups: "x,y\nq1,z9\nq2,z8", statement: files.statement } })).lines.at(-1); assert.equal(last.type, "columns"); assert.ok(last.read.problems.signups.length);
}));
test("one visitor cannot start runs without end", () => serve({}, async (post) => {
  let status; for (let i = 0; i < 42; i++) status = (await post({}, "9.9.9.9")).status; assert.equal(status, 429); assert.equal((await post({ files }, "8.8.8.8")).status, 200);
}));
test("when the host's time runs out, the page can carry on until it is done", () => serve({ seconds: 0.45 }, async (post) => {
  let saved, last, rounds = 0; const big = filesOf("big"), seen = [];
  do { const { lines } = await post({ files: big, saved }, "7.7.7.7"); saved = lines.filter((l) => l.type === "save").at(-1)?.state ?? saved; seen.push(...lines.filter((l) => l.kind === "batch_done").map((l) => l.batch)); last = lines.at(-1); rounds++; } while (last.type === "more" && rounds < 20);
  assert.equal(last.type, "done"); assert.ok(rounds > 1, "it was cut at least once"); assert.equal(last.decisions.flatMap((d) => d.rows).length, 505); assert.equal(new Set(seen).size, seen.length, "no batch ran twice");
}));
