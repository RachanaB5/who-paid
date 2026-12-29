// The ledger decides. Three things can happen to a match someone suggests:
//   proven     the files settle it on their own, so it goes in
//   a reading  the money fits, but it rests on what a note means, so a person has to say yes
//   refused    the files say otherwise, and the reason goes back to whoever suggested it
import { nameFits, nameWords, rupees, sameWord, words } from "./text.js";

const inNote = (note, w) => nameWords(note).some((v) => sameWord(w, v));
const DAYS = 5;
const fullNameIn = (note, person) => { const parts = nameWords(person); return parts.length > 1 && parts.every((w) => inNote(note, w)); };
const flat = (t) => String(t ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const total = (list, key) => list.reduce((n, x) => n + x[key], 0);

export class Ledger {
  constructor(book) { this.book = book; this.rows = new Map(); this.lines = new Map(); this.held = new Map(); this.refused = []; }

  // Saved work comes back from a file or a browser, so anything that does not fit these files is dropped.
  load(decisions) {
    for (const d of decisions) {
      const fits = ["matched", "person", "not_found"].includes(d?.status) && d.rows?.length && d.rows.every((r) => this.isOpen(r)) && Array.isArray(d.lines) && d.lines.every((l) => this.book.byLine.has(l) && (d.status !== "matched" || !this.usedBy(l)));
      if (fits) this.#write(d);
    }
    return this;
  }
  #write(d) {
    for (const r of d.rows) this.rows.set(r, d);
    // Saying "I have not paid yet" takes back a reference that was someone else's or is not on the statement.
    if (d.kind === "promised") for (const s of d.rows.map((r) => this.book.byRow.get(r))) { s.refs = s.refs.filter((r) => this.book.byRef.has(r) && this.book.claimants(r).length === 1); s.promised = s.replies.length; }
    if (d.status === "matched") for (const l of d.lines) this.lines.set(l, d); if (d.kind === "reading") for (const l of d.lines) this.held.set(l, d);
    return d;
  }
  isOpen(row) { return this.book.byRow.has(row) && !this.rows.has(row); }
  usedBy(line) { return this.lines.get(line)?.rows; }
  heldBy(line) { const d = this.held.get(line); return d && this.rows.get(d.rows[0]) === d && d.status === "person" ? d.rows : undefined; }
  isFree(line) { return !this.usedBy(line) && !this.heldBy(line); }
  decisions() { return [...new Set(this.rows.values())]; }
  refuse(what, problem) { this.refused.push({ ...what, problem }); return { accepted: false, problem }; }

  // Does this student's note name that student? A full name does. A first name does only when it can mean one person.
  // A shared surname never does.
  names(from, person) {
    if (fullNameIn(from.words, person.name)) return true;
    const [first] = nameWords(person.name);
    if (!first || !inNote(from.words, first)) return false;
    const near = (o) => o.day === null || from.day === null || Math.abs(o.day - from.day) <= 2;
    return near(person) && !this.book.signups.some((o) => o !== person && o !== from && sameWord(nameWords(o.name)[0] ?? "", first) && (near(o) || fullNameIn(from.words, o.name)));
  }

  // What has to hold for any match, whoever suggests it.
  #facts(rows, lines) {
    const people = [...new Set(rows ?? [])].map((r) => this.book.byRow.get(r)), pays = [...new Set(lines ?? [])].map((l) => this.book.byLine.get(l));
    if (!people.length || people.some((s) => !s)) return { problem: "One of those rows is not in the sign up sheet." };
    if (!pays.length || pays.some((p) => !p)) return { problem: "One of those lines is not money coming in on this statement." };
    if (people.length > 1 && pays.length > 1) return { problem: "Match several students to one payment, or one student to several payments, not both at once." };
    const taken = people.find((s) => !this.isOpen(s.row));
    if (taken) return { problem: `Row ${taken.row} is already settled.` };
    for (const p of pays) {
      if (this.usedBy(p.line)) return { problem: `Line ${p.line} already pays for row ${this.usedBy(p.line).join(", ")}. One payment cannot be used twice.` };
      if (this.heldBy(p.line)) return { problem: `Line ${p.line} is already suggested for row ${this.heldBy(p.line).join(", ")}. If it fits this student too, ask a person.` };
      const claims = p.ref ? this.book.claimants(p.ref).filter((s) => !people.includes(s)) : [];
      if (claims.length) return { problem: `Row ${claims.map((s) => s.row).join(", ")} also typed the reference of line ${p.line}. Match them together if the money covers everyone, or ask a person.` };
    }
    for (const s of people) { const q = s.refs.map((r) => this.book.byRef.get(r)).find((x) => x && !pays.includes(x)); if (q) return { problem: `Row ${s.row} typed the reference of line ${q.line}. That line has to be part of the match.` }; }
    const due = total(people, "due"), paid = total(pays, "amount");
    if (paid !== due) return { problem: paid < due ? `${rupees(paid)} arrived but ${rupees(due)} is due, ${rupees(due - paid)} less.` : `${rupees(paid)} arrived but only ${rupees(due)} is due. It may cover someone else too.` };
    return { people, pays };
  }

  // Can the files settle this alone? No note is read here, because code cannot tell "paid" from "will pay".
  #proof(people, pays) {
    const clues = new Map(people.map((s) => [s.row, pays.flatMap((p) => this.book.clues(s, p))]));
    const strong = (s, p) => this.book.clues(s, p).some((c) => c.strong);
    if (people.every((s) => pays.every((p) => strong(s, p)))) { return { clues, proven: !pays.some((p) => this.#owner(people, p)) && !people.some((s) => pays.some((p) => this.#stranger(s, p))) }; }
    const [s] = people, [p] = pays;
    if (people.length > 1 || pays.length > 1 || this.book.needsReading(s)) return { clues };
    // Only the name is left. It has to be a full name, close in time, and fit nobody else.
    const full = words(p.payer).filter((w) => w.length >= 3).length >= 2;
    const named = (o, q) => this.book.clues(o, q).some((c) => c.kind === "name");
    if (!full || !named(s, p) || s.refs.some((r) => r.length >= 11) || (s.day !== null && p.day !== null && (this.book.readAlready(s) ? p.day < s.day : Math.abs(s.day - p.day) > DAYS))) return { clues };
    const rivals = this.#rivals(s, p, "name").length || this.book.signups.some((o) => o !== s && this.isOpen(o.row) && o.due === s.due && named(o, p));
    return { clues, proven: !rivals };
  }
  // A reference can be copied from someone else's screenshot. If the payer's name is another student who is still
  // waiting and has no payment of their own, the reference alone is not enough.
  #owner(people, p) {
    if (people.some((s) => nameFits(s.name, p.payer) || (s.phone.length === 10 && p.upiId.startsWith(s.phone)))) return undefined;
    return this.book.signups.find((o) => !people.includes(o) && this.rows.get(o.row)?.status !== "matched" && !o.refs.some((r) => this.book.byRef.has(r)) && this.book.clues(o, p).some((c) => c.kind === "name" || c.kind === "phone") && !this.names(o, people[0]) && !people.some((s) => this.names(s, o)));
  }
  // After we asked, only a payment in the student's own name or from their own phone counts as proof. A reference to
  // someone else's payment needs a yes, however good the story is.
  #stranger(s, p) { return Boolean(p.ref && s.answered?.has(p.ref)) && !this.book.clues(s, p).some((c) => c.kind === "name" || c.kind === "phone"); }
  #rivals(s, p, kind) { return this.book.payments.filter((q) => q !== p && q.amount === p.amount && !this.usedBy(q.line) && this.book.clues(s, q).some((c) => !kind || c.kind === kind)); }
  #matched(people, pays, by, clues, more = {}) { return { accepted: true, proven: true, decision: this.#write({ status: "matched", rows: people.map((s) => s.row), lines: pays.map((p) => p.line), by, clues: Object.fromEntries(clues), ...more }) }; }

  match({ rows, lines, by = "code" }) {
    const f = this.#facts(rows, lines); if (f.problem) return this.refuse({ rows, lines }, f.problem);
    const { clues, proven } = this.#proof(f.people, f.pays);
    return proven ? this.#matched(f.people, f.pays, by, clues) : this.refuse({ rows, lines }, "The files do not prove this on their own.");
  }

  // The agent's door. A reading needs the student's own words, copied exactly, so a person can judge it at a glance.
  suggest({ rows, lines, quote = "", reason = "", by = "agent" }) {
    const what = { rows, lines }, f = this.#facts(rows, lines); if (f.problem) return this.refuse(what, f.problem);
    const { people, pays } = f, { clues, proven } = this.#proof(people, pays);
    if (proven) return this.#matched(people, pays, by, clues, { reason });
    const said = flat(quote), from = said.length >= 3 && people.find((s) => flat(s.words).includes(said) || flat(s.typed).includes(said));
    if (quote && !from) return this.refuse(what, "Those words are not in the note. Copy the student's words exactly.");
    const byName = people.length === 1 && clues.get(people[0].row).some((c) => c.strong || c.kind === "name" || c.kind === "remembered");
    if (!from && !byName) return this.refuse(what, `Nothing in the files ties row ${people[0].row}, ${people[0].name}, to line ${pays[0].line}. If a note explains it, quote the note. If not, ask a person.`);
    for (const s of people) { const o = people.find((x) => x !== s && (this.names(x, s) || this.names(s, x))); if (o) { const wrote = this.names(o, s); clues.get(s.row).push({ kind: "friend", text: wrote ? `${o.name} names ${s.name} in the note` : `${s.name} names ${o.name} in the note`, quote: wrote ? o.words : s.words }); } }
    const also = people.length === 1 && pays.length === 1 ? this.#rivals(people[0], pays[0]).map((p) => p.line) : [];
    return { accepted: true, proven: false, decision: this.#write({ status: "person", kind: "reading", rows: people.map((s) => s.row), lines: pays.map((p) => p.line), by, reason, clues: Object.fromEntries(clues), ...(from ? { quote: String(quote).trim(), from: from.row } : {}), ...(also.length ? { also } : {}) }) };
  }

  ask({ rows, lines = [], question = "", by = "agent", about, next }) {
    const open = [...new Set(rows ?? [])].filter((r) => this.isOpen(r));
    if (!open.length) return { accepted: false, problem: "Those rows are already settled or not in the sheet." };
    const real = [...new Set(lines)].filter((l) => this.book.byLine.has(l));
    return { accepted: true, decision: this.#write({ status: "person", rows: open, lines: real, by, reason: question, kind: about === "cash" ? "cash" : this.#kind(open, real), ...(next ? { next } : {}) }) };
  }

  // What the person sees is worked out from the files, so it stays true even if the question is worded badly.
  #kind(rows, lines) {
    const people = rows.map((r) => this.book.byRow.get(r)), p = this.book.byLine.get(lines[0]);
    if (!p) return "unclear";
    const sameRef = p.ref ? this.book.claimants(p.ref) : [], due = total(people, "due");
    if (sameRef.length > 1 && p.amount < total(sameRef, "due")) return "same_payment";
    if (people.length === 1 && people[0].refs.includes(p.ref) && p.amount < due) return "paid_less";
    if (people.length === 1 && people[0].refs.includes(p.ref) && p.amount > due) return "paid_more";
    return "unclear";
  }

  // "Not found" is a claim too, so it is checked: no free payment may carry a clue for this student.
  notFound({ row, reason = "", by = "agent" }) {
    const s = this.book.byRow.get(row);
    if (!s || !this.isOpen(row)) return { accepted: false, problem: `Row ${row} is already settled or not in the sheet.` };
    const missed = this.book.payments.find((p) => this.isFree(p.line) && this.book.clues(s, p).some((c) => c.strong || p.amount === s.due));
    if (missed) return this.refuse({ rows: [row], lines: [missed.line] }, `Line ${missed.line}, ${missed.payer}, ${rupees(missed.amount)}, has a clue for this student. Suggest it, or ask a person if the note says otherwise.`);
    return { accepted: true, decision: this.#write({ status: "not_found", rows: [row], lines: [], by, reason }) };
  }

  // "I will pay on Friday" is an answer too. It needs the student's own words, and it is refused if their payment is already here.
  promise({ row, quote = "", reason = "", by = "agent" }) {
    const s = this.book.byRow.get(row), said = flat(quote);
    if (!s || !this.isOpen(row)) return { accepted: false, problem: `Row ${row} is already settled or not in the sheet.` };
    if (said.length < 3 || !flat(s.words).includes(said)) return this.refuse({ rows: [row], lines: [] }, "Those words are not from the student. Copy their words exactly.");
    const here = this.book.payments.find((p) => this.isFree(p.line) && this.book.clues(s, p).some((c) => c.strong) && !(p.ref && this.book.claimants(p.ref).length > 1));
    if (here) return this.refuse({ rows: [row], lines: [here.line] }, `Line ${here.line}, ${here.payer}, ${rupees(here.amount)}, already points to this student.`);
    return { accepted: true, decision: this.#write({ status: "not_found", kind: "promised", rows: [row], lines: [], by, reason, quote: String(quote).trim(), from: row }) };
  }

  // Opens rows again because something new arrived. A match is never undone here, only a person can do that.
  release(rows) {
    const free = [];
    for (const r of new Set(rows)) {
      const old = this.rows.get(r); if (!old || old.status === "matched") continue;
      this.rows.delete(r); free.push(r);
      const rest = old.rows.filter((x) => x !== r && this.rows.get(x) === old);
      if (rest.length) this.#write({ ...old, rows: rest, ...(old.kind === "reading" ? { kind: "unclear", quote: undefined, from: undefined } : {}) });
    }
    return free;
  }
  // Results of a later look, made on the server or in this browser. They replace what was waiting, never a match.
  replace(decisions) {
    for (const d of Array.isArray(decisions) ? decisions : []) { if (!Array.isArray(d?.rows) || d.rows.some((r) => this.rows.get(r)?.status === "matched")) continue; if (d.status === "matched" && !d.lines?.every?.((l) => this.book.byLine.has(l) && !this.usedBy(l))) continue; this.release(d.rows); this.load([d]); }
    return this;
  }

  // A person can say yes to what the agent may not, but one payment still pays only once.
  choose({ rows, lines = [], no = false, cash = false }) {
    const old = this.rows.get(rows[0]); if (!old) return { accepted: false, problem: "That row is not in the sheet." };
    if (cash) return { accepted: true, decision: this.#write({ status: "matched", kind: "cash", rows, lines: [], by: "person", reason: "", clues: {} }) };
    if (no) return { accepted: true, decision: this.#write({ ...old, kind: "unclear", quote: undefined, reason: "", lines: old.also ?? [], also: undefined, declined: old.lines }) };
    const used = lines.find((l) => !this.book.byLine.has(l) || this.usedBy(l));
    if (used !== undefined) return { accepted: false, problem: `Line ${used} already pays for row ${this.usedBy(used)?.join(", ")}.` };
    const rest = (old?.rows ?? []).filter((r) => !rows.includes(r));
    if (rest.length) this.#write({ ...old, kind: old.kind === "reading" ? "unclear" : old.kind, rows: rest, lines: old.lines.filter((l) => !lines.includes(l)) });
    const pays = lines.map((l) => this.book.byLine.get(l));
    const clues = Object.fromEntries(rows.map((r) => [r, old?.clues?.[r] ?? pays.flatMap((p) => this.book.clues(this.book.byRow.get(r), p))]));
    return { accepted: true, decision: this.#write({ status: lines.length ? "matched" : "not_found", rows, lines, by: "person", reason: old?.kind === "reading" ? old.reason : "", clues, ...(old?.kind === "reading" && lines.length ? { quote: old.quote, from: old.from } : {}) }) };
  }
}
