// Marks a report against the true answers. Used by the tests and the measuring script only.
export function score(report, answers) {
  const ref = new Map(report.payments.map((p) => [p.line, p.ref]));
  const out = { total: answers.length, right: 0, wrong: 0, asked: 0, askedNeeded: 0, missed: 0, wrongRows: [], missedRows: [], askedRows: [] };
  const byRow = new Map(report.signups.map((s) => [s.row, s]));
  for (const a of answers) {
    const s = byRow.get(a.row);
    if (s.status === "matched") {
      if (a.outcome === "paid" && a.refs.includes(ref.get(s.lines[0]))) out.right++; else { out.wrong++; out.wrongRows.push(a); }
    } else if (s.status === "not_found") {
      if (a.outcome === "unpaid") out.right++; else { out.missed++; out.missedRows.push(a); }
    } else { out.asked++; if (a.mustAsk || a.personOk || a.outcome === "short") out.askedNeeded++; else out.askedRows.push(a); }
  }
  return out;
}
