// What a student sees: their own question, and one box to answer it.
import { ic } from "./icons.js";
import { h } from "./dom.js";
import { box } from "./talk.js";

const token = location.hash.slice(1), root = document.getElementById("answer"), hi = document.getElementById("hi");
const show = (...kids) => { root.replaceChildren(...kids.flat(Infinity).filter(Boolean)); root.removeAttribute("aria-busy"); };
const broken = (text) => { hi.textContent = "This question is closed"; show(h("p", { class: "body-3" }, text)); };

function page(l) {
  hi.textContent = `Hi ${l.name.split(" ")[0]}, your fest team has a question`;
  const said = l.replies.map((t) => h("div", { class: "said" }, h("p", { class: "caption-2 quiet" }, "You answered"), h("p", { class: "body-3" }, t)));
  const field = h("textarea", { id: "said", class: "body-3", rows: "4", maxlength: "500", required: true, "aria-describedby": "tip wrong" }), wrong = h("p", { class: "wrong caption-1", id: "wrong", role: "alert" }), send = h("button", { class: "btn button-md", type: "submit" }, ic("paper-plane-tilt"), "Send answer");
  const form = h("form", { class: "answer-form", novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const text = field.value.trim(); if (!text) { wrong.textContent = "Write your answer first."; field.focus(); return; }
    send.disabled = true; wrong.textContent = "";
    try { await box({ action: "answer", token, text }); page({ ...l, replies: [...l.replies, text], full: l.replies.length >= 2 }); document.getElementById("thanks")?.focus(); } catch (err) { wrong.textContent = err.status ? err.message : "You seem to be offline. Your answer is still here, so try again."; send.disabled = false; }
  } }, h("label", { class: "title-3", for: "said" }, said.length ? "Add something" : "Your answer"), field, h("p", { class: "caption-2 quiet", id: "tip" }, "Any language is fine. Never share your UPI PIN or a one time code with anyone."), wrong, h("div", {}, send));
  show(h("div", { class: "asked" }, h("p", { class: "body-2" }, l.text)), said, said.length > 0 && h("p", { class: "verdict title-3", id: "thanks", tabindex: "-1" }, ic("check-circle", "ok"), "Thank you. Your fest team can see this now."), !l.full && form, h("p", { class: "caption-2 quiet" }, "Your answer goes to your fest team, and an AI model helps them read it. ", h("a", { href: "/privacy.html" }, "Privacy and terms")));
}
if (!/^[\w-]{22}$/.test(token)) broken("The link is not complete. Open it again from the message your fest team sent.");
else box({ action: "look", token }).then(page).catch((e) => broken(e.status ? e.message : "The page could not be loaded. Check your connection and open the link again."));
