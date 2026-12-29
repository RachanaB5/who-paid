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

const paper = (kind, attrs, ...kids) => h("div", { class: `paper ${kind}`, ...attrs }, ...kids);
const top = (name, amount) => h("p", { class: "paper-top title-3" }, h("span", {}, name), h("span", { class: "num" }, rupees(amount)));

// Returns the question, the slips and payments joined by a thread, the reasons, and the buttons that settle it.
export function proofFor({ item, book, report, files, decide, reopen, asks = [], reach = null }) {
  const raw = files.statement.split(/\r?\n/);
  const pay = (p, s, foot) => {
    const terms = [p.ref, p.payer, s && p.upiId.startsWith(s.phone) ? s.phone : "", String(p.amount) + ".00", p.amount.toLocaleString("en-IN") + ".00"];
    return paper("pay", { "data-line": String(p.line) }, top(p.payer, p.amount), h("p", { class: "caption-2 quiet" }, `Bank statement, line ${p.line}, ${p.date}`), h("p", { class: "raw mono caption-5" }, marked(raw[p.line - 1] ?? "", terms)), foot);
  };
  const slip = (x, lines, noteTerms = []) => {
    const paid = lines.map((l) => book.byLine.get(l)).filter(Boolean);
    return paper("slip", { "data-to": lines.join(" ") }, top(x.name, x.due), h("p", { class: "caption-2 quiet" }, `Sign up sheet, row ${x.row}`), x.note && h("p", { class: "wrote body-3" }, "“", marked(x.note, noteTerms), "”"), talk(x, noteTerms),
      facts([["Reference", x.typed && marked(x.typed, x.refs.filter((r) => paid.some((p) => p.ref === r))), true], ["Phone", x.phone && marked(x.phone, paid.some((p) => p.upiId.startsWith(x.phone)) ? [x.phone] : []), true]]));
  };
  // What we asked this student and what they answered, in order
  const talk = (x, terms) => { const mine = x.row === item.s?.row ? asks : []; const lines = Array.from({ length: Math.max(mine.length, x.replies.length) }, (_, i) => [mine[i] && h("div", {}, h("dt", { class: "caption-2 quiet" }, "We asked"), h("dd", { class: "body-6" }, mine[i].text)), x.replies[i] && h("div", {}, h("dt", { class: "caption-2 quiet" }, "They answered"), h("dd", { class: "wrote body-3" }, "“", marked(x.replies[i], terms), "”"))]); return lines.length > 0 && h("dl", { class: "talk" }, lines); };
  const blank = (text) => h("p", { class: "paper blank body-6" }, text);
  const pairing = (state, slips, pays) => h("div", { class: "pairing", "data-state": state }, h("div", { class: "col" }, slips), h("div", { class: "col" }, pays));
  const ask = (text) => h("h3", { class: "heading-5" }, text), because = (text) => text && h("p", { class: "body-3" }, text), bar = (...kids) => h("div", { class: "decide" }, ...kids);
  const tick = (text) => h("li", { class: "verdict" }, ic("check-circle", "ok"), text);
  const clues = (rows, me) => rows.flatMap((r) => (r.clues ?? []).filter((c) => c.kind !== "friend" || r.row === me).map((c) => c.text)).filter((t, i, all) => all.indexOf(t) === i).map(tick);

  if (item.p) {
    const p = item.p, twin = p.twiceOf && book.byLine.get(p.twiceOf);
    return [ask(`${p.payer} sent ${rupees(p.amount)}`), because(twin ? "This looks like the same person paying twice. You may owe a refund." : "No sign up fits this payment. It may be a late entry or money for something else."), pairing("waiting", blank("No sign up for this payment"), [pay(p), twin && pay(twin, null, h("p", { class: "caption-2 quiet" }, "The earlier payment, already matched"))])];
  }
  const s = item.s, student = book.byRow.get(s.row), lines = s.lines.map((l) => book.byLine.get(l)).filter(Boolean), arrived = lines.reduce((n, p) => n + p.amount, 0);
  const group = report.signups.filter((o) => (s.together ?? [s.row]).includes(o.row)), first = [...group].sort((a, b) => (b.row === s.row) - (a.row === s.row));
  const terms = s.quote ? [s.quote] : lines.flatMap((p) => nameWords(p.payer)).concat(group.filter((o) => o !== s).flatMap((o) => nameWords(o.name))).filter((w) => w.length > 2);
  const slips = (all) => all.map((o) => slip(book.byRow.get(o.row), s.lines, terms));
  const undo = reopen && bar(h("button", { type: "button", class: "btn button-md btn--plain", onclick: reopen }, ic("arrow-u-up-left"), "Undo your choice"));

  if (s.status === "matched") {
    const others = first.filter((o) => o !== s).map((o) => o.name);
    if (s.kind === "cash") return [ask(`${s.name} paid ${rupees(s.due)} in cash`), because("You said so. It is not on the bank statement."), pairing("matched", slips([s]), blank("Paid in cash, so there is no bank line")), undo];
    return [ask(`${s.name} paid ${rupees(s.due)}`), others.length > 0 && because(`One payment of ${rupees(arrived)} covers ${list([s.name, ...others])}.`), s.quote && because(s.reason),
      pairing("matched", slips(first), lines.map((p) => pay(p, student))),
      h("ul", { class: "why body-6" }, s.by === "person" && h("li", { class: "verdict" }, ic("user"), s.quote ? "You said yes to this" : "You matched this yourself"), clues([s], s.row), arrived === s.due && tick("The amount is right"), tick("No one else is using this payment")), undo];
  }
  if (s.kind === "promised") return [ask(`${s.name} has not paid yet`), because(s.late ? "They said they would pay later, and it is not on the newer statement either." : s.reason || "They say so in their own words. Add a newer statement later to see if it arrived."), pairing("waiting", slips([s]), blank("Nothing to match yet")), reach, bar(h("button", { type: "button", class: "btn button-md btn--plain", onclick: () => decide({ rows: [s.row], lines: [], cash: true }) }, ic("money"), "They paid in cash"))];
  if (s.status === "not_found") return [ask(`No payment found for ${s.name}`), because(s.by === "person" ? "You marked this student as not paid." : s.reason && s.by === "agent" ? s.reason : `No payment on the statement has this student’s reference, phone number or name.${reach ? "" : " Ask them about it."}`), pairing("waiting", slips([s]), blank("Nothing on the statement fits")), reach, undo];

  if (s.kind === "reading") {
    const also = (s.also ?? []).map((l) => book.byLine.get(l)).filter(Boolean), rows = group.map((o) => o.row);
    const act = (label, icon, key, choice, plain) => h("button", { type: "button", class: `btn button-md main${plain ? " btn--plain" : ""}`, "data-key": key, "aria-keyshortcuts": key.toUpperCase(), onclick: () => decide(choice) }, ic(icon), label, h("kbd", { "aria-hidden": "true" }, key.toUpperCase()));
    return [ask(lines.length > 1 ? `Are these ${list(group.map((o) => o.name))}’s payments?` : `Is this ${list(group.map((o) => o.name))}’s payment?`), because(s.reason),
      pairing("waiting", slips(first), lines.map((p) => pay(p, student))),
      h("ul", { class: "why body-6" }, tick(`${rupees(arrived)} arrived and ${rupees(group.reduce((n, o) => n + o.due, 0))} is due`), tick("No one else is using this payment"), clues(group, s.row)),
      also.length > 0 && [h("p", { class: "title-3" }, also.length === 1 ? "Another payment could fit too" : "Other payments could fit too"), h("div", { class: "pairing" }, also.map((p) => pay(p, student)))],
      bar(act("Yes, match it", "check", "y", { rows, lines: s.lines }), act("No", "x", "n", { rows, no: true }, true))];
  }

  // Waiting for a person: everyone in the case, every payment it could be
  const people = report.signups.filter((o) => o.status === "person" && (o.row === s.row || (o.kind === s.kind && o.lines.length && o.lines.join() === s.lines.join() && o.together?.includes(s.row)))).map((o) => book.byRow.get(o.row));
  const free = lines.filter((p) => !report.payments.find((x) => x.line === p.line).rows.length), spare = report.payments.filter((p) => !p.rows.length && !s.lines.includes(p.line));
  const due = people.reduce((n, x) => n + x.due, 0);
  const say = (label, rows, line, plain) => h("button", { type: "button", class: `btn button-sm${plain ? " btn--plain" : ""}`, onclick: () => decide({ rows, lines: line === null ? [] : [line] }) }, label);
  const title = { same_payment: `${list(people.map((x) => x.name))} sent the same payment`, paid_less: lines[0] && `${s.name} paid ${rupees(s.due - lines[0].amount)} less`, cash: `${s.name} says they paid in cash`, paid_more: lines[0] && `${s.name} paid ${rupees(lines[0].amount - s.due)} more` }[s.kind] ?? (lines.length ? `Which payment is from ${list(people.map((x) => x.name))}?` : `Nothing clear for ${s.name}`);
  const select = h("select", { class: "body-6", "aria-label": "Pick another payment" }, h("option", { value: "" }, "Pick another payment"), spare.map((p) => h("option", { value: String(p.line) }, `Line ${p.line}, ${p.payer}, ${rupees(p.amount)}`)));
  select.addEventListener("change", () => select.value && decide({ rows: [s.row], lines: [Number(select.value)] }));
  const foot = (p) => (!free.includes(p) ? h("p", { class: "caption-2 quiet" }, "This payment is already matched to someone else.") : h("div", { class: "acts" }, people.length > 1 && p.amount === due && say("It pays for all of them", people.map((x) => x.row), p.line), people.map((x) => say(people.length > 1 ? `It is ${x.name}’s` : p.amount === x.due ? "Yes, this is theirs" : "Accept this amount", [x.row], p.line, people.length > 1))));
  return [ask(title), because(s.reason || (s.kind === "cash" ? "A bank statement cannot show cash. Ask whoever collected it." : "")), pairing("waiting", people.map((x) => slip(x, s.lines, terms)), lines.length ? lines.map((p) => pay(p, student, foot(p))) : blank(s.kind === "cash" ? "Cash is not on the statement" : "No payment stands out. Pick one below, or mark this student as not paid.")), reach,
    bar(s.kind === "cash" && h("button", { type: "button", class: "btn button-md", onclick: () => decide({ rows: [s.row], lines: [], cash: true }) }, ic("money"), "Yes, cash was paid"), h("button", { type: "button", class: "btn button-md btn--plain", onclick: () => decide({ rows: people.map((x) => x.row), lines: [] }) }, ic("x"), people.length > 2 ? "None of them paid" : people.length === 2 ? "Neither of them paid" : "Mark as not paid"), spare.length > 0 && select)];
}
