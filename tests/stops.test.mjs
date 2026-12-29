// Stopped halfway while writing or while reading answers, then carried on.
import test from "node:test";
import assert from "node:assert/strict";
import { makeReplies } from "../data/replies.js";
import { lettersIn, lookAgain, openDesk, writeLetters } from "../lib/follow.js";
import { finishedBatches } from "../lib/run.js";
import { start } from "./helpers.mjs";

test("stopped at any point while writing: finished messages are kept, none is written twice, and it waits for a yes", async () => {
  const { base } = await start("unseen"), saves = [];
  const whole = await writeLetters({ desk: openDesk(base), provider: null, save: (s) => { saves.push(JSON.stringify(s)); } });
  assert.ok(whole.letters.length >= 12); assert.equal(whole.saved.checkpoint.phase, "waiting"); let partway = 0;
  for (const s of saves) {
    const saved = JSON.parse(s), done = new Set(lettersIn(saved).map((l) => l.row)), again = [];
    if (saved.checkpoint.phase === "waiting") continue;
    if (done.size && done.size < whole.letters.length) partway += 1;
    const r = await writeLetters({ desk: openDesk(base), provider: null, saved, tell: (e) => { if (e.kind === "wrote" && done.has(e.rows[0])) again.push(e.rows[0]); } });
    assert.deepEqual(again, []); assert.deepEqual(r.letters.map((l) => [l.row, l.text]), whole.letters.map((l) => [l.row, l.text]));
  }
  assert.ok(partway >= 2, "some saves were halfway");
});

test("stopped at any point while reading answers: finished groups are not read again and the result is the same", async () => {
  const { base } = await start("practice"), { letters } = await writeLetters({ desk: openDesk(base), provider: null }), next = makeReplies("practice", undefined, letters.map((l) => l.row));
  base.log = next.replies.map((r) => ({ t: "reply", row: r.row, text: r.text })); const rows = next.replies.map((r) => r.row), saves = [], flat = (found) => found.flatMap((d) => d.rows.map((r) => `${r} ${d.status} ${d.kind ?? ""} ${d.lines}`)).sort();
  const whole = await lookAgain({ desk: openDesk(base), rows, provider: null, save: (s) => { saves.push(JSON.stringify(s)); } }); assert.ok(saves.length >= 4);
  for (const s of saves) { const saved = JSON.parse(s), done = finishedBatches(saved.checkpoint), again = []; const r = await lookAgain({ desk: openDesk(base), rows, provider: null, saved, beforeBatch: (b) => { if (done.has(b)) again.push(b); } }); assert.deepEqual(again, []); assert.deepEqual(flat(r.found), flat(whole.found)); }
});
