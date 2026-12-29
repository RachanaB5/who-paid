// The book holds both files, finds what each column means, and works out every clue from the files themselves.
import { readTable, splitHeader } from "./csv.js";
import { amountOf, dateOf, digitsOf, editDistance, nameFits, nameWords, references, sameWord, words } from "./text.js";

export const SIGNUP_FIELDS = { name: "student’s name", reference: "payment reference the student typed", phone: "phone number", amount: "amount due, or a ticket name that holds the amount", note: "free text note", time: "when they signed up" };
export const STATEMENT_FIELDS = { details: "description of the payment, with the payer’s name", date: "date", credit: "money in, or one amount marked Cr and Dr", debit: "money out", reference: "UPI reference" };

const HINTS = {
  name: /name|student|participant|attendee/i, reference: /utr|ref|transaction|txn|upi/i, phone: /phone|mobile|whats|contact/i, amount: /amount|fee|due|price|pass|ticket|type/i, note: /note|remark|comment|know|message/i, time: /time|submitted|registered|date|on$/i,
  details: /desc|narration|particular|detail|remark/i, date: /date|posted|txn/i, credit: /credit|deposit|amount|\bcr\b/i, debit: /debit|withdraw|\bdr\b/i,
};
const share = (cells, ok) => { const full = cells.filter(Boolean); return full.length ? full.filter(ok).length / full.length : 0; };
const isPhone = (c) => { const d = digitsOf(c); return (d.length === 10 || (d.length === 12 && d.startsWith("91"))) && /^[+\d\s()-]+$/.test(c); };
const isName = (c) => /^[\p{L} .'-]{3,40}$/u.test(c);
const looks = {
  name: (c) => share(c, isName) * (new Set(c.filter(Boolean)).size > c.length * 0.6 ? 1 : 0.2),
  reference: (c) => share(c, (x) => references(x).some((r) => r.length >= 11)),
  phone: (c) => share(c, isPhone),
  amount: (c) => share(c, (x) => amountOf(x) !== null && amountOf(x) > 0 && !isPhone(x) && references(x).length === 0),
  note: (c) => (c.some((x) => x.split(" ").length >= 4) ? 0.7 : 0.1),
  time: (c) => share(c, (x) => dateOf(x) !== null),
  details: (c) => share(c, (x) => /[a-z]{3}/i.test(x)) * Math.min(1, c.reduce((n, x) => n + x.length, 0) / Math.max(1, c.length) / 20),
  date: (c) => share(c, (x) => dateOf(x) !== null && x.length < 24),
  credit: (c) => share(c, (x) => amountOf(x) !== null && references(x).length === 0),
  debit: (c) => (c.some((x) => !x) && c.every((x) => !x || amountOf(x) !== null) ? 0.6 : 0),
};
const OPTIONAL = { signups: ["phone", "note", "time"], statement: ["debit", "reference"] };

export function guessColumns(kind, header, body) {
  const fields = Object.keys(kind === "signups" ? SIGNUP_FIELDS : STATEMENT_FIELDS);
  const sample = body.slice(0, 200);
  const scores = [];
  for (const f of fields) header.forEach((h, i) => {
    const cells = sample.map((r) => r.cells[i] ?? "");
    const content = looks[f](cells);
    const hinted = HINTS[f].test(h) ? 1 : 0;
    const balance = /balance/i.test(h) ? -3 : 0;
    if (content > 0.25 || (hinted && OPTIONAL[kind].includes(f))) scores.push({ f, i, s: content * 1.2 + hinted + balance });
  });
  const out = {}; const taken = new Set();
  for (const { f, i, s } of scores.sort((a, b) => b.s - a.s)) { if (out[f] !== undefined || taken.has(i) || s < 0.6) continue; out[f] = i; taken.add(i); }
  return out;
}

// Never trust a column choice, ours or the model's: read the rows through it and say what is wrong.
export function columnProblems(kind, columns, body) {
  const cells = (f) => (columns[f] === undefined ? [] : body.map((r) => r.cells[columns[f]] ?? ""));
  const problems = [];
  const need = (f, test, what) => { if (columns[f] === undefined) problems.push(`No column chosen for ${what}.`); else if (share(cells(f), test) < 0.8) problems.push(`Column "${f}" does not hold ${what}.`); };
  if (kind === "signups") {
    need("name", isName, "names");
    need("amount", (x) => amountOf(x) > 0, "amounts");
    if (columns.reference === undefined) problems.push("No column chosen for payment references.");
  } else {
    need("details", (x) => /[a-z]{3}/i.test(x), "payment descriptions");
    need("date", (x) => dateOf(x) !== null, "dates");
    need("credit", (x) => amountOf(x) !== null, "amounts");
  }
  return problems;
}

const BOILER = /^(upi|cr|dr|neft|imps|by transfer.*|to transfer.*|transfer|payment|p2[am]|ifsc)$/i;
const partsOf = (details) => { const text = String(details); return text.split(text.includes("/") ? "/" : text.includes("|") ? "|" : "-").map((p) => p.trim()); };
export const payerOf = (details) => partsOf(details).find((p) => /^[a-z][a-z .']{2,}$/i.test(p) && !BOILER.test(p)) ?? String(details);
const upiIdOf = (details) => (partsOf(details).map((p) => /^[\w.-]+@[a-z]+$/i.exec(p)).find(Boolean) ?? /[\w.]+@[a-z]+/i.exec(details) ?? [""])[0].toLowerCase();

export function tables(files) {
  const s = splitHeader(readTable(files.signups)), b = splitHeader(readTable(files.statement));
  return { signups: s, statement: b };
}

export const hasProblems = (read) => read.problems.signups.length + read.problems.statement.length > 0;
export function readColumns(files, chosen) {
  const t = tables(files);
  const columns = chosen ?? { signups: guessColumns("signups", t.signups.header, t.signups.body), statement: guessColumns("statement", t.statement.header, t.statement.body) };
  const problems = { signups: columnProblems("signups", columns.signups, t.signups.body), statement: columnProblems("statement", columns.statement, t.statement.body) };
  return { columns, problems, headers: { signups: t.signups.header, statement: t.statement.header } };
}

// Words around a reference that say nothing by themselves
const PLAIN = /\b(hi|hello|sir|maam|madam|utr|upi|ref|reference|no|number|id|is|it|its|the|my|this|here|thanks|thank you|ok)\b/gi;

export class Book {
  // known: payers a person confirmed at an earlier fest. They are clues here, never proof.
  constructor(files, columns, known = []) {
    this.known = known;
    const t = tables(files);
    const at = (row, i) => (i === undefined ? "" : row.cells[i] ?? "");
    const c = columns.signups, b = columns.statement;
    this.signups = t.signups.body.map((r) => ({
      row: r.line, name: at(r, c.name), phone: digitsOf(at(r, c.phone)).slice(-10), due: amountOf(at(r, c.amount)) ?? 0,
      typed: at(r, c.reference), refs: references(at(r, c.reference)), note: at(r, c.note), words: at(r, c.note), replies: [], day: dateOf(at(r, c.time)),
    })).filter((s) => s.name);
    this.payments = t.statement.body.map((r) => {
      const details = at(r, b.details), creditCell = at(r, b.credit);
      const amount = amountOf(creditCell);
      const incoming = amount > 0 && !/\bdr\b/i.test(creditCell) && !/^\s*-/.test(creditCell);
      return { line: r.line, day: dateOf(at(r, b.date)), date: at(r, b.date), details, payer: payerOf(details), upiId: upiIdOf(details), amount: amount ?? 0, incoming, ref: [...references(at(r, b.reference)), ...references(details)].find((x) => x.length >= 11) ?? "" };
    }).filter((p) => p.incoming);
    this.byRow = new Map(this.signups.map((s) => [s.row, s]));
    this.byLine = new Map(this.payments.map((p) => [p.line, p]));
    this.byRef = new Map(this.payments.filter((p) => p.ref).map((p) => [p.ref, p]));
  }

  // A reply adds to what the student said. A new reference replaces the old one, unless the old payment was
  // their own first part and the new one tops it up.
  hear(row, text) {
    const s = this.byRow.get(row); if (!s || !String(text ?? "").trim()) return;
    s.replies.push(String(text).trim()); s.words = [s.note, ...s.replies].filter(Boolean).join("\n");
    const given = references(text).filter((r) => r.length >= 11); if (!given.length) return;
    const part = s.refs.filter((r) => { const p = this.byRef.get(r); return p && p.amount < s.due && !given.includes(r) && this.claimants(r).length === 1; });
    s.refs = [...part, ...given]; s.answered = new Set([...(s.answered ?? []), ...given]);
  }
  // Payers the organiser said yes to for this student before, found by the payer's UPI ID.
  knows(s, p) { return p.upiId ? this.known.find((k) => k.upiId === p.upiId && (k.phone && s.phone ? k.phone === s.phone : nameWords(k.student).join() === nameWords(s.name).join())) : undefined; }

  claimants(ref) { return this.signups.filter((s) => s.refs.includes(ref)); }

  // Every clue is computed here, from the two files. The model can point at a payment but cannot add a clue.
  clues(s, p) {
    const found = [];
    if (p.ref && s.refs.includes(p.ref)) found.push({ kind: "reference", strong: true, text: `Same UPI reference, ${p.ref}` });
    else {
      const near = s.refs.find((r) => r.length >= 10 && p.ref && editDistance(r, p.ref) === 1);
      if (near && this.payments.filter((q) => q.ref && editDistance(near, q.ref) <= 1).length === 1) found.push({ kind: "reference_typo", strong: true, text: `The typed reference, ${near}, is one slip away from ${p.ref}` });
    }
    if (s.phone.length === 10 && p.upiId.startsWith(s.phone)) found.push({ kind: "phone", strong: true, text: `The student's phone number is the payer's UPI ID` });
    const ending = this.#endingOf(s);
    if (ending && p.ref.endsWith(ending) && this.payments.filter((q) => q.ref.endsWith(ending)).length === 1) found.push({ kind: "ending", strong: true, text: `The student gave the last ${ending.length} digits, ${ending}`, quote: ending });
    if (nameFits(s.name, p.payer)) found.push({ kind: "name", strong: false, text: `${s.name} fits the payer name ${p.payer}` });
    // Every full word of the payer's name has to be in the note, so "Vikram Naidu" never fits VIKRAM SEN.
    const payerWords = nameWords(p.payer);
    const noted = payerWords.some((w) => w.length >= 4) && payerWords.every((w) => nameWords(s.words).some((v) => sameWord(w, v)));
    if (noted && !nameFits(s.name, p.payer)) found.push({ kind: "note", strong: false, text: `The student named the payer, ${p.payer}`, quote: s.replies.at(-1) ?? s.note });
    const tel = /^\d{10}(?=@)/.exec(p.upiId)?.[0];
    if (tel && tel !== s.phone && digitsOf(s.words.replace(/[a-z]+/gi, "x")).includes(tel)) found.push({ kind: "payer_phone", strong: false, text: "The student gave the phone number this payment came from" });
    const before = this.knows(s, p);
    if (before) found.push({ kind: "remembered", strong: false, text: `You said yes to ${before.payer} paying for ${before.student} before` });
    return found;
  }

  // "ends with 92717": the last digits count when the student says that is what they are.
  #endingOf(s) { if (s.refs.length) return ""; const text = `${s.typed} ${s.words}`; return /end|last/i.test(text) ? /(?<!\d)\d{4,8}(?!\d)/.exec(text)?.[0] ?? "" : ""; }

  // Anything the student wrote that has to be read. "paid", "done" and an app's own transaction number say nothing.
  // "I will pay later" was read once. Until the student says something new, there is nothing more in their words.
  readAlready(s) { return s.promised === s.replies.length; }
  needsReading(s) {
    if (this.readAlready(s)) return false;
    if (s.replies.length) return /\p{L}/u.test(s.replies.join(" ").replace(PLAIN, " "));
    return Boolean(s.note.trim()) || !(s.refs.length || /^\W*(paid|done|yes|ok|completed|sent|sent by|sent via|by|via|gpay|google ?pay|phone ?pe|paytm|upi|na|nil|none|\s|[a-z]?\d+)*\W*$/i.test(s.typed));
  }

  search({ name = "", amount, reference = "", phone = "" } = {}, limit = 6) {
    const refs = references(reference), tel = digitsOf(phone).slice(-10), who = words(name).filter((w) => w.length >= 3);
    return this.payments.map((p) => {
      let score = 0;
      if (refs.some((r) => r === p.ref)) score += 10; else if (refs.some((r) => p.ref && editDistance(r, p.ref) <= 2)) score += 6;
      if (tel.length === 10 && p.upiId.startsWith(tel)) score += 8;
      const payer = words(p.payer + " " + p.upiId.split("@")[0]);
      score += 3 * who.filter((w) => payer.some((v) => sameWord(w, v) || (v.length >= 4 && (w.startsWith(v) || v.startsWith(w))))).length;
      if (score && amount && p.amount === Number(amount)) score += 2;
      return { p, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.p.line - b.p.line).slice(0, limit).map((x) => x.p);
  }

  people(name, limit = 6) {
    const who = words(name).filter((w) => w.length >= 3);
    return this.signups.map((s) => ({ s, n: who.filter((w) => words(s.name).some((v) => sameWord(w, v))).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, limit).map((x) => x.s);
  }
}
