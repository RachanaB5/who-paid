// Answers /api/run and /api/box. Files are read in memory and never stored here. Progress goes back to the browser as
// it is made. Only a message the organiser approved, and the answer to it, are kept, behind a private link.
import { resolveFutureAgiTraceSink } from "@future-agi/omega-core";
import { modelFrom } from "./agent.js";
import { mailFrom, mailbox } from "./box.js";
import { lookAgain, openDesk, sendLetters, writeLetters } from "./follow.js";
import { cleanKnown } from "./memory.js";
import { runMatch } from "./run.js";

// Only for testing the stop button without a model. Off unless set.
const SLOW = Number(process.env.WHOPAID_SLOW_MS ?? 0), pause = SLOW ? () => new Promise((r) => setTimeout(r, SLOW)) : undefined;
const MAX_TEXT = 1_500_000, MAX_ROWS = 1200;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const seen = new Map();
function limit(req, kind, most) {
  const who = `${kind} ${String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0]}`, now = Date.now(), mine = (seen.get(who) ?? []).filter((t) => now - t < 600000);
  if (mine.length >= most) throw bad("That is a lot of requests. Wait ten minutes and try again.", 429);
  mine.push(now); seen.set(who, mine); if (seen.size > 5000) seen.clear();
}
const small = (c, max = 40) => c && typeof c === "object" ? Object.fromEntries(Object.entries(c).filter(([, i]) => Number.isInteger(i) && i >= 0 && i < max)) : undefined;

export function check(body) {
  const { signups, statement } = body?.files ?? {};
  if (typeof signups !== "string" || !signups.trim()) throw bad("Add the sign up sheet as a CSV file.");
  if (typeof statement !== "string" || !statement.trim()) throw bad("Add the bank statement as a CSV file.");
  if (signups.length > MAX_TEXT || statement.length > MAX_TEXT) throw bad("Each file has to be under 1.5 MB.", 413);
  if (signups.split("\n").length > MAX_ROWS) throw bad(`This page handles up to ${MAX_ROWS} sign ups at a time. Run a bigger sheet from the terminal.`, 413);
  if (/\u0000|%PDF|^PK/.test(signups.slice(0, 2000)) || /\u0000|%PDF|^PK/.test(statement.slice(0, 2000))) throw bad("These need to be CSV files. In Excel or Google Sheets, choose Download as CSV.");
  const columns = body.columns ? { signups: small(body.columns.signups) ?? {}, statement: small(body.columns.statement) ?? {} } : undefined;
  return { files: { signups, statement }, columns, known: cleanKnown(body.known), saved: body.saved?.v === 1 && body.saved.checkpoint ? body.saved : undefined };
}
// What the browser remembers of the run so far. Shapes are checked here, and the ledger checks the rest against the files.
const rowsOk = (r) => Array.isArray(r) && r.length > 0 && r.every(Number.isInteger), listOf = (v, ok, most = 6000) => (Array.isArray(v) ? v : []).slice(0, most).filter(ok);
const decisionOk = (d) => d && rowsOk(d.rows) && Array.isArray(d.lines);
export function checkDesk(body) {
  const job = check(body); if (!job.columns) throw bad("Match the files first.");
  const log = listOf(body.log, (e) => e && (e.t === "reply" ? Number.isInteger(e.row) && typeof e.text === "string" : e.t === "found" ? Array.isArray(e.decisions) : !e.t && rowsOk(e.rows) && (e.no || Array.isArray(e.lines))))
    .map((e) => (e.t === "reply" ? { t: "reply", row: e.row, text: e.text.slice(0, 500) } : e.t === "found" ? { t: "found", decisions: e.decisions.filter(decisionOk) } : e));
  const asks = Object.fromEntries(Object.entries(body.asks ?? {}).slice(0, MAX_ROWS).filter(([, l]) => Array.isArray(l)).map(([row, l]) => [row, l.slice(0, 2).map((a) => ({ round: a?.round, text: String(a?.text ?? "").slice(0, 600) }))]));
  return { ...job, decisions: listOf(body.decisions, decisionOk), log, asks, rows: listOf(body.rows, Number.isInteger), fresh: listOf(body.fresh, Number.isInteger), letters: listOf(body.letters, (l) => Number.isInteger(l?.row), MAX_ROWS), desk: body.desk };
}

const friendly = (e) => {
  const text = String(e?.message ?? e);
  if (e?.status) return text;
  if (/\b(429|50[0234]|529)\b|quota|resource.?exhausted|high demand|overloaded/i.test(text)) return "The AI model is busy right now. Your progress is saved, so wait a minute and carry on.";
  if (/different files|belongs to/i.test(text)) return "That saved progress is for other files. Start again.";
  if (/No message was chosen|nothing waiting/i.test(text)) return "Choose at least one message to send.";
  return "Something stopped the run. Your progress is saved, so you can carry on.";
};

