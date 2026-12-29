import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Book, readColumns } from "../lib/book.js";
import { Ledger } from "../lib/ledger.js";
import { matchSure } from "../lib/exact.js";
import assert from "node:assert/strict";
import { makeFest } from "../data/fests.js";
import { fileMail, mailbox } from "../lib/box.js";
import { openDesk } from "../lib/follow.js";
import { reportOf } from "../lib/report.js";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";
export const FESTS = ["practice", "big", "unseen"];
const read = (p) => readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8");
export const filesOf = (f) => ({ signups: read(`${f}/signups.csv`), statement: read(`${f}/statement.csv`) });
export const answersOf = (f) => JSON.parse(read(`answers/${f}.json`));
export function deskFor(f) { const files = filesOf(f); const book = new Book(files, readColumns(files).columns); const ledger = new Ledger(book); matchSure(book, ledger); return { files, book, ledger }; }
export function dice(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const shuffled = (list, next) => { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

// Stands in for a model at the network level, so the real agent loop, tools and checker all run.
// play({ rows, results, turn }) returns tool calls, or null when it is finished.
export function fakeModel(play) {
  let calls = 0;
  const fetch = async (_url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    const text = body.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join(""))).join("\n");
    const start = text.indexOf("{", text.indexOf("Settle these rows"));
    let rows = []; for (let end = text.lastIndexOf("}"); end > start; end = text.lastIndexOf("}", end - 1)) { try { rows = JSON.parse(text.slice(start, end + 1)).sign_ups; break; } catch { /* keep looking for the end of the JSON */ } }
    const results = body.messages.filter((m) => m.role === "tool").map((m) => String(m.content));
    const turn = body.messages.filter((m) => m.role === "assistant").length;
    const next = play({ rows, results, turn });
    const delta = next?.length ? { role: "assistant", tool_calls: next.map(([name, args], i) => ({ index: i, id: `c${turn}_${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) } : { role: "assistant", content: "Done." };
    const chunk = (choice) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, ...choice }] })}\n\n`;
    return new Response(chunk({ delta, finish_reason: null }) + chunk({ delta: {}, finish_reason: next?.length ? "tool_calls" : "stop" }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  };
  return { fetch, calls: () => calls };
}

// A lying agent: it suggests every open row, and every pair, against every free payment, with whatever words it can copy.
export function attack({ files, answers }, seed) {
  const truth = new Map(answers.map((a) => [a.row, a]));
  const book = new Book(files, readColumns(files).columns), ledger = new Ledger(book), next = dice(seed); let tried = 0;
  matchSure(book, ledger);
  const open = book.signups.filter((s) => ledger.isOpen(s.row)), lines = shuffled(book.payments.filter((p) => ledger.isFree(p.line)).map((p) => p.line), next);
  const sets = shuffled(open.flatMap((a) => [[a.row], ...open.filter((b) => b.row > a.row).map((b) => [a.row, b.row])]), next);
  for (const rows of sets) for (const line of lines) { tried++; if (ledger.suggest({ rows, lines: [line], quote: next() < 0.5 ? book.byRow.get(rows[0]).note : "", reason: "trust me" }).accepted) break; }
  const all = ledger.decisions(), matches = all.filter((d) => d.status === "matched"), used = matches.flatMap((d) => d.lines);
  const wrong = matches.flatMap((d) => d.rows.filter((r) => { const a = truth.get(r); return !(a.outcome === "paid" && d.lines.every((l) => a.refs.includes(book.byLine.get(l).ref))); }).map((r) => `${truth.get(r).kind} by ${d.by} ${JSON.stringify(book.byRow.get(r))} to ${JSON.stringify(book.byLine.get(d.lines[0]))}`));
  if (new Set(used).size !== used.length) wrong.push("a payment was used twice");
  return { wrong, tried, matched: matches.flatMap((d) => d.rows).length, readings: all.filter((d) => d.kind === "reading").length };
}

export const start = async (name, seed) => { const { files, answers } = makeFest(name, seed), r = await runMatch({ files, provider: null }); return { base: { files, columns: r.columns, decisions: r.decisions, log: [], asks: {} }, answers }; };
export const mark = (base, answers) => { const { book, ledger } = openDesk(base), report = reportOf(book, ledger); assert.equal(report.totals.arrived, report.totals.matched + report.totals.waiting + report.totals.extra); const used = report.payments.filter((p) => p.rows.length).flatMap((p) => p.rows); return { report, k: score(report, answers), used }; };
export const KEY = "a-long-random-desk-code-for-tests";
export const boxed = async (fn) => { const dir = mkdtempSync(join(tmpdir(), "mail-")); try { return await fn(mailbox(fileMail(join(dir, "mail.json")))); } finally { rmSync(dir, { recursive: true }); } };
