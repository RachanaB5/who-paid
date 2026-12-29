import { matchSure } from "./exact.js";
import { Ledger } from "./ledger.js";

// What finished before the crash: every batch the checkpoint recorded as done, and nothing else.
export function finishedBatches(checkpoint, part = "decisions") {
  const found = new Map();
  const walk = (v) => {
    if (!v || typeof v !== "object") return;
    if (v.batchDone !== undefined && Array.isArray(v[part])) { found.set(v.batchDone, v[part]); return; }
    for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x);
  };
  walk(checkpoint?.state);
  return found;
}

// The ledger as it stood at a save point: the exact matches, plus every finished batch.
export function ledgerFrom(book, checkpoint) {
  const ledger = new Ledger(book);
  matchSure(book, ledger);
  for (const decisions of finishedBatches(checkpoint).values()) ledger.load(decisions);
  return ledger;
}

// Everything that happened after the first run, in order: answers, later findings and the organiser's own choices.
export function ledgerAfter(book, decisions, log = []) {
  const ledger = new Ledger(book).load(decisions);
  for (const e of log) { if (e.t === "reply") book.hear(e.row, e.text); else if (e.t === "found") ledger.replace(e.decisions); else if (!e.t && e.rows) ledger.choose(e); }
  return ledger;
}

// The messages a save holds so far. While they are being written, finished groups sit under the runs still in flight.
export const lettersIn = (saved) => { const found = new Map(), walk = (v) => { if (!v || typeof v !== "object") return; if (Array.isArray(v.letters) && v.letters[0]?.why) { for (const l of v.letters) found.set(l.row, l); return; } for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x); }; const s = saved?.checkpoint?.state; walk(s?.inFlightChildRuns); walk(s?.nodes); return [...found.values()].sort((a, b) => a.row - b.row); };
