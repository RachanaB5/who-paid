// The whole job, marked against true answers: match, ask, read the answers, add a newer statement.  npm run round
// Then the next fest, with and without what was remembered. Without a model key plain rules do the reading.
import { makeFest } from "../data/fests.js";
import { makeNext, makeReplies } from "../data/replies.js";
import { modelFrom } from "../lib/agent.js";
import { lookAgain, openDesk, sendLetters, writeLetters } from "../lib/follow.js";
import { learn } from "../lib/memory.js";
import { reportOf } from "../lib/report.js";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";
import { addStatement } from "../lib/statement.js";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["big", "unseen"], provider = modelFrom();
if (!provider) console.log("No model key found, so plain rules read the notes and the answers.");
const line = (step, k) => ({ step, "settled right": k.matched.right + k.notFound.right, "settled wrong": k.matched.wrong, "suggested right": k.readings.right, "suggested wrong": k.readings.wrong, "left for a person": k.asked.needed + k.asked.knowable });
async function round(name) {
  const { files, answers } = makeFest(name), first = await runMatch({ files, provider }), base = { files, columns: first.columns, decisions: first.decisions, log: [], asks: {} };
  const mark = (truth) => { const { book, ledger } = openDesk(base); return score(reportOf(book, ledger), truth); }, table = [line("First pass", mark(answers))];
  const { saved, letters } = await writeLetters({ desk: openDesk(base), provider }), sent = await sendLetters({ desk: openDesk(base), saved, letters });
  for (const s of sent) base.asks[s.row] = [s];
  const next = makeReplies(name, undefined, sent.map((s) => s.row)); base.log.push(...next.replies.map((r) => ({ t: "reply", row: r.row, text: r.text })));
  base.log.push({ t: "found", decisions: (await lookAgain({ desk: openDesk(base), rows: next.replies.map((r) => r.row), provider })).found }); table.push(line(`After ${next.replies.length} answers to ${sent.length} questions`, mark(next.answers)));
  const old = openDesk(base).book.byLine; base.files = { ...files, statement: addStatement(files.statement, next.statement, base.columns.statement).text }; const fresh = openDesk(base).book.payments.map((p) => p.line).filter((l) => !old.has(l));
  if (fresh.length) { base.log.push({ t: "found", decisions: (await lookAgain({ desk: openDesk(base), fresh, provider })).found }); table.push(line(`After a newer statement, ${fresh.length} new payments`, mark(next.answers))); }
  return { name, total: answers.length, table };
}
async function memory() {
  const { files, answers } = makeFest("practice"), r = await runMatch({ files, provider }), { book, ledger } = openDesk({ files, columns: r.columns, decisions: r.decisions }), truth = new Map(answers.map((a) => [a.row, a]));
  for (const d of ledger.decisions()) if (d.kind === "reading" && d.rows.every((x) => d.lines.every((l) => truth.get(x).refs.includes(book.byLine.get(l).ref)))) ledger.choose({ rows: d.rows, lines: d.lines });
  const known = learn(book, ledger), next = makeNext(), run = async (k) => score(await runMatch({ files: next.files, known: k, provider }), next.answers);
  return { name: `next fest, after ${known.length} payers were confirmed at the last one`, total: next.answers.length, table: [line("Without memory", await run([])), line("With memory", await run(known))] };
}
for (const { name, total, table } of await Promise.all([...names.map(round), memory()])) { console.log(`\n${name}: ${total} sign ups`); console.table(table); }