// Each action does its work with the same four things: a way to report, to save, to be stopped, and to slow down in tests.
const post = () => { const mail = mailFrom(); return mail && mailbox(mail); };
const WORK = {
  async run(job, io) { const r = await runMatch({ ...job, ...io }); return { type: "done", decisions: r.decisions, refused: r.refused, columns: r.columns, modelUsed: r.modelUsed }; },
  async write(job, io) { return { type: "letters", ...(await writeLetters({ desk: openDesk(job), asks: job.asks, saved: job.saved, ...io })) }; },
  async send(job, io) { return { type: "sent", sent: await sendLetters({ desk: openDesk(job), saved: job.saved, letters: job.letters, box: post(), deskKey: job.desk, signal: io.signal }) }; },
  async hear(job, io) { const r = await lookAgain({ desk: openDesk(job), rows: job.rows, fresh: job.fresh, saved: job.saved, ...io }); return { type: "found", decisions: r.found, refused: r.refused }; },
};

const answer = (res, status, value) => { res.statusCode = status; res.setHeader("cache-control", "no-store"); res.setHeader("content-type", "application/json; charset=utf-8"); res.end(JSON.stringify(value)); };
export async function respond(req, res, body, { seconds = 280 } = {}) {
  if (req.method !== "POST") return answer(res, 405, { error: "Use POST." });
  if (body?.action === "look") return answer(res, 200, { model: Boolean(modelFrom()), mail: Boolean(mailFrom()) });
  const name = Object.hasOwn(WORK, body?.action ?? "run") ? body?.action ?? "run" : "run"; let job;
  try { limit(req, name === "run" ? "run" : "follow", name === "run" ? 40 : 150); job = name === "run" ? check(body) : checkDesk(body); } catch (e) { return answer(res, e.status ?? 400, { error: friendly(e) }); }

  res.statusCode = 200; res.setHeader("cache-control", "no-store"); res.setHeader("content-type", "application/x-ndjson; charset=utf-8"); res.setHeader("x-accel-buffering", "no");
  const stop = new AbortController(); let open = true;
  const close = () => { open = false; stop.abort(); };
  res.on("close", close);
  // Leave before the host cuts the line. The browser then carries on from the last save.
  const timer = setTimeout(() => { if (open) { res.end(JSON.stringify({ type: "more" }) + "\n"); close(); } }, seconds * 1000);
  const send = (m) => { if (open) res.write(JSON.stringify(m) + "\n"); };
  let lastSave = "";
  try {
    send(await WORK[name](job, {
      signal: stop.signal, beforeBatch: pause, tell: (e) => send({ type: "step", ...e }),
      save: (state) => { const c = state.checkpoint, mark = `${c.completedNodeIds}|${JSON.stringify(c.state).length}`; if (mark !== lastSave) { lastSave = mark; send({ type: "save", state }); } },
    }));
  } catch (e) {
    if (open && e?.code === "columns") send({ type: "columns", read: e.read });
    else if (open) { if (!e?.status) console.error(`${name}:`, String(e?.message ?? e).slice(0, 300)); send({ type: "error", error: friendly(e) }); }
  } finally {
    clearTimeout(timer);
    // A hosted function may sleep as soon as it has answered, so traces leave first. They never hold a run up for long.
    const traces = resolveFutureAgiTraceSink(); if (traces) await Promise.race([traces.flush().catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
    if (open) res.end(); open = false;
  }
}

// The mailbox: a student reads their one question and answers it, the organiser's page collects the answers.
export async function respondBox(req, res, body) {
  if (req.method !== "POST") return answer(res, 405, { error: "Use POST." });
  try {
    limit(req, "box", 1200); const box = post(); if (!box) throw bad("There is no mailbox on this site.", 503);
    if (body?.action === "look") { const l = await box.look(body.token); return l ? answer(res, 200, l) : answer(res, 404, { error: "This link is not valid any more. Ask your fest team for a new one." }); }
    if (body?.action === "answer") return (await box.answer(body.token, body.text)) ? answer(res, 200, { ok: true }) : answer(res, 409, { error: "That answer could not be saved. The link may be closed, or you have already answered three times." });
    if (body?.action === "check") return answer(res, 200, { replies: await box.check(body.desk) });
    if (body?.action === "close") { await box.close(body.desk); return answer(res, 200, { ok: true }); }
    throw bad("That is not something the mailbox can do.");
  } catch (e) { if (!e.status) console.error("box:", String(e?.message ?? e).slice(0, 200)); return answer(res, e.status ?? 502, { error: e.status ? e.message : "The mailbox did not answer. Try again in a minute." }); }
}
