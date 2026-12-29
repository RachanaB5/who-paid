// Three ways to do the same job, marked against the true answers.  npm run measure
import { makeFest } from "../data/fests.js";
import { Book, readColumns } from "../lib/book.js";
import { Ledger } from "../lib/ledger.js";
import { matchSure } from "../lib/exact.js";
import { modelFrom } from "../lib/agent.js";
import { reportOf } from "../lib/report.js";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["big", "unseen"];
const bookOf = (files) => new Book(files, readColumns(files).columns);
const force = (ledger) => ledger.decisions().filter((d) => d.kind === "reading").forEach((d) => ledger.choose({ rows: d.rows, lines: d.lines }));

function referenceOnly(files) { const book = bookOf(files), l = new Ledger(book); for (const s of book.signups) { const p = s.refs.map((r) => book.byRef.get(r)).find(Boolean); if (p && p.amount === s.due) l.match({ rows: [s.row], lines: [p.line] }); } return [book, l]; }
// A good script: everything code can prove, then any payer whose name appears in a note with the right amount.
function script(files) {
  const book = bookOf(files), l = new Ledger(book); matchSure(book, l);
  const open = () => book.signups.filter((s) => l.isOpen(s.row));
  for (const s of open()) for (const p of book.payments) if (l.isOpen(s.row) && l.isFree(p.line) && p.amount === s.due && book.clues(s, p).some((c) => c.kind === "note" || c.kind === "name")) l.suggest({ rows: [s.row], lines: [p.line], quote: s.note });
  for (const p of book.payments) if (l.isFree(p.line)) { const payer = open().find((s) => s.refs.includes(p.ref)); if (!payer) continue; const rows = [payer, ...open().filter((o) => o !== payer && (l.names(payer, o) || l.names(o, payer)))].map((s) => s.row); if (rows.length > 1) l.suggest({ rows, lines: [p.line], quote: payer.note || book.byRow.get(rows[1]).note }); }
  force(l); return [book, l];
}
const row = (name, k) => { const m = { right: k.matched.right + k.readings.right, wrong: k.matched.wrong + k.readings.wrong }; return { way: name, "payments found": m.right, "wrong match": m.wrong, "marked unpaid, wrongly": k.notFound.wrong, "left for a person": k.asked.needed + k.asked.knowable }; };
for (const f of names) {
  const { files, answers } = makeFest(f), provider = modelFrom();
  console.log(`\n${f}: ${answers.length} sign ups, ${answers.filter((a) => a.outcome === "paid").length} of them paid in full`);
  const table = [["Reference only", referenceOnly(files)], ["Good script", script(files)]].map(([n, [b, l]]) => row(n, score(reportOf(b, l), answers)));
  if (provider) { const t = Date.now(), r = await runMatch({ files, provider }), k = score(r, answers); table.push(row("PaidProof", k)); console.table(table); console.log(`Matched without asking: ${k.matched.right} right, ${k.matched.wrong} wrong. Suggested from notes: ${k.readings.right} right, ${k.readings.wrong} wrong. ${Math.round((Date.now() - t) / 1000)} s, ${r.refused.length} refused.`); for (const w of [...k.wrongRows, ...k.knowableRows]) { const s = r.signups.find((x) => x.row === w.row); console.log(`  ${w.kind} row ${w.row}: ${s.status} ${s.kind ?? ""} ${s.lines} | ${s.note} | ${s.reason}`); } }
  else { console.table(table); console.log("No model key found, so the agent was not measured."); }
}
