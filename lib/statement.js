// Adds a newer bank statement to the one already in use. Only payments that are not there yet are added, always at the
// end, so every line number people have seen stays the same.
import { pickSeparator, readTable, splitHeader } from "./csv.js";
import { references } from "./text.js";

const same = (a, b) => a.length === b.length && a.every((x, i) => x.trim().toLowerCase() === b[i].trim().toLowerCase());
export function addStatement(oldText, newText, columns) {
  const a = splitHeader(readTable(oldText)), b = splitHeader(readTable(newText));
  if (!same(a.header, b.header)) return { problem: "This statement has different columns from the first one. Download it from the same bank page, in the same format." };
  // The same payment has the same reference, date and amounts in both files. A running number or balance may differ.
  const cell = (r, i) => (i === undefined ? "" : String(r.cells[i] ?? "").trim());
  const mark = (r) => [cell(r, columns.date), references([cell(r, columns.reference), cell(r, columns.details)].join(" ")).find((x) => x.length >= 11) ?? cell(r, columns.details), cell(r, columns.credit), cell(r, columns.debit)].join("|");
  const have = new Map(); for (const r of a.body) have.set(mark(r), (have.get(mark(r)) ?? 0) + 1);
  const fresh = b.body.filter((r) => { const k = mark(r), n = have.get(k) ?? 0; if (n) have.set(k, n - 1); return !n; });
  if (!fresh.length) return { text: oldText, added: 0 };
  const sep = pickSeparator(oldText.replace(/^\uFEFF/, ""));
  const quote = (v) => { const s = String(v ?? ""); return s.includes(sep) || /["\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return { text: `${oldText.replace(/\s*$/, "")}\n${fresh.map((r) => r.cells.map(quote).join(sep)).join("\n")}\n`, added: fresh.length };
}
