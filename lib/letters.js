// Who to ask, what to ask them, and the test every message has to pass before anyone sees it.
import { nameFits, nameWords, references, rupees, sameWord, words } from "./text.js";

export const ROUNDS = 2;
const title = (name) => String(name).trim().split(/\s+/)[0].toLowerCase().replace(/^\p{L}/u, (c) => c.toUpperCase());
const ending = (s) => { const r = references(s.typed).find((x) => x.length >= 11); return r ? r.slice(-4) : ""; };

// One entry per student worth writing to. Code picks them, so nobody is asked about a payment that is already settled,
// and when two students share a payment only the one whose name is not on it gets a message.
export function planAsks(book, ledger, asks = {}) {
  const out = [];
  for (const s of book.signups) {
    const d = ledger.rows.get(s.row), before = asks[s.row] ?? [];
    if (!d || d.status === "matched" || d.kind === "reading" || before.length >= ROUNDS) continue;
    if (before.length && !(s.replies.length >= before.length)) continue; // still waiting for their answer
    if (d.kind === "cash" || (d.kind === "promised" && !d.late)) continue;
    const pays = d.lines.map((l) => book.byLine.get(l)), own = pays.length === 1 && s.refs.includes(pays[0].ref) ? pays[0] : undefined;
    let why = "not_found", facts = {};
    if (d.kind === "same_payment") {
      const others = book.claimants(pays[0].ref).filter((o) => o !== s);
      if (nameFits(s.name, pays[0].payer) && !others.some((o) => nameFits(o.name, pays[0].payer))) continue;
      why = "same_payment";
    } else if (d.kind === "paid_less" && own) { why = "paid_less"; facts = { arrived: own.amount, missing: s.due - own.amount }; }
    else if (d.kind === "paid_more" && own) { why = "paid_more"; facts = { arrived: own.amount }; }
    else if (d.kind === "promised") why = "late"; else if (d.status === "person") why = "unclear";
    out.push({ row: s.row, round: before.length + 1, why, facts, ...(d.next ? { next: d.next } : {}) });
  }
  return out;
}

// A plain message for each case. The agent may write a better one in the student's language.
export function template(s, { why, facts, round = 1, next }) {
  const hi = `Hi ${title(s.name)}, this is the fest team.`, last = ending(s), due = rupees(s.due);
  const send = "Please send the 12 digit UPI reference from your payment app, or the name on the account that paid.";
  if (next) return next;
  if (why === "late") return `${hi} You told us you would pay ${due} later. We cannot see it on our bank statement yet. If you have paid, please send the 12 digit UPI reference from your payment app. If not, tell us when you will.`;
  if (round > 1) return `${hi} Thank you for your answer. We still cannot find your ${due} payment. ${send} If you have not paid yet, that is fine, just tell us when you will.`;
  return {
    same_payment: `${hi} The UPI reference you gave, ending ${last}, was also given by another student. If you paid separately, please send the 12 digit reference of your own payment. If someone paid for you, tell us their name.`,
    paid_less: `${hi} We received ${rupees(facts?.arrived)} of your ${due}. If you already sent the other ${rupees(facts?.missing)}, please send the 12 digit UPI reference of that payment. If not, tell us when you will send it.`,
    paid_more: `${hi} We received ${rupees(facts?.arrived)} from you and your ticket is ${due}. If it also pays for someone else, please tell us their name.`,
    unclear: `${hi} We are not sure which payment is yours. ${send}`,
    not_found: last ? `${hi} We cannot find your ${due} payment. The UPI reference you gave, ending ${last}, is not on our bank statement. Please check it and send it again. If you have not paid yet, tell us when you will.`
      : `${hi} We cannot find your ${due} payment yet. If you paid, ${send.replace("Please", "please")} If you have not paid yet, tell us when you will.`,
  }[why];
}

// Digits written in Hindi or Kannada count as digits too.
const plainDigits = (t) => String(t).replace(/[\u0966-\u096f]/g, (c) => c.charCodeAt(0) - 0x966).replace(/[\u0ce6-\u0cef]/g, (c) => c.charCodeAt(0) - 0xce6);

// Nobody can use a message to send students to another site or another account, not even whoever edits it.
export function letterDanger(text) {
  if (/https?:|www\.|\b[\w-]+\.(com|in|org|net|link|me|io|app)\b/i.test(text)) return "The message must not hold a link.";
  if (/[\w.-]+@[\w.-]+/.test(text)) return "The message must not hold a UPI ID or an email address.";
  return "";
}

// The message goes to a student, so it may hold nothing that code cannot confirm and nothing about anyone else.
export function letterProblem(text, s, { facts } = {}, book) {
  const t = plainDigits(String(text ?? "").trim());
  if (t.length < 30) return "The message is too short to be clear.";
  if (t.length > 480) return "The message is too long. Keep it under 480 characters.";
  const danger = letterDanger(t); if (danger) return danger;
  const typed = references(s.typed), allowed = new Set([s.due, facts?.arrived, facts?.missing, 12].filter(Boolean).map(String));
  for (const n of t.match(/\d[\d,]*/g) ?? []) { const d = n.replace(/,/g, ""); if (!allowed.has(d) && !(d.length >= 4 && typed.some((r) => r.endsWith(d)))) return `The number ${n} is not in this student’s record.`; }
  const said = `${s.name} ${s.words}`, mine = nameWords(said), here = nameWords(t);
  for (const name of [...book.signups.map((o) => o.name), ...book.payments.map((p) => p.payer)]) {
    const parts = words(name).filter((w) => w.length >= 3);
    if (parts.length && !(parts.every((w) => mine.some((v) => sameWord(w, v)))) && parts.every((w) => here.some((v) => v === w)) && (parts.length > 1 || parts[0].length >= 6)) return "The message names someone else. A student must not see another person’s details.";
  }
  return "";
}

// What the writer is told. No payer names and no other students, so there is nothing private to leak.
const WHY = { same_payment: "Another student gave the same UPI reference. Ask if they paid separately, or who paid for them.", paid_less: "Only part of the money arrived.", paid_more: "More money arrived than their ticket costs. Ask if it covers someone else.", unclear: "Several payments could be theirs, or their note does not settle it.", not_found: "No payment on the statement fits them.", late: "They said they would pay later, and it has not arrived yet." };
export const briefFor = (s, ask) => ({ row: s.row, name: title(s.name), due: s.due, ...ask.facts, situation: WHY[ask.why], ...(ending(s) ? { their_reference_ends_with: ending(s) } : {}), they_wrote: s.words, ...(ask.round > 1 ? { second_question: true } : {}) });
