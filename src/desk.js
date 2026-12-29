// The desk: add two files, watch the payments get matched, stop and carry on, then check the proof.
import { Book, SIGNUP_FIELDS, STATEMENT_FIELDS, hasProblems, readColumns } from "../lib/book.js";
import { Ledger } from "../lib/ledger.js";
import { reportOf } from "../lib/report.js";
import { reportCsv } from "../lib/export.js";
import { rupees } from "../lib/text.js";
import { finishedBatches, ledgerFrom } from "../lib/saved.js";
import { score } from "../lib/score.js";
import { makeFest } from "../data/fests.js";
import { ic } from "./icons.js";
import { h, plural } from "./dom.js";
import { forget, keep, recall } from "./keep.js";
import { proofFor } from "./proof.js";

const SIZES = { practice: "Small", big: "Large" };
const list2 = (names) => [...new Set(names)].join(" and ");
const ICON = { matched: "check-circle", person: "question", not_found: "x-circle" };
export const CASES = {
  same_payment: "Two students sent the same payment", paid_less: "Paid less than what is due", paid_more: "Paid more than what is due", unclear: "Not clear which payment is theirs",
};

export function startDesk(root) {
  let run = fresh(), stop, view = "person", chosen = null, shown = 60, find = "", feed = [], message = "", model = null;
  let book = null, ledger = null, cells = new Map(), before = -1;

  function fresh(size = "practice", seed) { return { stage: "ready", ...sampleFiles(size, seed), saved: null, decisions: [], refused: [], choices: [] }; }
  function sampleFiles(size, seed) { const f = makeFest(size, seed); return { source: { size, seed: seed ?? null }, files: f.files, names: { signups: "sample signups.csv", statement: "sample statement.csv" }, columns: null }; }
  const answers = () => (run.source ? makeFest(run.source.size, run.source.seed ?? undefined).answers : null);
  const remember = () => keep({ ...run, stage: run.stage === "running" ? "stopped" : run.stage });

  function readBook() {
    book = ledger = null;
    if (!run.files.signups || !run.files.statement) return null;
    try { const read = readColumns(run.files, run.columns ?? undefined); if (!hasProblems(read)) book = new Book(run.files, read.columns); return read; } catch { return { broken: true }; }
  }
  const settle = () => { ledger = new Ledger(book).load(run.decisions); for (const c of run.choices) ledger.choose(c); return reportOf(book, ledger, run.refused, run.modelUsed); };

  // ---- running
  async function go() {
    before = run.saved ? finishedBatches(run.saved.checkpoint).size : -1;
    stop = new AbortController(); run.stage = "running"; message = ""; feed = []; draw();
    let ended = false;
    try {
      const res = await fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ files: run.files, columns: run.columns ?? undefined, saved: run.saved ?? undefined }), signal: stop.signal });
      if (!res.ok || !res.body) { const e = await res.json().catch(() => ({})); throw new Error(e.error ?? "The server did not answer. Try again in a minute."); }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let text = "";
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        text += value; const parts = text.split("\n"); text = parts.pop();
        for (const p of parts) if (p && hear(JSON.parse(p))) ended = true;
      }
      if (!ended) throw new Error("The connection dropped. Your progress is saved, so you can carry on.");
    } catch (e) {
      if (run.stage !== "running") return;
      run.stage = run.saved ? "stopped" : "failed"; message = e.name === "AbortError" ? "" : e instanceof TypeError ? "The server could not be reached. Check your connection and carry on." : e.message; await remember(); draw();
    }
  }
  function hear(m) {
    if (m.type === "save") { run.saved = m.state; remember(); return false; }
    if (m.type === "step") { step(m); return false; }
    if (m.type === "more") {
      const now = run.saved ? finishedBatches(run.saved.checkpoint).size : 0;
      if (now > before) go(); else { run.stage = "stopped"; message = "The AI model is very slow right now. Your progress is saved, so wait a few minutes and carry on."; remember(); draw(); }
      return true;
    }
    if (m.type === "columns") { run.stage = "columns"; run.columns = m.read.columns; message = ""; draw(); return true; }
    if (m.type === "error") { run.stage = run.saved ? "stopped" : "failed"; message = m.error; remember(); draw(); return true; }
    Object.assign(run, { stage: "done", saved: null, decisions: m.decisions, refused: m.refused, columns: m.columns, modelUsed: m.modelUsed }); view = "person"; chosen = null; shown = 60; remember(); draw(); return true;
  }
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
    const box = h("div", { class: "cells", role: "img", "aria-label": `One square for each of the ${book.payments.length} payments on the statement` });
    for (const p of book.payments) { const c = h("i", { class: "cell", title: `Line ${p.line}, ${p.payer}, ${rupees(p.amount)}`, "data-s": "open" }); cells.set(p.line, c); box.append(c); }
    return box;
  }
  const key = (items) => h("ul", { class: "key caption-2" }, items.map(([s, label, value]) => h("li", {}, h("i", { class: "cell" + (s ? "" : " none"), "data-s": s ?? "" }), h("span", {}, label), value && h("strong", { class: "num" }, value))));

  function fileSlot(kind, title, hint) {
    const text = run.files[kind], input = h("input", { type: "file", accept: ".csv,text/csv", class: "sr", id: `f-${kind}`, onchange: () => take(kind, input.files[0]) });
    const slot = h("div", { class: "slot", ondragover: (e) => { e.preventDefault(); slot.classList.add("over"); }, ondragleave: () => slot.classList.remove("over"), ondrop: (e) => { e.preventDefault(); slot.classList.remove("over"); take(kind, e.dataTransfer.files[0]); } },
      h("p", { class: "title-3" }, title),
      text ? h("pre", { class: "peek mono", tabindex: "0", "aria-label": `First lines of the ${title.toLowerCase()}` }, text.split("\n").filter((l) => l.trim()).slice(0, 5).join("\n")) : h("p", { class: "body-6 quiet empty" }, hint),
      h("div", { class: "slot-foot" }, h("span", { class: "caption-2 quiet" }, text ? run.names[kind] : "CSV, up to 1.5 MB"), input, h("label", { class: "link button-sm", for: `f-${kind}` }, ic("upload-simple"), text ? "Replace" : "Choose file")));
    return slot;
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
    return [
      h("div", { class: "tabs", role: "group", "aria-label": "Files to match" },
        Object.entries(SIZES).map(([size, name]) => h("button", { type: "button", class: "tab title-4", "aria-pressed": String(run.source?.size === size), onclick: () => { run = fresh(size); message = ""; draw(); } }, `${name} sample`)),
        h("button", { type: "button", class: "tab title-4", "aria-pressed": String(!run.source), onclick: own }, "Your files")),
      h("div", { class: "slots" }, fileSlot("signups", "Sign up sheet", "The responses from your form. It needs a name, an amount and the payment reference the student typed."), fileSlot("statement", "Bank statement", "The statement for the days of your sign ups, with the description, date and amount of each payment.")),
      (message || trouble) && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message || trouble),
      h("div", { class: "bar" },
        h("p", { class: "body-3" }, book ? `${plural(book.signups.length, "sign up")} and ${plural(book.payments.length, "payment")}, ${rupees(book.payments.reduce((n, p) => n + p.amount, 0))} in total` : both ? "" : "Add both files to start."),
        h("div", { class: "acts" }, run.source && linkBtn("Make a new sample", () => { run = fresh(run.source.size, 1 + Math.floor(Math.random() * 1e6)); draw(); }, "arrow-counter-clockwise"), button("Start matching", go, { disabled: !both || read?.broken }))),
      !run.source && h("p", { class: "caption-2 quiet" }, "If a student wrote a note that has to be read, their name, note and possible payments go to Google’s Gemini. Phone numbers are left out. Read the ", h("a", { href: "/privacy.html" }, "privacy page"), " before using real files."),
      model === false && h("p", { class: "caption-2 quiet" }, "No AI model is connected here, so simple rules look at the notes and more students are left for you."),
    ];
  }

  const liveBox = {};
  function running() {
    readBook(); const going = run.stage === "running";
    liveBox.count = h("p", { class: "heading-5 num", "aria-live": "off" }); liveBox.sub = h("p", { class: "body-6 quiet", role: "status" }); liveBox.feed = h("ul", { class: "feed body-6" });
    const board = book ? grid() : null;
    if (book && run.saved) { const led = ledgerFrom(book, run.saved.checkpoint); for (const d of led.decisions()) paint(d.lines, d.status === "matched" ? "matched" : "waiting"); progress.settled = led.rows.size; progress.signups = book.signups.length; }
    queueMicrotask(live);
    return [
      h("div", { class: "bar" }, h("div", {}, liveBox.count, liveBox.sub),
        h("div", { class: "acts" }, going ? button("Stop", halt, { plain: true, icon: "stop-circle" }) : [linkBtn("Start over", over), button("Carry on", go, { icon: "play" })])),
      message && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message),
      board, book && key([["matched", "Matched"], ["waiting", "Waiting for you"], ["open", "Not settled yet"]]),
      going && h("div", { class: "feed-box" }, h("p", { class: "title-4" }, "What the agent is doing"), liveBox.feed),
    ];
  }
  function live() {
    if (!liveBox.count) return; const going = run.stage === "running", { settled, signups, batches, done } = progress;
    liveBox.count.textContent = signups ? `${settled} of ${signups} sign ups settled` : "Reading both files";
    liveBox.sub.textContent = going ? (batches ? `The agent reads the rest in small groups. ${done} of ${batches} done.` : "") : "Stopped. Progress is saved in this browser.";
    liveBox.feed.replaceChildren(...feed.map((f) => h("li", {}, ic(f.kind === "match" ? "check-circle" : f.kind === "reading" ? "note" : f.kind === "refused" ? "shield-check" : f.kind === "ask" ? "question" : f.kind === "missing" ? "x-circle" : "magnifying-glass", f.kind), h("span", {}, f.text))));
  }
  function halt() { run.stage = "stopped"; message = ""; stop.abort(); remember(); draw(); }
  function over() { const again = run.source ? fresh(run.source.size, run.source.seed ?? undefined) : { ...fresh(), source: null, files: run.files, names: run.names, columns: null }; run = again; message = ""; progress = { settled: 0, signups: 0, batches: 0, done: 0 }; forget(); draw(); }

  function columns() {
    let read; try { read = readColumns(run.files, run.columns ?? undefined); } catch { run.stage = "ready"; return ready(); }
    const pick = (kind, fields, needed) => h("fieldset", { class: "slot" }, h("legend", { class: "title-3" }, kind === "signups" ? "Sign up sheet" : "Bank statement"),
      Object.entries(fields).map(([f, what]) => { const sel = h("select", { id: `c-${kind}-${f}`, class: "body-6", onchange: () => { run.columns = structuredClone(read.columns); if (sel.value === "") delete run.columns[kind][f]; else run.columns[kind][f] = Number(sel.value); draw(); } }, h("option", { value: "" }, needed.includes(f) ? "Choose a column" : "Not in this file"), read.headers[kind].map((name, i) => h("option", { value: String(i), selected: read.columns[kind][f] === i }, name || `Column ${i + 1}`))); return h("div", { class: "field" }, h("label", { class: "caption-1", for: `c-${kind}-${f}` }, what[0].toUpperCase() + what.slice(1)), sel); }),
      read.problems[kind].map((p) => h("p", { class: "note body-6" }, ic("warning-circle"), p)));
    return [h("p", { class: "body-3" }, "Some columns could not be recognised. Choose what each one holds."), h("div", { class: "slots" }, pick("signups", SIGNUP_FIELDS, ["name", "amount", "reference"]), pick("statement", STATEMENT_FIELDS, ["details", "date", "credit"])),
      h("div", { class: "bar" }, h("p", { class: "body-6 quiet" }, hasProblems(read) ? "" : "Both files can be read now."), h("div", { class: "acts" }, linkBtn("Start over", over), button("Start matching", go, { disabled: hasProblems(read) })))];
  }

  function done() {
    readBook(); if (!book) { run.stage = "columns"; return columns(); }
    const report = settle(), { totals: t, counts: c } = report;
    if (view === "person" && !c.person && !run.choices.length) view = "matched";
    const extra = report.payments.filter((p) => !p.rows.length && !p.waiting.length);
    const tabs = [["person", "For you to check", c.person], ["matched", "Paid", c.matched], ["not_found", "No payment found", c.notFound], ["extra", "Money with no sign up", extra.length]];
    const list = view === "extra" ? extra.map((p) => ({ id: `l${p.line}`, title: p.payer, side: rupees(p.amount), sub: p.twiceOf ? `Same payer and amount as line ${p.twiceOf}` : `Line ${p.line}, ${p.date}`, icon: "coins", p }))
      : report.signups.filter((s) => s.status === view).map((s) => ({ id: `r${s.row}`, title: s.name, side: rupees(s.due), sub: s.kind === "reading" && s.status === "person" ? `Suggested: ${list2(s.lines.map((l) => book.byLine.get(l).payer))}` : s.status === "person" ? CASES[s.kind] ?? CASES.unclear : s.status === "matched" ? (s.by === "person" ? (s.quote ? "You said yes to this" : "You matched this") : s.clues.find((x) => x.kind !== "name")?.text ?? s.clues[0]?.text ?? "Matched") : s.by === "person" ? "You marked this" : "Nothing on the statement fits", icon: ICON[s.status], s }));
    if (view === "person") list.sort((a, b) => (b.s.kind === "reading") - (a.s.kind === "reading"));
    const wanted = list.filter((x) => !find || x.title.toLowerCase().includes(find.toLowerCase()));
    if (!wanted.some((x) => x.id === chosen)) chosen = wanted[0]?.id ?? null;
    const now = wanted.find((x) => x.id === chosen);
    const proof = h("div", { class: "proof" }, now ? proofFor({ item: now, book, report, files: run.files, decide, reopen: now.s?.by === "person" && run.choices.some((x) => x.rows.includes(now.s.row)) ? () => { run.choices = run.choices.filter((x) => !x.rows.includes(now.s.row)); remember(); view = "person"; draw(); } : null }) : h("p", { class: "body-3 quiet empty" }, find ? "No student with that name in this list." : view === "person" ? "Nothing left for you to check." : "Nothing in this list."));
    const narrow = matchMedia("(max-width: 899px)").matches;
    const items = h("ul", { class: "list" }, wanted.slice(0, shown).map((x) => h("li", {}, h("button", { type: "button", class: "item", "aria-pressed": String(x.id === chosen), onclick: () => { chosen = x.id; draw(); }, "data-id": x.id }, ic(x.icon, view), h("span", { class: "item-main" }, h("span", { class: "title-4" }, x.title), h("span", { class: "caption-2 quiet" }, x.sub)), h("span", { class: "caption-1 num" }, x.side)), narrow && x.id === chosen && proof)),
      wanted.length > shown && h("li", {}, linkBtn(`Show ${Math.min(60, wanted.length - shown)} more`, () => { shown += 60; draw(); })));
    const truth = answers(), marks = truth && score(report, truth);
    const seg = (s, n) => n > 0 && h("i", { "data-s": s, style: `flex-grow:${n}` });
    return [
      h("div", { class: "bar" }, h("div", {}, h("p", { class: "heading-5" }, `${c.matched} of ${c.signups} sign ups have a payment`), h("p", { class: "body-6 quiet" }, c.person ? `${plural(c.person, "student is", "students are")} waiting for you.${c.readings ? ` ${c.readings} of them need only a yes or no.` : ""}` : "Nothing is waiting for you.")),
        h("div", { class: "acts" }, linkBtn("Start over", over, "arrow-counter-clockwise"), button("Download report", () => { const a = h("a", { href: URL.createObjectURL(new Blob(["\ufeff" + reportCsv(report)], { type: "text/csv" })), download: "paidproof report.csv" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, { icon: "download-simple" }))),
      h("div", { class: "money" }, h("p", { class: "title-3" }, `${rupees(t.arrived)} arrived`), h("div", { class: "stack", role: "img", "aria-label": `${rupees(t.matched)} matched, ${rupees(t.waiting)} waiting for you, ${rupees(t.extra)} with no sign up` }, seg("matched", t.matched), seg("waiting", t.waiting), seg("extra", t.extra)), key([["matched", "Matched", rupees(t.matched)], ["waiting", "Waiting for you", rupees(t.waiting)], ["extra", "No sign up", rupees(t.extra)]])),
      marks && h("p", { class: "caption-2 quiet checked" }, ic(marks.matched.wrong ? "warning-circle" : "seal-check"), `Samples come with their true answers, so this can be marked: ${marks.matched.right} matches right, ${marks.matched.wrong} wrong.${c.readings ? ` ${marks.readings.right} of the ${c.readings} suggestions are right.` : ""}`),
      h("div", { class: "tabs", role: "group", "aria-label": "Lists" }, tabs.map(([id, name, n]) => h("button", { type: "button", class: "tab title-4", "aria-pressed": String(view === id), onclick: () => { view = id; chosen = null; shown = 60; draw(); } }, name, h("span", { class: "num count" }, String(n))))),
      h("div", { class: "split" }, h("div", { class: "side" }, h("label", { class: "find" }, ic("magnifying-glass"), h("span", { class: "sr" }, "Find a student"), h("input", { class: "body-6", type: "search", placeholder: view === "extra" ? "Find a payer" : "Find a student", value: find, id: "find", oninput: (e) => { find = e.target.value; const at = e.target.selectionStart; draw(); const i = document.getElementById("find"); i.focus(); i.setSelectionRange(at, at); } })), items), !narrow && proof),
      report.refused.length > 0 && h("details", { class: "refused" }, h("summary", { class: "title-4" }, `The checker turned down ${plural(report.refused.length, "suggestion")}`, ic("caret-down")), h("ul", { class: "body-6" }, report.refused.slice(0, 40).map((r) => h("li", {}, `${(r.rows ?? []).map((x) => book.byRow.get(x)?.name).filter(Boolean).join(" and ") || "Someone"}: ${r.problem}`)))),
    ];
  }
  function decide(choice) { run.choices.push(choice); chosen = null; remember(); draw(); root.querySelector(".item[aria-pressed=true]")?.focus({ preventScroll: true }); }

  function draw() {
    const y = root.querySelector(".list")?.scrollTop ?? 0, had = root.contains(document.activeElement) ? document.activeElement : null;
    const name = (el) => el.id || el.dataset.id || el.getAttribute("aria-label") || el.firstChild?.textContent || el.textContent;
    const screen = { ready, failed: ready, running, stopped: running, columns, done }[run.stage]();
    root.replaceChildren(...screen.flat().filter(Boolean)); root.dataset.stage = run.stage;
    const l = root.querySelector(".list"); if (l) l.scrollTop = y;
    if (had) [...root.querySelectorAll(had.tagName)].find((el) => name(el) === name(had))?.focus({ preventScroll: true });
  }
  function sample() { if (run.stage !== "running" && !(run.stage === "ready" && run.source)) over(); if (!run.source) run = fresh(); document.getElementById("match").scrollIntoView(); if (run.stage === "ready") { draw(); go(); } }
  function own() { if (run.stage === "running") return; if (run.source || run.stage !== "ready") { run = { ...fresh(), source: null, files: { signups: "", statement: "" }, names: {} }; message = ""; draw(); } }

  matchMedia("(max-width: 899px)").addEventListener("change", () => { if (run.stage === "done") draw(); });
  draw();
  recall().then((old) => { if (!old?.files || run.stage !== "ready" || !(old.stage === "done" || (old.stage === "stopped" && old.saved))) return; run = { ...run, ...old }; draw(); });
  fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: '{"action":"look"}' }).then((r) => r.json()).then((r) => { model = r.model; if (run.stage === "ready") draw(); }).catch(() => {});
  return { sample, own };
}
