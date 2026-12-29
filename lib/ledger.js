// The ledger decides. A match gets in only when the money adds up and the files themselves support it.
import { nameFits, nameWords, sameWord, rupees } from "./text.js";

const inNote = (note, w) => nameWords(note).some((v) => sameWord(w, v));
const fullNameIn = (note, person) => { const parts = nameWords(person); return parts.length > 1 && parts.every((w) => inNote(note, w)); };

const DAYS = 5;

export class Ledger {
  constructor(book) { this.book = book; this.rows = new Map(); this.lines = new Map(); this.refused = []; }

  load(decisions) { for (const d of decisions) this.#write(d); return this; }
  #write(d) { for (const r of d.rows) this.rows.set(r, d); if (d.status === "matched") for (const l of d.lines) this.lines.set(l, d); return d; }
  isOpen(row) { return this.book.byRow.has(row) && !this.rows.has(row); }
  usedBy(line) { return this.lines.get(line)?.rows; }
  decisions() { return [...new Set(this.rows.values())]; }
  refuse(what, problem) { this.refused.push({ ...what, problem }); return { accepted: false, problem }; }

  // Does this student's note name that student? A full name does. A first name does only when it can mean one person.
  // A shared surname never does.
  #names(from, person) {
    if (fullNameIn(from.note, person.name)) return true;
    const [first] = nameWords(person.name);
    if (!first || !inNote(from.note, first)) return false;
    const near = (o) => o.day === null || from.day === null || Math.abs(o.day - from.day) <= 2;
    return near(person) && !this.book.signups.some((o) => o !== person && o !== from && sameWord(nameWords(o.name)[0] ?? "", first) && (near(o) || fullNameIn(from.note, o.name)));
  }

