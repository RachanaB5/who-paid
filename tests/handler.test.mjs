// The web endpoint, over real HTTP on this computer.
import test, { after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { filesOf } from "./helpers.mjs";
import { finishedBatches } from "../lib/saved.js";

process.env.PAIDPROOF_SLOW_MS = "300"; const dir = mkdtempSync(join(tmpdir(), "box-")); process.env.PAIDPROOF_MAIL = join(dir, "mail.json"); after(() => rmSync(dir, { recursive: true }));
const { respond, respondBox } = await import("../lib/handler.js");
for (const k of ["GEMINI_API_KEY", "PAIDPROOF_MODEL"]) delete process.env[k];
async function serve(options, fn) {
  const server = createServer((req, res) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => { let body = null; try { body = JSON.parse(Buffer.concat(parts)); } catch { /* bad on purpose */ } (req.url === "/api/box" ? respondBox : respond)(req, res, body, options); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const post = async (body, who = "1.1.1.1", path = "run") => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: "POST", headers: { "x-forwarded-for": who }, body: typeof body === "string" ? body : JSON.stringify(body) }); const text = await r.text(); return { status: r.status, text, lines: r.headers.get("content-type").includes("ndjson") ? text.trim().split("\n").map((l) => JSON.parse(l)) : null }; };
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
test("when the host's time runs out, the page can carry on until it is done", () => serve({ seconds: 0.6 }, async (post) => {
  // Four groups, two at a time, 0.3 seconds each: one visit of 0.6 seconds is never enough.
  const files = filesOf("practice"); let saved, last, rounds = 0, finished = 0;
  do {
    const { lines } = await post({ files, saved }, "7.7.7.7"); rounds++; last = lines.at(-1);
    saved = lines.filter((l) => l.type === "save").at(-1)?.state ?? saved;
    const now = saved ? finishedBatches(saved.checkpoint).size : 0; assert.ok(now >= finished, "finished work was lost"); finished = now;
  } while (last.type === "more" && rounds < 20);
  assert.equal(last.type, "done"); assert.ok(rounds > 1, "it was cut at least once"); assert.equal(last.decisions.flatMap((d) => d.rows).length, 123);
}));

test("a whole follow up over the web: write, wait for a yes, send, answer on a private link, look again", () => serve({}, async (post) => {
  const who = "4.4.4.4", desk = "a-long-random-desk-code-for-the-web", files = filesOf("unseen"), box = (b) => post(b, who, "box").then((r) => ({ status: r.status, ...JSON.parse(r.text) }));
  const done = (await post({ files }, who)).lines.at(-1), base = { files, columns: done.columns, decisions: done.decisions, log: [], asks: {} };
  const wrote = (await post({ ...base, action: "write" }, who)).lines, letters = wrote.at(-1); assert.equal(letters.type, "letters"); assert.ok(letters.letters.length >= 12); assert.ok(wrote.some((l) => l.type === "step" && l.kind === "wrote"));
  assert.deepEqual((await box({ action: "check", desk })).replies, []);
  const nothing = (await post({ ...base, action: "send", saved: letters.saved, letters: [], desk }, who)).lines.at(-1); assert.match(nothing.error, /at least one/);
  const link = (await post({ ...base, action: "send", saved: letters.saved, letters: [{ row: letters.letters[0].row, text: "Pay the rest at https://pay.example now" }], desk }, who)).lines.at(-1); assert.match(link.error, /must not hold a link/);
  const { sent } = (await post({ ...base, action: "send", saved: letters.saved, letters: letters.letters.map(({ row, text }) => ({ row, text })), desk }, who)).lines.at(-1); assert.equal(sent.length, letters.letters.length);
  const one = sent[0], seen = await box({ action: "look", token: one.token }); assert.equal(seen.text, one.text); assert.equal((await box({ action: "look", token: "nope" })).status, 404);
  assert.ok((await box({ action: "answer", token: one.token, text: "Not paid yet, I will pay on Friday" })).ok); const { replies } = await box({ action: "check", desk }); assert.equal(replies[0].row, one.row);
  const heard = (await post({ ...base, action: "hear", asks: { [one.row]: [one] }, log: [{ t: "reply", row: one.row, text: replies[0].text }], rows: [one.row] }, who)).lines.at(-1); assert.equal(heard.type, "found"); assert.equal(heard.decisions[0].kind, "promised");
  await box({ action: "close", desk }); assert.equal((await box({ action: "look", token: one.token })).status, 404); assert.equal((await box({ action: "check", desk: "x" })).status, 400);
}));
test("a made up history cannot break the server", () => serve({}, async (post) => {
  const done = (await post({ files }, "3.3.3.3")).lines.at(-1), base = { files, columns: done.columns, decisions: done.decisions };
  for (const log of ["x", [null, 4, { t: "found" }, { t: "found", decisions: [{ rows: "a", lines: [] }, null] }, { rows: [1e9], lines: [2] }, { rows: ["a"], lines: [] }, { t: "reply", row: 1e9, text: "hi" }]]) { const last = (await post({ ...base, action: "hear", log, asks: { a: 4, 5: [null] }, rows: ["z", 7] }, "3.3.3.3")).lines.at(-1); assert.ok(["found", "error"].includes(last.type)); }
  assert.equal((await post({ files, action: "write" }, "3.3.3.3")).status, 400);
}));
