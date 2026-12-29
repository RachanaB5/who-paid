// The desk: add two files, watch the payments get matched, ask the students who are not clear, and check the proof.
import { Book, SIGNUP_FIELDS, STATEMENT_FIELDS, hasProblems, readColumns } from "../lib/book.js";
import { reportOf } from "../lib/report.js";
import { reportCsv } from "../lib/export.js";
import { rupees } from "../lib/text.js";
import { ledgerAfter, ledgerFrom, lettersIn } from "../lib/saved.js";
import { planAsks } from "../lib/letters.js";
import { learn, forget as unlearn } from "../lib/memory.js";
import { addStatement } from "../lib/statement.js";
import { score } from "../lib/score.js";
import { makeFest } from "../data/fests.js";
import { makeNext, makeReplies } from "../data/replies.js";
import { ic } from "./icons.js";
import { h, plural } from "./dom.js";
import { forget, keep, keepKnown, recall, recallKnown } from "./keep.js";
import { letterCards, reachFor } from "./letters.js";
import { proofFor } from "./proof.js";
import { box, sayError, work } from "./talk.js";
import { tie } from "./threads.js";

const SIZES = { practice: "Small sample", big: "Large sample", next: "Next fest" };
const list2 = (names) => [...new Set(names)].join(" and ");
export const CASES = {
  same_payment: "Sent the same payment as someone else", paid_less: "Paid less than what is due", paid_more: "Paid more than what is due", unclear: "Not clear which payment is theirs", cash: "Says they paid in cash",
};
// How the waiting students are grouped, quickest first
const GROUPS = [["Only a yes or no", ["reading"]], ["One payment, more than one student", ["same_payment"]], ["The amount is off", ["paid_less", "paid_more"]], ["Paid in cash", ["cash"]], ["Not clear", ["unclear"]], ["Waiting for their answer", ["asked"]]];
const groupOf = (kind) => { const i = GROUPS.findIndex(([, kinds]) => kinds.includes(kind)); return i < 0 ? 4 : i; };
const secret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_");
const sampleOf = ({ size, seed }) => (size === "next" ? makeNext() : makeFest(size, seed ?? undefined));

