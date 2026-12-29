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
import { tie } from "./threads.js";

const SIZES = { practice: "Small", big: "Large" };
const list2 = (names) => [...new Set(names)].join(" and ");
export const CASES = {
  same_payment: "Sent the same payment as someone else", paid_less: "Paid less than what is due", paid_more: "Paid more than what is due", unclear: "Not clear which payment is theirs",
};
// How the waiting students are grouped, quickest first
const GROUPS = [["Only a yes or no", ["reading"]], ["One payment, more than one student", ["same_payment"]], ["The amount is off", ["paid_less", "paid_more"]], ["Not clear", ["unclear"]]];
const groupOf = (kind) => { const i = GROUPS.findIndex(([, kinds]) => kinds.includes(kind)); return i < 0 ? GROUPS.length - 1 : i; };

export function startDesk(root) {
  let run = fresh(), stop, view = "person", chosen = null, shown = 60, find = "", feed = [], message = "", model = null;
  let book = null, ledger = null, cells = new Map(), before = -1, order = [], drawn = null;
  const narrow = matchMedia("(max-width: 899px)"), title = (text, cls = "") => h("h2", { class: `heading-3 ${cls}`.trim(), id: "match-h" }, text);

  function fresh(size = "practice", seed) { return { stage: "ready", ...sampleFiles(size, seed), saved: null, decisions: [], refused: [], choices: [] }; }
  function sampleFiles(size, seed) { const f = makeFest(size, seed); return { source: { size, seed: seed ?? null }, files: f.files, names: { signups: "sample signups.csv", statement: "sample statement.csv" }, columns: null }; }
  // A sample saved by an older version of this page no longer fits the answers made now, so it is not marked.
  const answers = () => { if (!run.source) return null; const f = makeFest(run.source.size, run.source.seed ?? undefined); return f.files.signups === run.files.signups && f.files.statement === run.files.statement ? f.answers : null; };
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
      h("div", { class: "head" }, title("Match a fest"), h("div", { class: "seg", role: "group", "aria-label": "Files to match" }, Object.entries(SIZES).map(([size, name]) => pick(`${name} sample`, run.source?.size === size, () => { run = fresh(size); message = ""; draw(); })), pick("Your files", !run.source, own))),
      h("div", { class: "files" }, fileCard("signups", "Sign up sheet", "The responses from your form, with each student’s name, amount and typed payment reference."), fileCard("statement", "Bank statement", "The days of your sign ups, with the date, description and amount of each payment.")),
      (message || trouble) && h("p", { class: "note body-6", role: "alert" }, ic("warning-circle"), message || trouble),
      h("div", { class: "head" }, h("div", {}, h("p", { class: "title-2" }, book ? `${rupees(book.payments.reduce((n, p) => n + p.amount, 0))} came in. Who paid it?` : both ? "" : "Add both files to start"),
        run.source && h("p", { class: "caption-2 quiet" }, "Every student and payment in this sample is made up.")),
        h("div", { class: "acts" }, run.source && linkBtn("Make a new sample", () => { run = fresh(run.source.size, 1 + Math.floor(Math.random() * 1e6)); draw(); }, "arrow-counter-clockwise"), button("Start matching", go, { disabled: !both || read?.broken }))),
      !run.source && h("p", { class: "caption-2 quiet" }, "If a student wrote a note that has to be read, their name, note and possible payments go to Google’s Gemini. Phone numbers are left out. Read the ", h("a", { href: "/privacy.html" }, "privacy page"), " before using real files."),
      model === false && h("p", { class: "caption-2 quiet" }, "No AI model is connected here, so simple rules look at the notes and more students are left for you."),
    ];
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
    liveBox.feed.replaceChildren(...feed.map((f) => h("li", {}, ic(f.kind === "match" ? "check-circle" : f.kind === "reading" ? "note" : f.kind === "refused" ? "shield-check" : f.kind === "ask" ? "question" : f.kind === "missing" ? "x-circle" : "magnifying-glass", f.kind), h("span", {}, f.text))));
  }
  function halt() { run.stage = "stopped"; message = ""; stop.abort(); remember(); draw(); }
  function over() { const again = run.source ? fresh(run.source.size, run.source.seed ?? undefined) : { ...fresh(), source: null, files: run.files, names: run.names, columns: null }; run = again; message = ""; progress = { settled: 0, signups: 0, batches: 0, done: 0 }; forget(); draw(); }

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
  const whyPaid = (s) => (s.by === "person" ? (s.quote ? "You said yes to this" : "You matched this") : s.clues.find((x) => x.kind !== "name")?.text ?? s.clues[0]?.text ?? "Matched");
  const about = (s) => (s.status === "matched" ? whyPaid(s) : s.status === "not_found" ? (s.by === "person" ? "You marked this" : "Nothing on the statement fits") : s.kind === "reading" ? `Suggested: ${list2(s.lines.map((l) => book.byLine.get(l).payer))}` : CASES[s.kind] ?? CASES.unclear);

  function done() {
    readBook(); if (!book) { run.stage = "columns"; return columns(); }
    const report = settle(), { totals: t, counts: c } = report;
    const extra = report.payments.filter((p) => !p.rows.length && !p.waiting.length);
    const list = view === "extra" ? extra.map((p) => ({ id: `l${p.line}`, title: p.payer, side: rupees(p.amount), sub: p.twiceOf ? `Same payer and amount as line ${p.twiceOf}` : `Line ${p.line}, ${p.date}`, p }))
      : report.signups.filter((s) => s.status === view).map((s) => ({ id: `r${s.row}`, title: s.name, side: rupees(s.due), sub: about(s), group: view === "person" ? groupOf(s.kind) : undefined, s }));
    if (view === "person") list.sort((a, b) => a.group - b.group);
    const wanted = list.filter((x) => !find || x.title.toLowerCase().includes(find.toLowerCase()));
    order = wanted.map((x) => x.id); if (!order.includes(chosen)) chosen = order[0] ?? null;
    const at = order.indexOf(chosen), now = wanted[at]; if (at >= shown) shown = at + 20;

    const reopen = now?.s?.by === "person" && run.choices.some((x) => x.rows.includes(now.s.row)) ? () => { run.choices = run.choices.filter((x) => !x.rows.includes(now.s.row)); remember(); view = "person"; draw(); } : null;
    const blank = find ? ["magnifying-glass", "No one with that name here", "Try another list, or clear the search."] : view === "person" ? ["seal-check", "Everyone is checked", "Download the report for your team."] : ["seal-check", "This list is empty", ""];
    const proof = h("div", { class: "proof" }, now ? [
      h("div", { class: "proof-top" }, h("p", { class: "caption-1 quiet num" }, `${at + 1} of ${order.length}`), h("div", { class: "acts" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Previous", disabled: at === 0, onclick: () => move(-1) }, ic("arrow-left")), h("button", { type: "button", class: "icon-btn", "aria-label": "Next", disabled: at === order.length - 1, onclick: () => move(1) }, ic("arrow-right")))),
      proofFor({ item: now, book, report, files: run.files, decide, reopen }),
    ] : h("div", { class: "clear" }, ic(blank[0], "ok"), h("p", { class: "heading-5" }, blank[1]), h("p", { class: "body-3 quiet" }, blank[2]), view === "person" && !find && button("Download report", () => save(report), { icon: "download-simple" })));

    const row = (x) => h("li", {}, h("button", { type: "button", class: "item", "aria-pressed": String(x.id === chosen), onclick: () => { chosen = x.id; draw(); }, "data-id": x.id }, h("span", { class: "title-3" }, x.title), h("span", { class: "caption-1 num" }, x.side), h("span", { class: "caption-2 quiet" }, x.sub)), narrow.matches && x.id === chosen && proof);
    const items = h("ul", { class: "list" }, wanted.slice(0, shown).map((x, i) => [x.group !== undefined && x.group !== wanted[i - 1]?.group && h("li", { class: "group caption-3" }, h("span", {}, GROUPS[x.group][0]), h("span", { class: "num" }, String(wanted.filter((y) => y.group === x.group).length))), row(x)]),
      wanted.length > shown && h("li", {}, linkBtn(`Show ${Math.min(60, wanted.length - shown)} more`, () => { shown += 60; draw(); })));
    const truth = answers(), marks = truth && score(report, truth);
    const seg = (s, n) => n > 0 && h("i", { "data-s": s, style: `flex-grow:${n}` });
    const tile = (id, colour, name, n, money) => h("button", { type: "button", class: "tile", "aria-pressed": String(view === id), onclick: () => { view = id; chosen = null; shown = 60; find = ""; draw(); } }, h("span", { class: "key-line title-4" }, h("i", { class: "cell", "data-s": colour }), name), h("span", { class: "heading-4" }, n.toLocaleString("en-IN")), h("span", { class: "caption-2 num" }, money));
    return [
      h("div", { class: "head" }, h("div", {}, title(`${c.matched} of ${c.signups} students have paid`), h("p", { class: "body-3 quiet" }, c.person ? `${plural(c.person, "student needs", "students need")} your eyes.${c.readings ? (c.person === 1 ? " It is only a yes or no." : ` ${c.readings} of them ${c.readings === 1 ? "is" : "are"} only a yes or no.`) : ""}` : "Every student is settled.")),
        h("div", { class: "acts" }, linkBtn("Start over", over, "arrow-counter-clockwise"), button("Download report", () => save(report), { icon: "download-simple" }))),
      h("div", { class: "stack", role: "img", "aria-label": `${rupees(t.arrived)} arrived. ${rupees(t.matched)} is matched, ${rupees(t.waiting)} is waiting for you, ${rupees(t.extra)} has no sign up.` }, seg("matched", t.matched), seg("waiting", t.waiting), seg("extra", t.extra)),
      h("div", { class: "tiles", role: "group", "aria-label": "Lists" }, tile("person", "waiting", "For you to check", c.person, `${rupees(t.waiting)} waiting`), tile("matched", "matched", "Paid", c.matched, `${rupees(t.matched)} matched`), tile("not_found", "not_found", "No payment found", c.notFound, `${rupees(t.notFound)} still due`), tile("extra", "extra", "Extra payments", extra.length, `${rupees(t.extra)} to look into`)),
      marks && h("p", { class: "caption-2 quiet verdict" }, ic(marks.matched.wrong ? "warning-circle" : "seal-check"), `This sample comes with its true answers: ${marks.matched.right} matches are right and ${marks.matched.wrong} ${marks.matched.wrong === 1 ? "is" : "are"} wrong.${c.readings ? ` Of the ${plural(c.readings, "suggestion")}, ${marks.readings.right} ${marks.readings.right === 1 ? "is" : "are"} right.` : ""}`),
      h("div", { class: `split${list.length ? "" : " bare"}` }, list.length > 0 && h("div", { class: "side" }, h("label", { class: "find" }, ic("magnifying-glass"), h("span", { class: "sr" }, view === "extra" ? "Find a payer" : "Find a student"), h("input", { class: "body-6", type: "search", placeholder: view === "extra" ? "Find a payer" : "Find a student", value: find, id: "find", oninput: (e) => { find = e.target.value; const p = e.target.selectionStart; draw(); const i = document.getElementById("find"); i.focus(); i.setSelectionRange(p, p); } })), items), !(narrow.matches && now) && proof),
      report.refused.length > 0 && h("details", { class: "refused" }, h("summary", { class: "title-4" }, `The checker turned down ${plural(report.refused.length, "suggestion")}`, ic("caret-down")), h("ul", { class: "body-6" }, report.refused.slice(0, 40).map((r) => h("li", {}, `${(r.rows ?? []).map((x) => book.byRow.get(x)?.name).filter(Boolean).join(" and ") || "Someone"}: ${r.problem}`)))),
    ];
  }

  // ---- deciding, moving and undoing
  const toast = h("div", { class: "toast body-5", role: "status" }); document.body.append(toast); let fade;
  function tell(text, undo) { clearTimeout(fade); toast.replaceChildren(h("span", {}, text), h("button", { type: "button", class: "button-sm", onclick: undo }, "Undo")); toast.classList.add("on"); fade = setTimeout(() => toast.classList.remove("on"), 7000); }
  function show(id) { chosen = id; draw(); if (narrow.matches) root.querySelector(".item[aria-pressed=true]")?.scrollIntoView({ block: "start", behavior: "instant" }); }
  const move = (by) => { const id = order[order.indexOf(chosen) + by]; if (id) show(id); };
  function decide(choice) {
    const was = chosen, i = order.indexOf(was), gone = new Set(choice.rows.map((r) => `r${r}`)), names = list2(choice.rows.map((r) => book.byRow.get(r).name)), are = choice.rows.length > 1 ? "are" : "is";
    run.choices.push(choice); remember(); show([...order.slice(i + 1), ...order.slice(0, i).reverse()].find((id) => !gone.has(id)) ?? null);
    tell(choice.no ? `${names} moved to Not clear` : choice.lines.length ? `${names} ${are} marked as paid` : `${names} ${are} marked as not paid`, () => { run.choices = run.choices.filter((c) => c !== choice); toast.classList.remove("on"); view = "person"; find = ""; remember(); show(was); });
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
    const screen = { ready, failed: ready, running, stopped: running, columns, done }[run.stage]();
    root.replaceChildren(...screen.flat(Infinity).filter(Boolean)); root.dataset.stage = run.stage; if (run.stage !== "done") toast.classList.remove("on");
    const l = root.querySelector(".list"), on = l?.querySelector(".item[aria-pressed=true]");
    if (l) { l.scrollTop = y; if (on && !narrow.matches) { const top = on.offsetTop, end = top + on.offsetHeight; if (top < l.scrollTop + 48) l.scrollTop = top - 48; else if (end > l.scrollTop + l.clientHeight) l.scrollTop = end - l.clientHeight + 8; } }
    const mark = `${view}${chosen}`; root.querySelectorAll(".pairing").forEach((p) => tie(p, { still: mark === drawn })); drawn = mark;
    if (had) [...root.querySelectorAll(had.tagName)].find((el) => name(el) === name(had))?.focus({ preventScroll: true });
  }
  function sample() { if (run.stage !== "running" && !(run.stage === "ready" && run.source)) over(); if (!run.source) run = fresh(); document.getElementById("match").scrollIntoView(); if (run.stage === "ready") { draw(); go(); } }
  function own() { if (run.stage === "running") return; if (run.source || run.stage !== "ready") { run = { ...fresh(), source: null, files: { signups: "", statement: "" }, names: {} }; message = ""; draw(); } }

  narrow.addEventListener("change", () => { if (run.stage === "done") draw(); });
  draw();
  recall().then((old) => { if (!old?.files || run.stage !== "ready" || !(old.stage === "done" || (old.stage === "stopped" && old.saved))) return; run = { ...run, ...old }; draw(); });
  fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: '{"action":"look"}' }).then((r) => r.json()).then((r) => { model = r.model; if (run.stage === "ready") draw(); }).catch(() => {});
  return { sample, own };
}
