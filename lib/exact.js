// The part that needs no agent: whatever the two files prove on their own.
import { nameWords, sameWord } from "./text.js";

export function matchSure(book, ledger) {
  const tries = [];
  // The right reference and the right amount. Then a shared reference whose money covers everyone who typed it.
  for (const s of book.signups) { const p = s.refs.map((r) => book.byRef.get(r)).find(Boolean); if (p) tries.push([[s.row], p, "exact"], [book.claimants(p.ref).map((x) => x.row), p, "exact"]); }
  // Then a slip of one digit, a phone number, the last digits, or a full name that fits one person only.
  for (const s of book.signups) for (const p of book.payments) if (p.amount === s.due && book.clues(s, p).some((c) => c.strong || c.kind === "name")) tries.push([[s.row], p, "code"]);
  // A student who paid in parts and gave the reference of each part.
  for (const s of book.signups) if (s.replies.length && s.refs.length > 1) { const ps = s.refs.map((r) => book.byRef.get(r)); if (ps.every(Boolean)) tries.push([[s.row], ps, "code"]); }
  const start = ledger.refused.length;
  for (const [rows, p, by] of tries) { const lines = [p].flat().map((x) => x.line); if (rows.every((r) => ledger.isOpen(r)) && lines.every((l) => ledger.isFree(l))) ledger.match({ rows, lines, by }); }
  // The reference a student sent after we asked is on the statement, but the name on it is new. One yes settles it.
  for (const s of book.signups) if (s.answered && ledger.isOpen(s.row)) for (const p of s.refs.map((r) => book.byRef.get(r)).filter((x) => x && ledger.isFree(x.line) && x.amount === s.due)) if (ledger.isOpen(s.row)) ledger.suggest({ rows: [s.row], lines: [p.line], quote: s.replies.find((t) => t.replace(/\D/g, "").includes(p.ref)) ?? "", by: "code", reason: `${s.name} sent the reference of this payment, but it came from ${p.payer}.` });
  // A payer the organiser confirmed before is worth suggesting, if only one payment and one student fit. A person still says yes.
  for (const s of book.known.length ? book.signups : []) {
    if (!ledger.isOpen(s.row) || s.refs.some((r) => book.byRef.has(r))) continue;
    const fit = book.payments.filter((p) => ledger.isFree(p.line) && p.amount === s.due && book.knows(s, p));
    if (fit.length === 1 && !book.signups.some((o) => o !== s && ledger.isOpen(o.row) && o.due === s.due && book.knows(o, fit[0]))) ledger.suggest({ rows: [s.row], lines: [fit[0].line], by: "memory", reason: `You said yes to ${fit[0].payer} paying for ${s.name} before.` });
  }
  // If nobody wrote anything about a student there is nothing to read, so the agent is not called.
  for (const s of book.signups) {
    if (!ledger.isOpen(s.row) || book.readAlready(s) || !quiet(book, ledger, s)) continue;
    const shared = s.refs.map((r) => book.byRef.get(r)).find((p) => p && ledger.isFree(p.line));
    if (shared) { const all = book.claimants(shared.ref).filter((x) => ledger.isOpen(x.row)); if (all.every((x) => quiet(book, ledger, x))) ledger.ask({ rows: all.map((x) => x.row), lines: [shared.line], by: "code" }); continue; }
    const near = book.payments.filter((p) => ledger.isFree(p.line) && p.amount === s.due && book.clues(s, p).length).map((p) => p.line);
    if (near.length) ledger.ask({ rows: [s.row], lines: near, by: "code" }); else ledger.notFound({ row: s.row, by: "code" });
  }
  ledger.refused.length = start; // These were searches, not claims.
}
const quiet = (book, ledger, s) => !book.needsReading(s) && !book.signups.some((o) => o !== s && o.words && ledger.names(o, s));

// Students who share a reference or name each other belong in one case.
export function openCases(book, ledger) {
  const open = book.signups.filter((s) => ledger.isOpen(s.row));
  const group = new Map(open.map((s) => [s.row, s.row]));
  const root = (r) => { while (group.get(r) !== r) r = group.get(r); return r; };
  const joinUp = (a, b) => group.set(root(a.row), root(b.row));
  const says = (a, b) => { const parts = nameWords(b.name); return parts.length > 1 && parts.every((w) => nameWords(a.words).some((v) => sameWord(v, w))); };
  const first = (a, b) => { const w = nameWords(b.name)[0]; return w && nameWords(a.words).some((v) => sameWord(v, w)) && a.day !== null && b.day !== null && Math.abs(a.day - b.day) <= 1 && /friend|both|same|for me/i.test(a.words + a.typed); };
  for (const a of open) for (const b of open) if (a !== b && (a.refs.some((r) => b.refs.includes(r)) || says(a, b) || first(a, b))) joinUp(a, b);
  const cases = new Map();
  for (const s of open) { const k = root(s.row); cases.set(k, [...(cases.get(k) ?? []), s.row]); }
  return [...cases.values()].sort((a, b) => a[0] - b[0]);
}

export function batches(cases, size = 5) {
  const out = [];
  for (const c of cases) { const last = out.at(-1); if (last && last.flat().length + c.length <= size) last.push(c); else out.push([c]); }
  return out;
}
