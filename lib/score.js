// Marks a report against the true answers. Used by the tests, the measuring script and the page's own samples.
export function score(report, answers) {
  const ref = new Map(report.payments.map((p) => [p.line, p.ref])), byRow = new Map(report.signups.map((s) => [s.row, s]));
  const right = (a, lines) => a.outcome === "paid" && lines.length === (a.split ? a.refs.length : 1) && lines.every((l) => a.refs.includes(ref.get(l)));
  const out = { total: answers.length, matched: { right: 0, wrong: 0 }, readings: { right: 0, wrong: 0 }, notFound: { right: 0, wrong: 0 }, asked: { needed: 0, knowable: 0 }, wrongRows: [], knowableRows: [] };
  const put = (box, ok, a) => { box[ok ? "right" : "wrong"]++; if (!ok) out.wrongRows.push(a); };
  for (const a of answers) {
    const s = byRow.get(a.row);
    // A person said this student paid in cash. No bank line can show that, so it is right only if cash really was their story.
    if (s.status === "matched" && s.kind === "cash") put(out.matched, a.kind === "cash", a);
    else if (s.status === "matched") put(out.matched, right(a, s.lines), a);
    else if (s.status === "not_found") put(out.notFound, a.outcome === "unpaid", a);
    else if (s.kind === "reading") put(out.readings, right(a, s.lines), a);
    else if (a.mustAsk || a.personOk || a.outcome === "short") out.asked.needed++;
    else { out.asked.knowable++; out.knowableRows.push(a); }
  }
  return out;
}