export function startDesk(root) {
  let run = fresh(), stop, view = "person", chosen = null, shown = 60, find = "", feed = [], message = "", model = null, mail = false, busy = null, strip = null;
  const known = { sample: [], own: [] }, kindOf = () => (run.source ? "sample" : "own");
  let book = null, ledger = null, cells = new Map(), before = -1, order = [], drawn = null;
  const narrow = matchMedia("(max-width: 899px)"), title = (text, cls = "") => h("h2", { class: `heading-3 ${cls}`.trim(), id: "match-h" }, text);

  function fresh(size = "practice", seed) { return { stage: "ready", ...sampleFiles(size, seed), saved: null, decisions: [], refused: [], log: [], n: 0, asks: {}, desk: secret(), letters: null, look: null }; }
  function sampleFiles(size, seed) { const source = { size, seed: seed ?? null }; return { source, files: sampleOf(source).files, names: { signups: "sample signups.csv", statement: "sample statement.csv" }, columns: null }; }
  // A sample saved by an older version of this page no longer fits the answers made now, so it is not marked.
  const answers = () => {
    if (!run.source) return null; const f = sampleOf(run.source); if (f.files.signups !== run.files.signups || !run.files.statement.startsWith(f.files.statement.trimEnd())) return null;
    return run.source.asked ? makeReplies(run.source.size, run.source.seed ?? undefined, run.source.asked).answers : f.answers;
  };
  const remember = () => keep({ ...run, stage: { running: "stopped", writing: "unsent" }[run.stage] ?? run.stage });
  const note = (e) => { const x = { ...e, n: ++run.n }; run.log.push(x); return x; };

  function readBook() {
    book = ledger = null;
    if (!run.files.signups || !run.files.statement) return null;
    try { const read = readColumns(run.files, run.columns ?? undefined); if (!hasProblems(read)) book = new Book(run.files, read.columns, run.known ?? known[kindOf()]); return read; } catch { return { broken: true }; }
  }
  function settle() {
    ledger = ledgerAfter(book, run.decisions, run.log);
    // A payer who turned out to be a parent or a shop is worth remembering for the next fest.
    const kind = kindOf(), next = learn(book, ledger, run.known ?? []), mark = (l) => l.map((k) => `${k.upiId} ${k.student}`).join(); if (mark(next) !== mark(known[kind])) { known[kind] = next; keepKnown(kind, next); }
    return reportOf(book, ledger, run.refused, run.modelUsed);
  }

  // ---- matching
  async function go() {
    stop = new AbortController(); const mine = stop; run.stage = "running"; run.known ??= known[kindOf()]; message = ""; feed = []; draw();
    try {
      const m = await work({ files: run.files, columns: run.columns ?? undefined, known: run.known, saved: run.saved }, { signal: mine.signal, step, save: (state) => { if (mine === stop) { run.saved = state; return remember(); } } });
      if (mine !== stop || run.stage !== "running") return;
      if (m.type === "columns") { run.stage = "columns"; run.columns = m.read.columns; }
      else { Object.assign(run, { stage: "done", saved: null, decisions: m.decisions, refused: m.refused, columns: m.columns, modelUsed: m.modelUsed }); view = "person"; chosen = null; shown = 60; }
    } catch (e) { if (mine !== stop || run.stage !== "running") return; run.stage = run.saved ? "stopped" : "failed"; message = sayError(e); }
    await remember(); draw();
  }

  // ---- asking the students
  const deskNow = (upTo = Infinity) => ({ files: run.files, columns: run.columns, known: run.known ?? [], decisions: run.decisions, log: run.log.filter((e) => e.n <= upTo), asks: run.asks });
  const plan = () => planAsks(book, ledger, run.asks).map((a) => ({ ...a, name: book.byRow.get(a.row).name }));
  // Someone who was asked and has not answered the last question yet
  const waits = (row) => { const mine = run.asks[row]; return Boolean(mine) && ledger.rows.get(row)?.status !== "matched" && book.byRow.get(row).replies.length < mine.length; };
  async function write() {
    if (busy) return; stop = new AbortController(); const mine = stop; run.letters ??= { saved: null, items: [], off: [], plan: plan().map(({ row, name, why }) => ({ row, name, why })) }; run.stage = "writing"; message = ""; draw(); scrollTo(root);
    try {
      const m = await work({ ...deskNow(), action: "write", saved: run.letters.saved }, { signal: mine.signal, save: (state) => { if (mine === stop) { run.letters.saved = state; const safe = lettersIn(state); run.letters.items = [...safe, ...run.letters.items.filter((l) => !safe.some((x) => x.row === l.row))]; return remember(); } }, step: (e) => { if (e.letter && mine === stop) { run.letters.items = [...run.letters.items.filter((l) => l.row !== e.letter.row), e.letter]; draw(); } } });
      if (mine !== stop || run.stage !== "writing") return;
      Object.assign(run.letters, { saved: m.saved, items: m.letters }); run.stage = "review";
    } catch (e) { if (mine !== stop || run.stage !== "writing") return; unsent(); message = sayError(e); }
    await remember(); draw();
  }
  async function approve() {
    if (busy) return; const l = run.letters, letters = l.items.filter((x) => !l.off.includes(x.row)).map(({ row, text }) => ({ row, text })); busy = "send"; message = ""; draw();
    try {
      const { sent } = await work({ ...deskNow(), action: "send", saved: l.saved, letters, desk: run.desk }, {});
      for (const a of sent) run.asks[a.row] = [...(run.asks[a.row] ?? []), { round: a.round, text: a.text, at: a.at, token: a.token }];
      run.letters = null; run.stage = "done"; view = "person"; chosen = null; busy = null; await remember(); draw(); scrollTo(root); tell(`${plural(sent.length, "message")} approved`);
    } catch (e) { busy = null; message = sayError(e); draw(); }
  }

  // ---- reading what comes back
  const unread = () => { const read = new Set(run.log.flatMap((e) => e.read ?? [])); return run.log.filter((e) => e.id && !read.has(e.id)); };
  async function listen() {
    if (busy || run.stage !== "done" || !book) return; const news = unread(); if (!news.length) { run.look = null; return; }
    const replies = news.filter((e) => e.t === "reply"), now = replies.length ? replies : news;
    run.look ??= { ids: now.map((e) => e.id), rows: [...new Set(replies.map((e) => e.row))], fresh: replies.length ? [] : now.flatMap((e) => e.fresh), upTo: run.n, saved: null };
    const job = run.look; stop = new AbortController(); const mine = stop, was = reportOf(book, ledger).signups; busy = "look"; message = ""; feed = []; draw();
    try {
      const m = await work({ ...deskNow(job.upTo), action: "hear", rows: job.rows, fresh: job.fresh, saved: job.saved }, { signal: mine.signal, step: (e) => { if (e.text) { feed.unshift(e); feed.length = Math.min(feed.length, 7); if (strip) strip.textContent = e.text; } }, save: (state) => { if (run.look === job) { job.saved = state; return remember(); } } });
      if (run.look !== job) return;
      // What the organiser decided while the agent was reading stays as they left it.
      const mineToo = new Set(run.log.filter((e) => !e.t && e.n > job.upTo).flatMap((e) => e.rows));
      note({ t: "found", decisions: m.decisions.filter((d) => !d.rows.some((r) => mineToo.has(r))), read: job.ids }); run.refused = [...run.refused, ...(m.refused ?? [])].slice(-300); run.look = null; busy = null; await remember(); draw(); sayResult(job, was);
    } catch (e) { if (run.look !== job) return; busy = null; message = sayError(e); await remember(); return draw(); }
    listen();
  }
  function sayResult(job, was) {
    const before = new Map(was.map((s) => [s.row, s.status])), now = reportOf(book, ledger).signups, paid = now.filter((s) => s.status === "matched" && before.get(s.row) !== "matched"), one = job.rows.length === 1 && now.find((s) => s.row === job.rows[0]);
    const others = paid.filter((s) => s !== one), too = one && others.length ? `, and ${others.length === 1 ? `${others[0].name} is` : `${others.length} others are`} now paid` : "";
    if (one) return tell((one.status === "matched" ? `${one.name} is now paid` : one.kind === "reading" ? `${one.name} answered. It needs your yes` : one.kind === "promised" ? `${one.name} has not paid yet` : `${one.name} answered${too ? "" : ". Have a look"}`) + too, "Show", () => { view = one.status; find = ""; show(`r${one.row}`); });
    tell(`${job.rows.length ? `${plural(job.rows.length, "answer")} read` : `${plural(job.fresh.length, "new payment")} checked`}. ${paid.length ? `${plural(paid.length, "more payment")} found` : "No one else is settled yet"}`);
  }
  const heard = (list) => { for (const r of list) note({ t: "reply", id: r.id, row: r.row, text: r.text }); if (list.length) { remember(); draw(); listen(); } };
  let last = 0, missed = 0;
  async function poll() {
    const links = Object.entries(run.asks).filter(([, l]) => l.some((a) => a.token)); if (run.stage !== "done" || document.hidden || !links.length || !book || !ledger) return;
    if (Date.now() - last < (links.some(([row]) => waits(Number(row))) ? 2800 : 15000)) return; last = Date.now(); const desk = run.desk;
    try { const { replies } = await box({ action: "check", desk }); missed = 0; if (desk !== run.desk) return; const have = new Set(run.log.map((e) => e.id)); heard(replies.filter((r) => !have.has(r.id))); } catch { if (++missed === 4 && !busy) { message = "Answers cannot be collected right now. This page keeps trying."; draw(); } }
  }
  setInterval(poll, 1000);
  function sampleAnswers() { const asked = Object.keys(run.asks).map(Number).filter(waits); run.source.asked = asked; heard(makeReplies(run.source.size, run.source.seed ?? undefined, asked).replies.map((r) => ({ ...r, id: `sample.${r.row}` }))); }
  function newer(text) {
    if (busy) return; const more = addStatement(run.files.statement, text, run.columns.statement); if (more.problem) { message = more.problem; return draw(); }
    const old = new Set(book.payments.map((p) => p.line)); run.files = { ...run.files, statement: more.text }; readBook(); const fresh = book.payments.map((p) => p.line).filter((l) => !old.has(l));
    if (!fresh.length) { draw(); return tell("Nothing new on that statement"); }
    const e = note({ t: "statement", fresh }); e.id = `statement.${e.n}`; message = ""; remember(); draw(); listen();
  }
  async function newerFile(file) { if (!file) return; if (file.size > 1_500_000 || /\.(xlsx?|pdf|numbers)$/i.test(file.name)) { message = `${file.name} has to be a CSV file under 1.5 MB.`; return draw(); } newer(await file.text()); }

  let progress = { settled: 0, signups: 0, batches: 0, done: 0 };
  function step(e) {
    if (e.kind === "open") { progress = { settled: e.settled, signups: e.signups, batches: progress.batches, done: e.done }; paint(e.matched, "matched"); paint(e.waiting, "waiting"); }
    else if (e.kind === "exact") { progress.batches = e.batches; }
    else if (e.kind === "batch_done") { progress.settled = e.settled; progress.done++; }
    else if (e.text) { if (e.kind === "match") paint(e.lines, "matched"); if (e.kind === "ask" || e.kind === "reading") paint(e.lines, "waiting"); feed.unshift(e); feed.length = Math.min(feed.length, 7); }
    live();
  }
  const paint = (lines, state) => { for (const l of lines ?? []) { const c = cells.get(l); if (c && c.dataset.s !== "matched") c.dataset.s = state; } };

  // ---- pieces
  const button = (label, onclick, { plain, icon, ...rest } = {}) => h("button", { type: "button", class: `btn button-md${plain ? " btn--plain" : ""}`, onclick, ...rest }, icon && ic(icon), label);
  const linkBtn = (label, onclick, icon) => h("button", { type: "button", class: "link button-sm", onclick }, icon && ic(icon), label);

  function grid() {
    cells = new Map();
    const box = h("div", { class: "cells", style: `--cell:${book.payments.length > 250 ? 20 : 32}px`, role: "img", "aria-label": `One square for each of the ${book.payments.length} payments on the statement` });
    for (const p of book.payments) { const c = h("i", { class: "cell", title: `Line ${p.line}, ${p.payer}, ${rupees(p.amount)}`, "data-s": "open" }); cells.set(p.line, c); box.append(c); }
    return box;
  }
  const key = (items) => h("ul", { class: "key caption-2" }, items.map(([s, label]) => h("li", {}, h("i", { class: "cell", "data-s": s }), label)));

  // A few rows of a file as a table, with only the columns that were recognised. One of them has a note, if there is one.
  const peek = (kind) => { if (kind !== "signups") return book.payments.slice(0, 4); const top = book.signups.slice(0, 4), noted = book.signups.find((s) => s.note); return !noted || top.some((s) => s.note) ? top : [...top.slice(0, 3), noted]; };
  function table(kind) {
    const cols = kind === "signups" ? [["Name", (s) => s.name, "27%"], ["Typed reference", (s) => s.typed || "None", "27%", "num"], ["Note", (s) => s.note || "", "31%", "wide"], ["Due", (s) => rupees(s.due), "15%", "right num"]] : [["Date", (p) => p.date, "24%"], ["Payer", (p) => p.payer, "34%"], ["Reference", (p) => p.ref, "26%", "num wide"], ["Amount", (p) => rupees(p.amount), "16%", "right num"]];
    return h("table", { class: "rows body-6" }, h("thead", {}, h("tr", {}, cols.map(([name, , width, cls]) => h("th", { class: `caption-1 ${cls ?? ""}`, scope: "col", style: `width:${width}` }, name)))), h("tbody", {}, peek(kind).map((x) => h("tr", {}, cols.map(([, get, , cls]) => h("td", { class: cls }, get(x)))))));
  }
  function fileCard(kind, name, hint) {
    const text = run.files[kind], input = h("input", { type: "file", accept: ".csv,text/csv", class: "sr", id: `f-${kind}`, onchange: () => take(kind, input.files[0]) });
    const card = h("div", { class: "file", ondragover: (e) => { e.preventDefault(); card.classList.add("over"); }, ondragleave: () => card.classList.remove("over"), ondrop: (e) => { e.preventDefault(); card.classList.remove("over"); take(kind, e.dataTransfer.files[0]); } },
      h("div", { class: "file-top" }, ic(kind === "signups" ? "table" : "bank"), h("h3", { class: "title-2" }, name), book && h("span", { class: "caption-1 num" }, kind === "signups" ? plural(book.signups.length, "sign up") : plural(book.payments.length, "payment"))),
      !text ? [input, h("label", { class: "drop", for: `f-${kind}` }, ic("upload-simple"), h("span", { class: "title-3" }, "Drop a CSV file here, or choose one"), h("p", { class: "body-6 quiet" }, hint))]
        : [book ? table(kind) : h("pre", { class: "peek mono caption-5", tabindex: "0", "aria-label": `First lines of the ${name.toLowerCase()}` }, text.split("\n").filter((l) => l.trim()).slice(0, 6).join("\n")),
          h("div", { class: "file-foot" }, h("span", { class: "caption-2 quiet" }, run.names[kind]), h("span", {}, input, h("label", { class: "link button-sm", for: `f-${kind}` }, ic("upload-simple"), "Replace")))]);
    return card;
  }
  async function take(kind, file) {
    if (!file) return;
    if (file.size > 1_500_000) { message = `${file.name} is over 1.5 MB. Export only the days of your fest.`; return draw(); }
    if (/\.(xlsx?|pdf|numbers)$/i.test(file.name)) { message = `${file.name} is not a CSV file. Open it in Excel or Google Sheets and download it as CSV.`; return draw(); }
    if (run.source) Object.assign(run, { source: null, files: { signups: "", statement: "" }, names: {}, columns: null });
    run.files[kind] = await file.text(); run.names[kind] = file.name; run.columns = null; run.stage = "ready"; message = ""; draw();
  }

  // ---- screens
  function ready() {
    const read = readBook(), both = run.files.signups && run.files.statement;
    const trouble = read?.broken ? "These files could not be read as tables. Check that both are CSV files." : read && !book ? "Some columns were not recognised. Start anyway and you can choose them." : "";
    const pick = (name, on, go) => h("button", { type: "button", class: "title-4", "aria-pressed": String(on), onclick: go }, name);
    return [
      h("div", { class: "head" }, title("Match a fest"), h("div", { class: "seg", role: "group", "aria-label": "Files to match" }, Object.entries(SIZES).map(([size, name]) => pick(name, run.source?.size === size, () => { run = fresh(size); message = ""; draw(); })), pick("Your files", !run.source, own))),
      h("div", { class: "files" }, fileCard("signups", "Sign up sheet", "The responses from your form, with each student’s name, amount and typed payment reference."), fileCard("statement", "Bank statement", "The days of your sign ups, with the date, description and amount of each payment.")),
      (message || trouble) && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message || trouble),
      h("div", { class: "head" }, h("div", {}, h("p", { class: "title-2" }, book ? `${rupees(book.payments.reduce((n, p) => n + p.amount, 0))} came in. Who paid it?` : both ? "" : "Add both files to start"),
        run.source && h("p", { class: "caption-2 quiet" }, run.source.size === "next" ? (known.sample.length ? "The same families are back, and nobody wrote a note. Everything here is made up." : "Match the small sample first. This fest has the same families, and nobody wrote a note.") : "Every student and payment in this sample is made up.")),
        h("div", { class: "acts" }, run.source && run.source.size !== "next" && linkBtn("Make a new sample", () => { run = fresh(run.source.size, 1 + Math.floor(Math.random() * 1e6)); draw(); }, "arrow-counter-clockwise"), button("Start matching", go, { disabled: !both || read?.broken }))),
      !run.source && h("p", { class: "caption-2 quiet" }, "If a student wrote something that has to be read, their name, words and possible payments go to Google’s Gemini. Phone numbers are left out. Read the ", h("a", { href: "/privacy.html" }, "privacy page"), " before using real files."),
      model === false && h("p", { class: "caption-2 quiet" }, "No AI model is connected here, so simple rules look at the notes and more students are left for you."),
      remembered(),
    ];
  }

  function remembered() {
    const kind = kindOf(), list = known[kind]; if (!list.length) return null; const set = (next) => { known[kind] = next; keepKnown(kind, next); draw(); };
    return h("details", { class: "refused", id: "known" }, h("summary", { class: "title-4" }, `It remembers ${plural(list.length, "payer")} from earlier fests`, ic("caret-down")), h("div", { class: "known" }, h("p", { class: "caption-2 quiet" }, "Kept in this browser only. A remembered payer is suggested, and you still say yes."),
      h("ul", { class: "body-6" }, list.map((k) => h("li", {}, h("span", {}, h("strong", { class: "title-4" }, k.payer), ` paid for ${k.student}`), h("button", { type: "button", class: "link button-sm", "aria-label": `Forget that ${k.payer} paid for ${k.student}`, onclick: () => set(unlearn(list, k)) }, "Forget")))), linkBtn("Forget all of them", () => set([]), "x")));
  }

  const liveBox = {};
  function running() {
    readBook(); const going = run.stage === "running";
    liveBox.count = title("", "num"); liveBox.sub = h("p", { class: "body-3 quiet", role: "status" }); liveBox.feed = h("ul", { class: "feed body-6" });
    const board = book ? grid() : null;
    if (book && run.saved) { const led = ledgerFrom(book, run.saved.checkpoint); for (const d of led.decisions()) paint(d.lines, d.status === "matched" ? "matched" : "waiting"); progress.settled = led.rows.size; progress.signups = book.signups.length; }
    queueMicrotask(live);
    return [
      h("div", { class: "head" }, h("div", {}, liveBox.count, liveBox.sub), h("div", { class: "acts" }, going ? button("Stop", halt, { plain: true, icon: "stop-circle" }) : [linkBtn("Start over", over), button("Carry on", go, { icon: "play" })])),
      message && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message),
      h("div", { class: `work${going ? "" : " whole"}` },
        board && h("div", { class: "panel" }, h("h3", { class: "title-3" }, "Every payment on the statement"), board, key([["matched", "Matched"], ["waiting", "Waiting for you"], ["open", "Not settled yet"]])),
        going && h("div", { class: "panel" }, h("h3", { class: "title-3" }, "What the agent is doing"), liveBox.feed)),
    ];
  }
  function live() {
    if (!liveBox.count) return; const going = run.stage === "running", { settled, signups, batches, done } = progress;
    liveBox.count.textContent = signups ? `${settled} of ${signups} sign ups settled` : "Reading both files";
    liveBox.sub.textContent = going ? (batches ? `Code settled the clear ones. The agent is reading the notes, ${done} of ${batches} groups done.` : "Code is settling the clear ones first.") : "Stopped. Your progress is saved in this browser.";
    liveBox.feed.replaceChildren(...feed.map((f) => h("li", {}, ic(f.kind === "match" ? "check-circle" : f.kind === "reading" ? "note" : f.kind === "refused" ? "shield-check" : f.kind === "ask" ? "question" : f.kind === "missing" ? "x-circle" : f.kind === "write" ? "chat-text" : f.kind === "later" ? "clock" : "magnifying-glass", f.kind), h("span", {}, f.text))));
  }
  // Stopped while writing: only what is really in the save counts as written.
  function unsent() { if (run.letters.saved) { run.stage = "unsent"; run.letters.items = lettersIn(run.letters.saved); } else { run.stage = "done"; run.letters = null; } }
  function halt() { const s = stop; if (run.stage === "running") run.stage = run.saved ? "stopped" : "ready"; else if (run.stage === "writing") unsent(); busy = null; message = ""; stop = null; s?.abort(); remember(); draw(); }

  // ---- the messages, while they are written and while the organiser reads them
  function letters() {
    readBook(); if (book) ledger = ledgerAfter(book, run.decisions, run.log);
    const l = run.letters, all = l.plan.length, n = l.items.length, ready = run.stage === "review", going = run.stage === "writing", chosen = l.items.filter((x) => !l.off.includes(x.row)).length;
    const back = () => { run.letters = null; run.stage = "done"; message = ""; remember(); draw(); }, send = button(busy === "send" ? "Sending" : `Approve ${plural(chosen, "message")}`, approve, { icon: "paper-plane-tilt", id: "approve", disabled: !ready || !chosen || busy === "send" });
    const edit = (row, text) => { l.items.find((x) => x.row === row).text = text; const bad = [...root.querySelectorAll(".letter:not([data-off=true]) .wrong")].some((w) => w.textContent); send.disabled = bad || !chosen; clearTimeout(edit.t); edit.t = setTimeout(remember, 400); };
    return [
      h("div", { class: "head" }, h("div", {}, title(ready ? `${plural(all, "message is", "messages are")} ready to read` : `${n} of ${all} messages written`, "num"), h("p", { class: "body-3 quiet", role: "status" }, ready ? "Change any word, or untick a student. They only see their own message." : going ? "Each one is checked: no links, no other names, no wrong amounts." : "Stopped. The finished messages are saved.")),
        !ready && h("div", { class: "acts" }, going ? button("Stop", halt, { plain: true, icon: "stop-circle" }) : [linkBtn("Back to the list", back), button("Carry on", write, { icon: "play" })])),
      message && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message),
      letterCards({ plan: l.plan, items: l.items, off: l.off, ready: ready && busy !== "send", onEdit: edit, onToggle: (row, on) => { l.off = on ? l.off.filter((r) => r !== row) : [...l.off, row]; remember(); draw(); } }),
      ready && h("div", { class: "approve" }, h("p", { class: "title-3" }, ic("lock-simple"), "Nothing is sent until you say yes"), h("div", { class: "acts" }, linkBtn("Not now", back), send)),
    ];
  }

  // The one thing worth doing next, in one line, above the lists.
  function nextStep(c) {
    const asked = Object.keys(run.asks).map(Number), out = asked.filter(waits), todo = plan(), news = unread(), later = [...ledger.rows.values()].filter((d) => d.kind === "promised").length;
    const card = (icon, head, text, ...acts) => h("section", { class: "next", "aria-label": "Next step" }, ic(icon), h("div", {}, h("p", { class: "title-2" }, head), text), h("div", { class: "acts" }, acts)), say = (t) => h("p", { class: "body-6 quiet" }, t);
    const file = h("input", { type: "file", accept: ".csv,text/csv", class: "sr", id: "newer", onchange: () => newerFile(file.files[0]) });
    const add = run.source ? run.source.asked && !run.log.some((e) => e.t === "statement") && button("Add a newer statement", () => newer(makeReplies(run.source.size, run.source.seed ?? undefined, run.source.asked).statement), { plain: true, icon: "plus" }) : [file, h("label", { class: "btn btn--plain button-md", for: "newer" }, ic("plus"), "Add a newer statement")];
    if (busy === "look") { strip = h("p", { class: "body-6 quiet", role: "status" }, feed[0]?.text ?? "Looking at both files again"); return card("magnifying-glass", run.look.rows.length ? `Reading ${plural(run.look.rows.length, "answer")} and checking the statement again` : `Checking ${plural(run.look.fresh.length, "new payment")}`, strip, button("Stop", halt, { plain: true, icon: "stop-circle" })); }
    if (news.length) return card("chat-text", `${plural(news.length, news[0].t === "reply" ? "answer is" : "new statement is", news[0].t === "reply" ? "answers are" : "new statements are")} not read yet`, say("Your progress is saved."), button("Carry on", listen, { icon: "play" }));
    if (!asked.length) return todo.length > 0 && card("chat-text", `${plural(todo.length, "student")} can clear this up`, say(`${model ? "The agent writes to each one in their own language." : "Each one gets a short, polite question."} You read every message before it is sent.`), button(`Write ${plural(todo.length, "message")}`, write, { icon: "paper-plane-tilt" }));
    if (out.length) return card("clock", `${asked.length - out.length} of ${asked.length} students have answered`, say(mail ? "Answers are read as soon as they arrive. Pick a student to see their private link." : "Pick a student to send their message on WhatsApp and to paste what they answer."), run.source && !run.source.asked && button("Let the sample students answer", sampleAnswers), add, todo.length > 0 && linkBtn(`Write ${todo.length} more`, write, "chat-text"));
    return card("chat-text", `All ${asked.length} answers are in`, say(later ? `${plural(later, "student")} still ${later === 1 ? "has" : "have"} to pay. A newer statement will show who did.` : "Check the ones left below."), add, todo.length > 0 && button(`Write ${todo.length} more`, write, { icon: "paper-plane-tilt" }));
  }
  function over() { if (mail && Object.keys(run.asks).length) box({ action: "close", desk: run.desk }).catch(() => {}); const old = stop; stop = null; busy = null; old?.abort(); const again = run.source ? fresh(run.source.size, run.source.seed ?? undefined) : { ...fresh(), source: null, files: run.files, names: run.names, columns: null }; run = again; message = ""; progress = { settled: 0, signups: 0, batches: 0, done: 0 }; forget(); draw(); }

  function columns() {
    let read; try { read = readColumns(run.files, run.columns ?? undefined); } catch { run.stage = "ready"; return ready(); }
    const choice = (kind, f, what, needed) => {
      const sel = h("select", { id: `c-${kind}-${f}`, class: "body-6", onchange: () => { run.columns = structuredClone(read.columns); if (sel.value === "") delete run.columns[kind][f]; else run.columns[kind][f] = Number(sel.value); draw(); } },
        h("option", { value: "" }, needed.includes(f) ? "Choose a column" : "Not in this file"), read.headers[kind].map((name, i) => h("option", { value: String(i), selected: read.columns[kind][f] === i }, name || `Column ${i + 1}`)));
      return h("div", { class: "field" }, h("label", { class: "caption-1", for: `c-${kind}-${f}` }, what[0].toUpperCase() + what.slice(1)), sel);
    };
    const pick = (kind, fields, needed) => h("fieldset", { class: "pick" }, h("legend", { class: "title-2" }, kind === "signups" ? "Sign up sheet" : "Bank statement"), Object.entries(fields).map(([f, what]) => choice(kind, f, what, needed)), read.problems[kind].map((p) => h("p", { class: "note body-6" }, ic("warning-circle"), p)));
    return [
      h("div", { class: "head" }, h("div", {}, title("Which column is which?"), h("p", { class: "body-3 quiet" }, "Some headings were not recognised. Choose what each column holds."))),
      h("div", { class: "files" }, pick("signups", SIGNUP_FIELDS, ["name", "amount", "reference"]), pick("statement", STATEMENT_FIELDS, ["details", "date", "credit"])),
      h("div", { class: "head" }, h("p", { class: "body-3" }, hasProblems(read) ? "" : "Both files can be read now."), h("div", { class: "acts" }, linkBtn("Start over", over), button("Start matching", go, { disabled: hasProblems(read) }))),
    ];
  }

  const save = (report) => { const a = h("a", { href: URL.createObjectURL(new Blob(["\ufeff" + reportCsv(report)], { type: "text/csv" })), download: "paidproof report.csv" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const whyPaid = (s) => (s.kind === "cash" ? "You said they paid in cash" : s.by === "person" ? (s.quote ? "You said yes to this" : "You matched this") : s.clues.find((x) => x.kind !== "name")?.text ?? s.clues[0]?.text ?? "Matched");
  const about = (s) => (s.status === "matched" ? whyPaid(s) : waits(s.row) ? "Asked, no answer yet" : s.kind === "promised" ? (s.late ? "Promised to pay, not here yet" : "Says they have not paid yet") : s.status === "not_found" ? (s.by === "person" ? "You marked this" : "Nothing on the statement fits") : s.kind === "reading" ? `Suggested: ${list2(s.lines.map((l) => book.byLine.get(l).payer))}` : CASES[s.kind] ?? CASES.unclear);

  function done() {
    readBook(); if (!book) { run.stage = "columns"; return columns(); }
    const report = settle(), { totals: t, counts: c } = report;
    const extra = report.payments.filter((p) => !p.rows.length && !p.waiting.length);
    const list = view === "extra" ? extra.map((p) => ({ id: `l${p.line}`, title: p.payer, side: rupees(p.amount), sub: p.twiceOf ? `Same payer and amount as line ${p.twiceOf}` : `Line ${p.line}, ${p.date}`, p }))
      : report.signups.filter((s) => s.status === view).map((s) => ({ id: `r${s.row}`, title: s.name, side: rupees(s.due), sub: about(s), group: view === "person" ? groupOf(waits(s.row) && s.kind !== "reading" ? "asked" : s.kind) : undefined, s }));
    if (view === "person") list.sort((a, b) => a.group - b.group);
    const wanted = list.filter((x) => !find || x.title.toLowerCase().includes(find.toLowerCase()));
    order = wanted.map((x) => x.id); if (!order.includes(chosen)) chosen = order[0] ?? null;
    const at = order.indexOf(chosen), now = wanted[at]; if (at >= shown) shown = at + 20;

    const reopen = now?.s?.by === "person" && run.log.some((x) => !x.t && x.rows.includes(now.s.row)) ? () => { run.log = run.log.filter((x) => x.t || !x.rows.includes(now.s.row)); remember(); view = "person"; draw(); } : null;
    const blank = find ? ["magnifying-glass", "No one with that name here", "Try another list, or clear the search."] : view === "person" ? ["seal-check", "Everyone is checked", "Download the report for your team."] : ["seal-check", "This list is empty", ""];
    const proof = h("div", { class: "proof" }, now ? [
      h("div", { class: "proof-top" }, h("p", { class: "caption-1 quiet num" }, `${at + 1} of ${order.length}`), h("div", { class: "acts" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Previous", disabled: at === 0, onclick: () => move(-1) }, ic("arrow-left")), h("button", { type: "button", class: "icon-btn", "aria-label": "Next", disabled: at === order.length - 1, onclick: () => move(1) }, ic("arrow-right")))),
      proofFor({ item: now, book, report, files: run.files, decide, reopen, asks: now.s && run.asks[now.s.row], reach: now.s && waits(now.s.row) && !busy ? reachFor({ student: book.byRow.get(now.s.row), ask: run.asks[now.s.row].at(-1), sample: Boolean(run.source), onPaste: (text) => heard([{ id: `paste.${now.s.row}.${run.n + 1}`, row: now.s.row, text }]) }) : null }),
    ] : h("div", { class: "clear" }, ic(blank[0], "ok"), h("p", { class: "heading-5" }, blank[1]), h("p", { class: "body-3 quiet" }, blank[2]), view === "person" && !find && button("Download report", () => save(report), { icon: "download-simple" })));

    const row = (x) => h("li", {}, h("button", { type: "button", class: "item", "aria-pressed": String(x.id === chosen), onclick: () => { chosen = x.id; draw(); }, "data-id": x.id }, h("span", { class: "title-3" }, x.title), h("span", { class: "caption-1 num" }, x.side), h("span", { class: "caption-2 quiet" }, x.sub)), narrow.matches && x.id === chosen && proof);
    const items = h("ul", { class: "list" }, wanted.slice(0, shown).map((x, i) => [x.group !== undefined && x.group !== wanted[i - 1]?.group && h("li", { class: "group caption-3" }, h("span", {}, GROUPS[x.group][0]), h("span", { class: "num" }, String(wanted.filter((y) => y.group === x.group).length))), row(x)]),
      wanted.length > shown && h("li", {}, linkBtn(`Show ${Math.min(60, wanted.length - shown)} more`, () => { shown += 60; draw(); })));
    const truth = answers(), marks = truth && score(report, truth);
    const seg = (s, n) => n > 0 && h("i", { "data-s": s, style: `flex-grow:${n}` });
    const tile = (id, colour, name, n, money) => h("button", { type: "button", class: "tile", "aria-pressed": String(view === id), onclick: () => { view = id; chosen = null; shown = 60; find = ""; draw(); } }, h("span", { class: "key-line title-4" }, h("i", { class: "cell", "data-s": colour }), name), h("span", { class: "heading-4 num" }, n.toLocaleString("en-IN")), h("span", { class: "caption-2 num" }, money));
    return [
      h("div", { class: "head" }, h("div", {}, title(`${c.matched} of ${c.signups} students have paid`), h("p", { class: "body-3 quiet" }, c.person ? `${plural(c.person, "student needs", "students need")} your eyes.${c.readings ? (c.person === 1 ? " It is only a yes or no." : ` ${c.readings} of them ${c.readings === 1 ? "is" : "are"} only a yes or no.`) : ""}` : "Every student is settled.")),
        h("div", { class: "acts" }, linkBtn("Start over", over, "arrow-counter-clockwise"), button("Download report", () => save(report), { icon: "download-simple", plain: true }))),
      message && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message),
      nextStep(c),
      h("div", { class: "stack", role: "img", "aria-label": `${rupees(t.arrived)} arrived. ${rupees(t.matched)} is matched, ${rupees(t.waiting)} is waiting for you, ${rupees(t.extra)} has no sign up.` }, seg("matched", t.matched), seg("waiting", t.waiting), seg("extra", t.extra)),
      h("div", { class: "tiles", role: "group", "aria-label": "Lists" }, tile("person", "waiting", "For you to check", c.person, `${rupees(t.waiting)} waiting`), tile("matched", "matched", "Paid", c.matched, `${rupees(t.matched)} matched`), tile("not_found", "not_found", "No payment found", c.notFound, `${rupees(t.notFound)} still due`), tile("extra", "extra", "Extra payments", extra.length, `${rupees(t.extra)} to look into`)),
      marks && h("p", { class: "caption-2 quiet verdict" }, ic(marks.matched.wrong ? "warning-circle" : "seal-check"), `This sample comes with its true answers: ${marks.matched.right} matches are right and ${marks.matched.wrong} ${marks.matched.wrong === 1 ? "is" : "are"} wrong.${c.readings ? ` Of the ${plural(c.readings, "suggestion")}, ${marks.readings.right} ${marks.readings.right === 1 ? "is" : "are"} right.` : ""}`),
      h("div", { class: `split${list.length ? "" : " bare"}` }, list.length > 0 && h("div", { class: "side" }, h("label", { class: "find" }, ic("magnifying-glass"), h("span", { class: "sr" }, view === "extra" ? "Find a payer" : "Find a student"), h("input", { class: "body-6", type: "search", placeholder: view === "extra" ? "Find a payer" : "Find a student", value: find, id: "find", oninput: (e) => { find = e.target.value; const p = e.target.selectionStart; draw(); const i = document.getElementById("find"); i.focus(); i.setSelectionRange(p, p); } })), items), !(narrow.matches && now) && proof),
      report.refused.length > 0 && h("details", { class: "refused" }, h("summary", { class: "title-4" }, `The checker turned down ${plural(report.refused.length, "suggestion")}`, ic("caret-down")), h("ul", { class: "body-6" }, report.refused.slice(0, 40).map((r) => h("li", {}, `${(r.rows ?? []).map((x) => book.byRow.get(x)?.name).filter(Boolean).join(" and ") || "Someone"}: ${r.problem}`)))),
    ];
  }

  // ---- deciding, moving and undoing
  const toast = h("div", { class: "toast body-5", role: "status" }); document.body.append(toast); let fade;
  function tell(text, label, act) { clearTimeout(fade); toast.replaceChildren(h("span", {}, text), ...(label ? [h("button", { type: "button", class: "button-sm", onclick: () => { toast.classList.remove("on"); act(); } }, label)] : [])); toast.classList.add("on"); fade = setTimeout(() => toast.classList.remove("on"), 7000); }
  function show(id) { chosen = id; draw(); if (narrow.matches) root.querySelector(".item[aria-pressed=true]")?.scrollIntoView({ block: "start", behavior: "instant" }); }
  const move = (by) => { const id = order[order.indexOf(chosen) + by]; if (id) show(id); };
  function decide(choice) {
    const was = chosen, i = order.indexOf(was), gone = new Set(choice.rows.map((r) => `r${r}`)), names = list2(choice.rows.map((r) => book.byRow.get(r).name)), are = choice.rows.length > 1 ? "are" : "is";
    const made = note(choice); remember(); show([...order.slice(i + 1), ...order.slice(0, i).reverse()].find((id) => !gone.has(id)) ?? null);
    tell(choice.no ? `${names} moved to Not clear` : choice.cash ? `${names} ${are} marked as paid in cash` : choice.lines.length ? `${names} ${are} marked as paid` : `${names} ${are} marked as not paid`, "Undo", () => { run.log = run.log.filter((c) => c.n !== made.n); view = "person"; find = ""; remember(); show(was); });
  }
  addEventListener("keydown", (e) => {
    if (run.stage !== "done" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea")) return;
    if (/^Arrow(Up|Down)$/.test(e.key) && e.target.closest?.(".list")) { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); root.querySelector(".item[aria-pressed=true]")?.focus({ preventScroll: true }); return; }
    const btn = /^[yn]$/i.test(e.key) && root.querySelector(`[data-key="${e.key.toLowerCase()}"]`), box = btn && btn.getBoundingClientRect();
    if (btn && !e.repeat && box.top < innerHeight && box.bottom > 0) btn.click();
  });

  function draw() {
    const y = root.querySelector(".list")?.scrollTop ?? 0, had = root.contains(document.activeElement) ? document.activeElement : null;
    const name = (el) => el.id || el.dataset.id || el.getAttribute("aria-label") || el.firstChild?.textContent || el.textContent;
    const screen = { ready, failed: ready, running, stopped: running, columns, writing: letters, unsent: letters, review: letters, done }[run.stage]();
    root.replaceChildren(...screen.flat(Infinity).filter(Boolean)); root.dataset.stage = run.stage; if (!["done", "review"].includes(run.stage)) toast.classList.remove("on");
    const l = root.querySelector(".list"), on = l?.querySelector(".item[aria-pressed=true]");
    if (l) { l.scrollTop = y; if (on && !narrow.matches) { const top = on.offsetTop, end = top + on.offsetHeight; if (top < l.scrollTop + 48) l.scrollTop = top - 48; else if (end > l.scrollTop + l.clientHeight) l.scrollTop = end - l.clientHeight + 8; } }
    const mark = `${view}${chosen}`; root.querySelectorAll(".pairing").forEach((p) => tie(p, { still: mark === drawn })); drawn = mark;
    if (had) [...root.querySelectorAll(had.tagName)].find((el) => name(el) === name(had))?.focus({ preventScroll: true });
  }
  const scrollTo = (el) => { if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start", behavior: "instant" }); };
  function sample() { if (run.stage !== "running" && !(run.stage === "ready" && run.source)) over(); if (!run.source) run = fresh(); document.getElementById("match").scrollIntoView(); if (run.stage === "ready") { draw(); go(); } }
  function own() { if (run.stage === "running") return; if (run.source || run.stage !== "ready") { run = { ...fresh(), source: null, files: { signups: "", statement: "" }, names: {} }; message = ""; draw(); } }

  narrow.addEventListener("change", () => { if (run.stage === "done") draw(); });
  draw();
  Promise.all([recall(), recallKnown("sample"), recallKnown("own")]).then(([old, a, b]) => {
    known.sample = a ?? []; known.own = b ?? [];
    if (!old?.files || run.stage !== "ready" || !(["done", "unsent", "review"].includes(old.stage) || (old.stage === "stopped" && old.saved))) return draw();
    run = { ...run, ...old }; if (run.stage === "unsent") unsent(); if (!old.log) { run.log = []; run.n = 0; for (const c of old.choices ?? []) note(c); } draw();
  });
  fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: '{"action":"look"}' }).then((r) => r.json()).then((r) => { model = r.model; mail = r.mail; if (run.stage === "ready") draw(); }).catch(() => {});
  return { sample, own };
}
