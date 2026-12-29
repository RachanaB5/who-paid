// What is worth remembering from one fest to the next: a payer who is not a student, and who they paid for.
// Only confirmed matches are remembered, and what is remembered can only suggest. A person still says yes.
import { nameFits } from "./text.js";

const same = (a, b) => a.upiId === b.upiId && a.student === b.student && a.phone === b.phone;
export function learn(book, ledger, known = [], when = Date.now()) {
  const out = [...known];
  for (const d of ledger.decisions()) {
    if (d.status !== "matched" || d.lines.length !== 1) continue;
    const p = book.byLine.get(d.lines[0]);
    if (!p?.upiId || book.signups.some((o) => nameFits(o.name, p.payer) || (o.phone && p.upiId.startsWith(o.phone)))) continue;
    for (const s of d.rows.map((r) => book.byRow.get(r))) { const fact = { upiId: p.upiId, payer: p.payer, student: s.name, phone: s.phone, when }; if (!out.some((k) => same(k, fact))) out.push(fact); }
  }
  return out.slice(-500);
}
export const forget = (known, fact) => known.filter((k) => !same(k, fact));
// Saved facts come back from a browser, so only the parts that are used are kept.
export const cleanKnown = (list) => (Array.isArray(list) ? list : []).slice(-500).filter((k) => k && typeof k.upiId === "string" && typeof k.payer === "string" && typeof k.student === "string").map((k) => ({ upiId: k.upiId.slice(0, 80), payer: k.payer.slice(0, 80), student: k.student.slice(0, 80), phone: String(k.phone ?? "").slice(0, 12), when: Number(k.when) || 0 }));
