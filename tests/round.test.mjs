// The whole job on several made up fests, marked against the true answers.
import test from "node:test";
import assert from "node:assert/strict";
import { makeReplies } from "../data/replies.js";
import { lookAgain, openDesk, sendLetters, writeLetters } from "../lib/follow.js";
import { addStatement } from "../lib/statement.js";
import { KEY, boxed, mark, start } from "./helpers.mjs";

test("a whole round: ask, listen, check again, add a newer statement, and never a false match", async () => {
  await Promise.all([["practice"], ["unseen"], ["practice", 5], ["unseen", 12]].map(([name, seed]) => boxed(async (box) => {
    const { base, answers } = await start(name, seed), before = mark(base, answers).k;
    const { saved, letters } = await writeLetters({ desk: openDesk(base), provider: null });
    assert.deepEqual(await box.check(KEY), []);
    const sent = await sendLetters({ desk: openDesk(base), saved, letters, box, deskKey: KEY });
    for (const s of sent) base.asks[s.row] = [s];
    const next = makeReplies(name, seed, sent.map((s) => s.row)); for (const r of next.replies) assert.ok(await box.answer(sent.find((s) => s.row === r.row).token, r.text));
    const came = await box.check(KEY); assert.equal(came.length, next.replies.length);
    for (const c of came) base.log.push({ t: "reply", row: c.row, text: c.text });
    base.log.push({ t: "found", decisions: (await lookAgain({ desk: openDesk(base), rows: came.map((c) => c.row), provider: null })).found });
    const mid = mark(base, next.answers).k; assert.equal(mid.matched.wrong, 0, `${name} ${seed}`); assert.ok(mid.matched.right > before.matched.right);
    const old = openDesk(base).book, more = addStatement(base.files.statement, next.statement, base.columns.statement);
    base.files = { ...base.files, statement: more.text }; const fresh = openDesk(base).book.payments.map((p) => p.line).filter((l) => !old.byLine.has(l)); assert.equal(fresh.length, more.added);
    if (fresh.length) base.log.push({ t: "found", decisions: (await lookAgain({ desk: openDesk(base), fresh, provider: null })).found });
    const end = mark(base, next.answers).k; assert.equal(end.matched.wrong, 0, `${name} ${seed}`); assert.equal(end.notFound.wrong, 0); assert.ok(end.matched.right >= mid.matched.right);
  })));
});
