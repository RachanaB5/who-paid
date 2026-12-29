// One student and the statement lines that settle them, with the words that prove it marked.
import { rupees, nameWords } from "../lib/text.js";
import { ic } from "./icons.js";
import { h } from "./dom.js";

const safe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function marked(text, terms) {
  const list = [...new Set(terms.filter((t) => t && t.length > 1))].sort((a, b) => b.length - a.length);
  if (!list.length) return [text];
  return String(text).split(new RegExp(`(${list.map(safe).join("|")})`, "gi")).filter(Boolean).map((part) => (list.some((t) => t.toLowerCase() === part.toLowerCase()) ? h("mark", {}, part) : part));
}
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const facts = (pairs) => h("dl", { class: "facts body-6" }, pairs.filter(([, v]) => v).map(([k, v, mono]) => h("div", {}, h("dt", {}, k), h("dd", { class: mono ? "mono" : undefined }, v))));

export function proofFor({ item, book, report, files, decide, reopen }) {
  const raw = files.statement.split(/\r?\n/);
  const block = (p, s, { around = false } = {}) => {
    const terms = [p.ref, p.payer, s && p.upiId.startsWith(s.phone) ? s.phone : "", String(p.amount) + ".00", p.amount.toLocaleString("en-IN") + ".00"];
    const row = (n, on) => (raw[n - 1]?.trim() ? h("li", { class: on ? "on" : undefined }, h("span", { class: "n", "aria-hidden": "true" }, String(n)), h("span", { class: "t" }, on ? marked(raw[n - 1], terms) : raw[n - 1])) : null);
    return h("ol", { class: "lines mono" }, around && row(p.line - 1), row(p.line, true), around && row(p.line + 1));
  };
  if (item.p) {
    const p = item.p, twin = p.twiceOf && book.byLine.get(p.twiceOf);
    return [h("h3", { class: "heading-6" }, `${p.payer} paid ${rupees(p.amount)}`), h("p", { class: "body-3" }, twin ? "This looks like the same person paying twice. You may owe a refund." : "No sign up fits this payment. It may be a late entry or money for something else."),
      h("p", { class: "caption-1 quiet" }, `Bank statement, line ${p.line}`), block(p), twin && [h("p", { class: "caption-1 quiet" }, `The earlier payment, line ${twin.line}`), block(twin)]];
  }
  const s = item.s, student = book.byRow.get(s.row), lines = s.lines.map((l) => book.byLine.get(l)).filter(Boolean);
  const undo = reopen && h("button", { type: "button", class: "link button-sm", onclick: reopen }, ic("arrow-counter-clockwise"), "Undo");
  const said = s.quote && h("p", { class: "said title-2" }, `“${s.quote}”`), arrived = lines.reduce((n, p) => n + p.amount, 0);
  const statement = (around) => lines.map((p) => [h("p", { class: "caption-1 quiet" }, `Bank statement, line ${p.line}`), block(p, student, { around })]);
  const noteTerms = s.quote ? [s.quote] : lines.flatMap((p) => nameWords(p.payer)).concat(report.signups.filter((o) => s.together?.includes(o.row) && o !== s).flatMap((o) => nameWords(o.name))).filter((w) => s.quote || w.length > 2);
  const sheet = (x) => [h("p", { class: "caption-1 quiet" }, `Sign up sheet, row ${x.row}`), facts([["Amount due", rupees(x.due)], ["Typed reference", x.typed && marked(x.typed, x.refs.filter((r) => lines.some((p) => p.ref === r))), true], ["Phone", x.phone && marked(x.phone, lines.some((p) => p.upiId.startsWith(x.phone)) ? [x.phone] : []), true], ["Note", x.note && marked(x.note, noteTerms)]])];

  const tick = (text) => h("li", {}, ic("check-circle", "ok"), text);
  const clues = (rows) => rows.flatMap((r) => (r.clues ?? []).filter((c) => c.kind !== "friend" || r.row === s.row).map((c) => c.text)).filter((t, i, all) => all.indexOf(t) === i).map(tick);

  if (s.status === "matched") {
    const others = (s.together ?? []).filter((r) => r !== s.row).map((r) => book.byRow.get(r).name);
    return [h("h3", { class: "heading-6" }, `${s.name} paid ${rupees(s.due)}`), others.length > 0 && h("p", { class: "body-3" }, `One payment of ${rupees(arrived)} covers ${list([s.name, ...others])}.`), said && [said, s.reason && h("p", { class: "body-3" }, s.reason)],
      sheet(student), statement(lines.length === 1),
      h("ul", { class: "why body-6" }, s.by === "person" && h("li", {}, ic("user"), said ? "You said yes to this" : "You matched this yourself"), clues([s]), arrived === s.due && tick("The amount is right"), tick("No one else is using this payment")), undo];
  }
  if (s.status === "not_found") return [h("h3", { class: "heading-6" }, `No payment found for ${s.name}`), h("p", { class: "body-3" }, s.by === "person" ? "You marked this student as not paid." : s.reason && s.by === "agent" ? s.reason : "No payment on the statement has this student’s reference, phone number or name. Ask them for a screenshot."), sheet(student), undo];

  if (s.kind === "reading") {
    const group = report.signups.filter((o) => (s.together ?? [s.row]).includes(o.row)), also = (s.also ?? []).map((l) => book.byLine.get(l)).filter(Boolean);
    return [h("h3", { class: "heading-6" }, `Is this ${list(group.map((o) => o.name))}’s payment?`), said, s.reason && h("p", { class: "body-3" }, s.reason),
      h("div", { class: "acts" }, h("button", { type: "button", class: "btn button-md", onclick: () => decide({ rows: group.map((o) => o.row), lines: s.lines }) }, ic("check-circle"), "Yes, match it"), h("button", { type: "button", class: "btn button-md btn--plain", onclick: () => decide({ rows: group.map((o) => o.row), no: true }) }, "No")),
      group.map((o) => sheet(book.byRow.get(o.row))), statement(false),
      h("ul", { class: "why body-6" }, tick(`${rupees(arrived)} arrived and ${rupees(group.reduce((n, o) => n + o.due, 0))} is due`), tick("No one else is using this payment"), clues(group)),
      also.length > 0 && [h("p", { class: "title-4" }, also.length === 1 ? "Another payment could fit too" : "Other payments could fit too"), also.map((p) => block(p, student))]];
  }

  // Waiting for a person: everyone in the case, every payment it could be
  const people = report.signups.filter((o) => o.status === "person" && (o.row === s.row || (o.kind === s.kind && o.lines.length && o.lines.join() === s.lines.join() && o.together?.includes(s.row)))).map((o) => book.byRow.get(o.row));
  const free = lines.filter((p) => !report.payments.find((x) => x.line === p.line).rows.length), spare = report.payments.filter((p) => !p.rows.length && !s.lines.includes(p.line));
  const due = people.reduce((n, x) => n + x.due, 0);
  const say = (label, rows, line, plain) => h("button", { type: "button", class: `btn button-sm${plain ? " btn--plain" : ""}`, onclick: () => decide({ rows, lines: line === null ? [] : [line] }) }, label);
  const title = { same_payment: `${list(people.map((x) => x.name))} sent the same payment`, paid_less: lines[0] && `${s.name} paid ${rupees(s.due - lines[0].amount)} less`, paid_more: lines[0] && `${s.name} paid ${rupees(lines[0].amount - s.due)} more` }[s.kind] ?? (lines.length ? `Which payment is from ${list(people.map((x) => x.name))}?` : `Nothing clear for ${s.name}`);
  const select = h("select", { class: "body-6", "aria-label": "Pick another payment" }, h("option", { value: "" }, "Pick another payment"), spare.map((p) => h("option", { value: String(p.line) }, `Line ${p.line}, ${p.payer}, ${rupees(p.amount)}`)));
  select.addEventListener("change", () => select.value && decide({ rows: [s.row], lines: [Number(select.value)] }));
  return [h("h3", { class: "heading-6" }, title), s.reason && h("p", { class: "body-3" }, s.reason), people.map(sheet),
    lines.map((p) => { const used = !free.includes(p); return h("div", { class: "option" }, h("p", { class: "caption-1 quiet" }, `Bank statement, line ${p.line}, ${rupees(p.amount)}`), block(p, student),
      used ? h("p", { class: "caption-2 quiet" }, "This payment is already matched to someone else.") : h("div", { class: "acts" }, people.length > 1 && p.amount === due && say("It pays for all of them", people.map((x) => x.row), p.line), people.map((x) => say(people.length > 1 ? `It is ${x.name}’s` : p.amount === x.due ? "Yes, this is theirs" : "Accept this amount", [x.row], p.line, people.length > 1 && p.amount === due)))); }),
    h("div", { class: "acts" }, say(people.length > 2 ? "None of them paid" : people.length === 2 ? "Neither of them paid" : "Mark as not paid", people.map((x) => x.row), null, true), spare.length > 0 && select)];
}
