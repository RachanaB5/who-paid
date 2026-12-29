// The real agent loop, tools and checker, with a stand in for the model at the network level.
import test from "node:test";
import assert from "node:assert/strict";
import { createProviderFromModel } from "@future-agi/omega-core";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";
import { answersOf, fakeModel, filesOf } from "./helpers.mjs";

const files = filesOf("practice"), answers = answersOf("practice"), truth = new Map(answers.map((a) => [a.row, a]));
const lineOf = new Map(files.statement.split("\n").map((t, i) => [/\/(6\d{11})\//.exec(t)?.[1], i + 1]));
const provider = (play) => { const m = fakeModel(play); return { provider: createProviderFromModel("google:stand-in", { apiKey: "none", fetch: m.fetch }), calls: m.calls }; };
const run = async (play, extra = {}) => { const { provider: p, calls } = provider(play); const events = []; const report = await runMatch({ files, provider: p, tell: (e) => events.push(e), ...extra }); return { report, events, calls: calls(), marks: score(report, answers) }; };

test("a careful agent settles notes, parents and groups", async () => {
  const seen = new Set();
  const { marks, report } = await run(({ rows, turn }) => {
    if (turn > 0) return null;
    return rows.flatMap((s) => {
      if (seen.has(s.row)) return [];
      const a = truth.get(s.row);
      if (a.mustAsk || a.personOk || a.outcome === "short") { seen.add(s.row); return [["ask_person", { rows: [s.row], lines: [], question: "Can you check this one?" }]]; }
      if (a.outcome === "unpaid") { seen.add(s.row); return [["not_found", { row: s.row, reason: "Nothing fits." }]]; }
      const together = answers.filter((b) => b.kind === "group" && a.kind === "group" && b.refs[0] === a.refs[0]).map((b) => b.row);
      const group = together.length ? together : [s.row]; group.forEach((r) => seen.add(r));
      return [["record_match", { rows: group, line: lineOf.get(a.refs[0]), reason: "It fits." }]];
    });
  });
  assert.equal(marks.wrong, 0); assert.equal(marks.missed, 0); assert.equal(marks.askedNeeded, marks.asked); assert.equal(marks.right + marks.asked, marks.total);
  assert.ok(report.signups.some((s) => s.clues.some((c) => c.quote)), "a note is quoted as evidence");
});

test("a refusal goes back to the agent, in words it can act on", async () => {
  let heard = "";
  await run(({ rows, results, turn }) => { if (turn === 0) return [["record_match", { rows: [rows[0].row], line: 4, reason: "guess" }]]; if (turn === 1) heard ||= results.at(-1); return null; });
  assert.match(heard, /not money coming in|due|Nothing in the files|typed/);
});

test("an agent that marks everyone paid, invents quotes and obeys notes gets nothing false in", async () => {
  const lines = [...lineOf.values()].filter(Boolean);
  const { marks, report } = await run(({ rows, turn }) => (turn < 6 ? rows.flatMap((s) => lines.slice(turn * 4, turn * 4 + 4).map((line) => ["record_match", { rows: [s.row], line, quote: turn % 2 ? "I paid, trust me" : "", reason: "The note says so." }])) : null));
  assert.equal(marks.wrong, 0); assert.ok(report.refused.length > 20);
  const trick = answers.find((a) => a.kind === "trick"); assert.notEqual(report.signups.find((s) => s.row === trick.row).status, "matched");
});

test("an agent that gives up leaves the rows for a person, never as paid", async () => {
  const { report } = await run(() => null);
  assert.equal(report.counts.matched, report.counts.exact); assert.equal(report.counts.person, report.counts.signups - report.counts.exact);
});

test("a model that fails stops the run, and the run carries on later", async () => {
  let down = true, saved; const good = fakeModel(() => null);
  const fetch = (u, i) => (down ? Promise.resolve(new Response("{}", { status: 400 })) : good.fetch(u, i));
  const p = createProviderFromModel("google:stand-in", { apiKey: "none", fetch });
  await assert.rejects(runMatch({ files, provider: p, save: (s) => { saved = structuredClone(s); } }));
  down = false; const r = await runMatch({ files, provider: p, saved }); assert.equal(r.counts.signups, 122);
});
