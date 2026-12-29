// The messages to students: written one after another, read by the organiser, and sent only after a yes.
import { letterDanger } from "../lib/letters.js";
import { ic } from "./icons.js";
import { h } from "./dom.js";

const WHY = { same_payment: "Shares a payment", paid_less: "Paid less", paid_more: "Paid more", unclear: "Payment not clear", not_found: "No payment found", late: "Promised, not here yet" };

// plan holds everyone who will get a message, so the page keeps its shape while the words arrive.
export function letterCards({ plan, items, off, ready, onToggle, onEdit }) {
  const by = new Map(items.map((l) => [l.row, l]));
  return h("div", { class: "letters" }, plan.map(({ row, name, why }) => {
    const l = by.get(row), on = !off.includes(row), id = `m-${row}`;
    const wrong = h("p", { class: "wrong caption-1", role: "alert", id: `e-${row}` }), check = (text) => { const bad = letterDanger(text) || (text.trim().length < 10 ? "The message is empty." : ""); wrong.textContent = bad; return bad; };
    const box = l && h("textarea", { id, class: "body-3", rows: String(Math.ceil(l.text.length / 48) + 1), maxlength: "600", disabled: !ready || !on, "aria-label": `Message to ${name}`, "aria-describedby": `e-${row}`, oninput: (e) => { onEdit(row, e.target.value, check(e.target.value)); } }); if (box) { box.value = l.text; check(l.text); }
    return h("article", { class: "letter", "data-off": String(!on), "data-row": String(row) },
      h("div", { class: "letter-top" }, h("label", { class: "tick title-3" }, h("input", { type: "checkbox", checked: on, disabled: !ready, id: `t-${row}`, onchange: (e) => onToggle(row, e.target.checked) }), h("span", {}, name)), h("span", { class: "caption-2 quiet" }, WHY[why])),
      l ? [box, wrong] : h("div", { class: "bones", "aria-hidden": "true" }, h("i"), h("i"), h("i")));
  }));
}

// For a student who was asked and has not answered: ways to reach them, and a place for an answer that came another way.
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
export function reachFor({ student, ask, sample, onPaste }) {
  const first = student.name.split(" ")[0], link = ask.token && `${location.origin}/reply.html#${ask.token}`, real = /^[6-9]\d{9}$/.test(student.phone);
  const text = `${ask.text}${link ? `\n\nAnswer here: ${link}` : ""}`;
  const copy = h("button", { type: "button", class: "link button-sm", onclick: async () => { try { await navigator.clipboard.writeText(text); say.textContent = "Copied"; setTimeout(() => { say.textContent = "Copy message"; }, 2000); } catch { say.textContent = "Copying is blocked here"; } } }, ic("copy")), say = h("span", { role: "status" }, "Copy message"); copy.append(say);
  const field = h("input", { class: "body-6", id: `p-${student.row}`, placeholder: "Paste what they answered", maxlength: "500", autocomplete: "off" });
  const code = h("div", { class: "qr", hidden: true });
  if (link && !local) import("qrcode-generator").then(({ default: qr }) => { const q = qr(0, "M"); q.addData(link); q.make(); code.innerHTML = q.createSvgTag({ scalable: true, margin: 2 }); code.append(h("p", { class: "caption-2" }, `Scan to answer as ${first}`)); code.hidden = false; }).catch(() => {});
  return h("section", { class: "reach", "aria-label": `Reach ${student.name}` }, h("div", { class: "reach-main" },
    h("p", { class: "verdict title-3" }, ic("clock", "ask"), `Waiting for ${first} to answer`),
    h("div", { class: "acts" }, real && h("a", { class: "btn button-sm", href: `https://wa.me/91${student.phone}?text=${encodeURIComponent(text)}`, target: "_blank", rel: "noreferrer" }, ic("whatsapp-logo"), "Send on WhatsApp"), link && sample && h("a", { class: "btn button-sm", href: `/reply.html#${ask.token}`, target: "_blank", rel: "noreferrer" }, ic("arrow-square-out"), `Answer as ${first}`), copy),
    h("form", { class: "paste", onsubmit: (e) => { e.preventDefault(); if (field.value.trim()) onPaste(field.value.trim()); } }, h("label", { class: "sr", for: field.id }, `${first}’s answer`), field, h("button", { class: "btn btn--plain button-sm", type: "submit" }, "Read it"))), code);
}
