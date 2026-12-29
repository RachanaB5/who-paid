// Turns the ledger into what an organiser needs: every rupee and every sign up in exactly one place.
export function reportOf(book, ledger, refused = [], modelUsed = false) {
  const decisions = ledger.decisions();
  const clueList = (d, row) => (d.clues?.[row] ?? []).map(({ kind, text, quote }) => ({ kind, text, ...(quote ? { quote } : {}) }));
  const signups = book.signups.map((s) => {
    const d = ledger.rows.get(s.row);
    return { row: s.row, name: s.name, due: s.due, typed: s.typed, note: s.note, status: d?.status ?? "person", lines: d?.lines ?? [], together: d?.rows.length > 1 ? d.rows : undefined, by: d?.by, reason: d?.reason ?? "", kind: d?.kind, ...(s.replies.length ? { replies: s.replies } : {}), ...(d?.late ? { late: true } : {}), ...(d?.quote ? { quote: d.quote, from: d.from } : {}), ...(d?.also ? { also: d.also } : {}), clues: d ? clueList(d, s.row) : [] };
  });
  const payments = book.payments.map((p) => {
    const rows = ledger.usedBy(p.line);
    const waiting = decisions.filter((d) => d.status === "person" && d.lines.includes(p.line)).flatMap((d) => d.rows);
    const twin = rows ? null : book.payments.find((q) => q !== p && q.upiId && q.upiId === p.upiId && q.amount === p.amount && ledger.usedBy(q.line));
    return { line: p.line, date: p.date, payer: p.payer, upiId: p.upiId, amount: p.amount, ref: p.ref, details: p.details, rows: rows ?? [], waiting: rows ? [] : [...new Set(waiting)].sort((a, b) => a - b), ...(twin ? { twiceOf: twin.line } : {}) };
  });
  const sum = (list) => list.reduce((n, p) => n + p.amount, 0);
  const matched = payments.filter((p) => p.rows.length), waiting = payments.filter((p) => !p.rows.length && p.waiting.length), extra = payments.filter((p) => !p.rows.length && !p.waiting.length);
  const count = (st) => signups.filter((s) => s.status === st).length;
  return {
    totals: { arrived: sum(payments), matched: sum(matched), waiting: sum(waiting), extra: sum(extra), due: signups.reduce((n, s) => n + s.due, 0), notFound: signups.filter((s) => s.status === "not_found").reduce((n, s) => n + s.due, 0) },
    counts: { signups: signups.length, payments: payments.length, matched: count("matched"), byCode: signups.filter((s) => s.status === "matched" && s.by !== "person" && s.by !== "agent").length, readings: signups.filter((s) => s.kind === "reading" && s.status === "person").length, person: count("person"), notFound: count("not_found"), extra: extra.length },
    signups, payments, refused, modelUsed,
  };
}
