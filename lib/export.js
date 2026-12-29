// The report as a spreadsheet. A leading quote stops a cell that starts like a formula from running in Excel.
const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const SAY = { matched: "Paid", person: "Not checked yet", not_found: "No payment found" };
export function reportCsv(report) {
  const line = new Map(report.payments.map((p) => [p.line, p]));
  const rows = [["Sheet row", "Student", "Due", "Result", "Statement line", "Payer", "Amount received", "UPI reference", "Why", "Their answer"]];
  for (const s of report.signups) {
    const ps = s.lines.map((l) => line.get(l)), why = [s.by === "person" ? "Decided by you" : "", s.kind === "cash" && s.status === "matched" ? "Paid in cash" : "", s.quote ? `Student wrote: ${s.quote}` : "", ...s.clues.map((c) => c.text), s.status === "person" ? s.reason : ""].filter(Boolean);
    rows.push([s.row, s.name, s.due, s.kind === "promised" ? "Not paid yet" : SAY[s.status], s.lines.join(" and "), ps.map((p) => p.payer).join(" and "), ps.map((p) => p.amount).join(" and "), ps.map((p) => p.ref).join(" and "), why.join(". "), (s.replies ?? []).join(" / ")]);
  }
  for (const p of report.payments.filter((x) => !x.rows.length && !x.waiting.length)) rows.push(["", "", "", p.twiceOf ? "Paid twice" : "Money with no sign up", p.line, p.payer, p.amount, p.ref, p.twiceOf ? `Same payer and amount as line ${p.twiceOf}` : "", ""]);
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
