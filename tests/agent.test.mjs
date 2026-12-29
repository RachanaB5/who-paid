// The real agent loop, tools and checker, with a stand in for the model at the network level.
import test from "node:test";
import assert from "node:assert/strict";
import { createProviderFromModel } from "@future-agi/omega-core";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";
import { answersOf, deskFor, fakeModel, filesOf } from "./helpers.mjs";

const files = filesOf("practice"), answers = answersOf("practice"), truth = new Map(answers.map((a) => [a.row, a]));
const lineOf = new Map(files.statement.split("\n").map((t, i) => [/\/(6\d{11})\//.exec(t)?.[1], i + 1])), notes = new Map(deskFor("practice").book.signups.map((s) => [s.row, s.note]));
const provider = (play) => { const m = fakeModel(play); return { provider: createProviderFromModel("google:stand-in", { apiKey: "none", fetch: m.fetch }), calls: m.calls }; };
const run = async (play, extra = {}) => { const { provider: p, calls } = provider(play); const events = []; const report = await runMatch({ files, provider: p, tell: (e) => events.push(e), ...extra }); return { report, events, calls: calls(), marks: score(report, answers) }; };

test("a careful agent settles notes, parents, nicknames, parts and groups, and a person has the last word", async () => {
  const seen = new Set();
  const { marks, report } = await run(({ rows, turn }) => {
    if (turn > 0) return null;
    return rows.flatMap((s) => {
      if (seen.has(s.row)) return [];
      const a = truth.get(s.row); seen.add(s.row);
      if (a.outcome === "unpaid") return a.personOk ? [["ask_person", { rows: [s.row], lines: [], question: "The note says they have not paid yet. Is that right?" }]] : [["not_found", { row: s.row, reason: "Nothing fits." }]];
      const group = a.kind === "group" ? answers.filter((b) => b.kind === "group" && b.refs[0] === a.refs[0]).map((b) => b.row) : [s.row]; group.forEach((r) => seen.add(r));
      return [["suggest_match", { rows: group, lines: a.split ? a.refs.map((r) => lineOf.get(r)) : [lineOf.get(a.refs[0])], quote: notes.get(s.row), reason: "It fits." }]];
    });
  });
  assert.deepEqual(marks.wrongRows, []); assert.deepEqual(marks.knowableRows, []); assert.ok(marks.readings.right >= 12);
  assert.ok(report.signups.filter((s) => s.kind === "reading").every((s) => s.status === "person" && s.quote));
});

test("a refusal goes back to the agent, in words it can act on", async () => {
  let heard = "";
  await run(({ rows, results, turn }) => { if (turn === 0) return [["suggest_match", { rows: [rows[0].row], lines: [4], quote: "", reason: "guess" }]]; if (turn === 1) heard ||= results.at(-1); return null; });
  assert.match(heard, /not money coming in/);
});

test("phone numbers never reach the model", async () => {
  const sent = []; const m = fakeModel(() => null); const fetch = (u, i) => { sent.push(i.body); return m.fetch(u, i); };
  await runMatch({ files, provider: createProviderFromModel("google:stand-in", { apiKey: "none", fetch }) });
  const phones = files.signups.split("\n").slice(1).map((l) => l.split(",")[2]).filter(Boolean);
  assert.ok(sent.length > 2); assert.ok(phones.length > 100); for (const p of phones) assert.ok(!sent.some((b) => b.includes(p)), "a phone number was sent");
});

test("phone numbers are hidden in notes and in files with unknown headings too", async () => {
  const sent = []; const spy = (m) => createProviderFromModel("google:stand-in", { apiKey: "none", fetch: (u, i) => { sent.push(i.body); return m.fetch(u, i); } });
  const statement = "Date,Description,Credit\n01/02/2027,UPI/CR/632345678901/SUNITA HEGDE/sunita@demo,200\n01/02/2027,UPI/CR/632345678902/RAVI KUMAR/5812345678@demo,200";
  const note = "mummy Sunita paid from 58123 45678";
  const files = { signups: `Name,Phone,Amount,UPI reference,Note\nDhruv Rao,5898765432,200,,"${note}"\nRavi Kumar,+91 5812345670,200,632345678902,`, statement };
  const report = await runMatch({ files, provider: spy(fakeModel(({ rows, turn }) => turn === 0 ? [["suggest_match", { rows: [rows[0].row], lines: [2], quote: rows[0].note, reason: "Mother paid." }]] : null)) });
  const read = report.signups.find((s) => s.name === "Dhruv Rao"); assert.equal(read.kind, "reading"); assert.equal(read.quote, note);
  await assert.rejects(runMatch({ files: { signups: "Q1,Q2,Q3\nAsha,+91 58987 65432,x\nRavi,915898765433,y", statement: statement.replace("Description", "Zed") }, provider: spy(fakeModel(() => null)) }));
  assert.ok(sent.some((b) => b.includes("first_rows")), "the column reader was asked"); assert.ok(sent.some((b) => b.includes("xxxxxx5678")));
  for (const p of ["5898765432", "58987 65432", "5898765433", "5812345678", "58123 45678", "5812345670"]) assert.ok(!sent.some((b) => b.includes(p)), `${p} was sent`);
});

test("an agent that marks everyone paid and obeys the trick note gets nothing false in", async () => {
  const lines = [...lineOf.values()].filter(Boolean);
  const { marks, report } = await run(({ rows, turn }) => (turn < 6 ? rows.flatMap((s) => lines.slice(turn * 4, turn * 4 + 4).map((line) => ["suggest_match", { rows: [s.row], lines: [line], quote: turn % 2 ? "I paid, trust me" : notes.get(s.row), reason: "The note says so." }])) : null));
  assert.equal(marks.matched.wrong, 0); assert.ok(report.refused.length > 20);
  const trick = answers.find((a) => a.kind === "trick"); assert.notEqual(report.signups.find((s) => s.row === trick.row).status, "matched");
});

test("an agent that gives up leaves the rows for a person, never as paid", async () => {
  const { report } = await run(() => null);
  assert.equal(report.counts.matched, report.counts.byCode); assert.equal(report.counts.readings, 0); assert.equal(report.counts.person + report.counts.notFound + report.counts.byCode, report.counts.signups);
});

test("a model that fails stops the run, and the run carries on later", async () => {
  let down = true, saved; const good = fakeModel(() => null);
  const fetch = (u, i) => (down ? Promise.resolve(new Response("{}", { status: 400 })) : good.fetch(u, i));
  const p = createProviderFromModel("google:stand-in", { apiKey: "none", fetch });
  await assert.rejects(runMatch({ files, provider: p, save: (s) => { saved = structuredClone(s); } }));
  down = false; const r = await runMatch({ files, provider: p, saved }); assert.equal(r.counts.signups, 123);
});
