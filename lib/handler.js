// Answers /api/run. Files are read in memory and never stored here. Progress goes back to the browser as it is made.
import { modelFrom } from "./agent.js";
import { runMatch } from "./run.js";

// Only for testing the stop button without a model. Off unless set.
const SLOW = Number(process.env.PAIDPROOF_SLOW_MS ?? 0);
const MAX_TEXT = 1_500_000, MAX_ROWS = 1200;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const seen = new Map();
function limit(who) {
  const now = Date.now(), mine = (seen.get(who) ?? []).filter((t) => now - t < 600000);
  if (mine.length >= 40) throw bad("That is a lot of runs. Wait ten minutes and try again.", 429);
  mine.push(now); seen.set(who, mine); if (seen.size > 2000) seen.clear();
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
  return { files: { signups, statement }, columns, saved: body.saved?.v === 1 && body.saved.checkpoint ? body.saved : undefined };
}

const friendly = (e) => {
  const text = String(e?.message ?? e);
  if (e?.status) return text;
  if (/429|rate|quota|resource.?exhausted/i.test(text)) return "The AI model is busy right now. Your progress is saved, so wait a minute and carry on.";
  if (/different files|belongs to/i.test(text)) return "That saved progress is for other files. Start again.";
  return "Something stopped the run. Your progress is saved, so you can carry on.";
};

export async function respond(req, res, body, { seconds = 280 } = {}) {
  res.setHeader("cache-control", "no-store");
  const json = (status, value) => { res.statusCode = status; res.setHeader("content-type", "application/json; charset=utf-8"); res.end(JSON.stringify(value)); };
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  if (body?.action === "look") return json(200, { model: Boolean(modelFrom()) });
  let job;
  try { limit(String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0]); job = check(body); } catch (e) { return json(e.status ?? 400, { error: friendly(e) }); }

  res.statusCode = 200; res.setHeader("content-type", "application/x-ndjson; charset=utf-8"); res.setHeader("x-accel-buffering", "no");
  const stop = new AbortController(); let open = true;
  const close = () => { open = false; stop.abort(); };
  res.on("close", close);
  // Leave before the host cuts the line. The browser then carries on from the last save.
  const timer = setTimeout(() => { if (open) { res.end(JSON.stringify({ type: "more" }) + "\n"); close(); } }, seconds * 1000);
  const send = (m) => { if (open) res.write(JSON.stringify(m) + "\n"); };
  let lastSave = "";
  try {
    const report = await runMatch({
      ...job, signal: stop.signal,
      tell: (e) => send({ type: "step", ...e }),
      save: (state) => { const c = state.checkpoint, mark = `${c.completedNodeIds}|${JSON.stringify(c.state).split('"batchDone"').length}`; if (mark !== lastSave) { lastSave = mark; send({ type: "save", state }); } },
      beforeBatch: SLOW ? () => new Promise((r) => setTimeout(r, SLOW)) : undefined,
    });
    send({ type: "done", decisions: report.decisions, refused: report.refused, columns: report.columns, modelUsed: report.modelUsed });
  } catch (e) {
    if (open && e?.code === "columns") send({ type: "columns", read: e.read });
    else if (open) { if (!e?.status) console.error("run:", String(e?.message ?? e).slice(0, 300)); send({ type: "error", error: friendly(e) }); }
  } finally { clearTimeout(timer); if (open) res.end(); open = false; }
}
