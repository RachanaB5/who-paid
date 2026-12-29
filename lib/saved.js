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
  for (const e of log) { if (e.t === "reply") book.hear(e.row, e.text); else if (e.t === "found") ledger.replace(e.decisions); else if (e.rows) ledger.choose(e); }
  return ledger;
}
