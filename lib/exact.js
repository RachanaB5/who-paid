// The easy part, done by plain code: one student, one reference, the right amount.
import { nameWords, sameWord } from "./text.js";

export function matchExact(book, ledger) {
  const decisions = [];
  for (const s of book.signups) {
    const p = s.refs.map((r) => book.byRef.get(r)).find(Boolean);
    if (!p || p.amount !== s.due || book.claimants(p.ref).length > 1 || ledger.usedBy(p.line)) continue;
    const r = ledger.match({ rows: [s.row], line: p.line, by: "exact" });
    if (r.accepted) decisions.push(r.decision);
  }
  return decisions;
}

// Students who share a reference or name each other belong in one case.
export function openCases(book, ledger) {
  const open = book.signups.filter((s) => ledger.isOpen(s.row));
  const group = new Map(open.map((s) => [s.row, s.row]));
  const root = (r) => { while (group.get(r) !== r) r = group.get(r); return r; };
  const joinUp = (a, b) => group.set(root(a.row), root(b.row));
  const says = (a, b) => { const parts = nameWords(b.name); return parts.length > 1 && parts.every((w) => nameWords(a.note).some((v) => sameWord(v, w))); };
  const first = (a, b) => { const w = nameWords(b.name)[0]; return w && nameWords(a.note).some((v) => sameWord(v, w)) && a.day !== null && b.day !== null && Math.abs(a.day - b.day) <= 1 && /friend|both|same|for me/i.test(a.note + a.typed); };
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