  match({ rows, line, quote = "", reason = "", by = "agent" }) {
    const what = { rows, line };
    const people = [...new Set(rows ?? [])].map((r) => this.book.byRow.get(r));
    if (!people.length || people.some((s) => !s)) return this.refuse(what, "One of those rows is not in the sign up sheet.");
    const taken = people.find((s) => !this.isOpen(s.row));
    if (taken) return this.refuse(what, `Row ${taken.row} is already settled.`);
    const p = this.book.byLine.get(line);
    if (!p) return this.refuse(what, `Line ${line} is not money coming in on this statement.`);
    if (this.usedBy(line)) return this.refuse(what, `Line ${line} already pays for row ${this.usedBy(line).join(", ")}. One payment cannot be used twice.`);
    if (quote && !people.some((s) => s.note.includes(quote))) return this.refuse(what, "That quote is not in the note. Quote the note exactly or leave it out.");
    const claims = p.ref ? this.book.claimants(p.ref).filter((s) => !people.includes(s)) : [];
    if (claims.length) return this.refuse(what, `Row ${claims.map((s) => s.row).join(", ")} also typed this reference. Match them together if the money covers everyone, or ask a person.`);
    const other = people.map((s) => ({ s, q: s.refs.map((r) => this.book.byRef.get(r)).find((q) => q && q !== p) })).find((x) => x.q);
    if (other) return this.refuse(what, `Row ${other.s.row} typed the reference of line ${other.q.line}, not line ${line}.`);
    const due = people.reduce((n, s) => n + s.due, 0);
    if (p.amount !== due) return this.refuse(what, p.amount < due ? `Line ${line} is ${rupees(p.amount)} but ${rupees(due)} is due, ${rupees(due - p.amount)} less.` : `Line ${line} is ${rupees(p.amount)} but only ${rupees(due)} is due. It may cover someone else too.`);

    const clues = new Map(people.map((s) => [s.row, this.book.clues(s, p)]));
    for (const s of people) {
      const own = clues.get(s.row);
      if (own.some((c) => c.strong)) {
        if (own.every((c) => !c.strong || c.kind === "note") && this.#rivalPayments(p, (q) => this.book.clues(s, q).some((c) => c.kind === "note")).length) return this.refuse(what, `More than one open payment fits the note on row ${s.row}. Ask a person.`);
        continue;
      }
      const friend = people.find((o) => o !== s && clues.get(o.row).length && (this.#names(o, s) || this.#names(s, o)));
      if (friend) { const wrote = this.#names(friend, s); own.push({ kind: "friend", strong: true, text: wrote ? `${friend.name} wrote that they paid for ${s.name}` : `${s.name} wrote that ${friend.name} paid`, quote: wrote ? friend.note : s.note }); continue; }
      if (own.some((c) => c.kind === "name")) {
        if (this.#rivalPayments(p, (q) => nameFits(s.name, q.payer)).length) return this.refuse(what, `More than one open payment of ${rupees(p.amount)} fits ${s.name}. Ask a person.`);
        const rival = this.book.signups.find((o) => !people.includes(o) && this.isOpen(o.row) && o.due === s.due && nameFits(o.name, p.payer));
        if (rival) return this.refuse(what, `This payment fits row ${rival.row}, ${rival.name}, just as well. Ask a person.`);
        if (s.day !== null && p.day !== null && Math.abs(s.day - p.day) > DAYS) return this.refuse(what, `Only the name fits, and the payment is ${Math.abs(s.day - p.day)} days away from the sign up. Ask a person.`);
        continue;
      }
      return this.refuse(what, `Nothing in the files ties row ${s.row}, ${s.name}, to line ${line}. The reference, phone number, name and note all differ.`);
    }
    return { accepted: true, decision: this.#write({ status: "matched", rows: people.map((s) => s.row), lines: [line], by, reason, clues: Object.fromEntries(clues) }) };
  }

  #rivalPayments(p, fits) { return this.book.payments.filter((q) => q !== p && q.amount === p.amount && !this.usedBy(q.line) && fits(q)); }

  ask({ rows, lines = [], question = "", by = "agent" }) {
    const open = [...new Set(rows ?? [])].filter((r) => this.isOpen(r));
    if (!open.length) return { accepted: false, problem: "Those rows are already settled or not in the sheet." };
    const real = [...new Set(lines)].filter((l) => this.book.byLine.has(l));
    return { accepted: true, decision: this.#write({ status: "person", rows: open, lines: real, by, reason: question, kind: this.#kind(open, real) }) };
  }

  // What the person sees is worked out from the files, so it stays true even if the question is worded badly.
  #kind(rows, lines) {
    const people = rows.map((r) => this.book.byRow.get(r)), p = this.book.byLine.get(lines[0]);
    if (!p) return "unclear";
    const sameRef = p.ref && this.book.claimants(p.ref);
    const due = people.reduce((n, s) => n + s.due, 0);
    if (sameRef.length > 1 && p.amount < sameRef.reduce((n, s) => n + s.due, 0)) return "same_payment";
    if (people.length === 1 && people[0].refs.includes(p.ref) && p.amount < due) return "paid_less";
    if (people.length === 1 && people[0].refs.includes(p.ref) && p.amount > due) return "paid_more";
    return "unclear";
  }

  // "Not found" is a claim too, so it is checked: no open payment may carry a real clue for this student.
  notFound({ row, reason = "", by = "agent" }) {
    const s = this.book.byRow.get(row);
    if (!s || !this.isOpen(row)) return { accepted: false, problem: `Row ${row} is already settled or not in the sheet.` };
    const missed = this.book.payments.find((p) => !this.usedBy(p.line) && this.book.clues(s, p).some((c) => c.strong || p.amount === s.due));
    if (missed) return this.refuse({ rows: [row], line: missed.line }, `Look again: line ${missed.line}, ${missed.payer}, ${rupees(missed.amount)}, has a clue for this student.`);
    return { accepted: true, decision: this.#write({ status: "not_found", rows: [row], lines: [], by, reason }) };
  }
}
