// Remembering who pays for whom, and the mailbox that holds questions and answers.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFest } from "../data/fests.js";
import { makeNext } from "../data/replies.js";
import { fileMail, mailbox, redisMail } from "../lib/box.js";
import { Book } from "../lib/book.js";
import { Ledger } from "../lib/ledger.js";
import { cleanKnown, forget, learn } from "../lib/memory.js";
import { runMatch } from "../lib/run.js";
import { score } from "../lib/score.js";

async function firstFest() { // the organiser says yes to every suggestion that is right
  const { files, answers } = makeFest("practice"), truth = new Map(answers.map((a) => [a.row, a])), r = await runMatch({ files, provider: null }), book = new Book(files, r.columns), ledger = new Ledger(book).load(r.decisions);
  for (const s of book.signups) { const a = truth.get(s.row); if (ledger.rows.get(s.row).status !== "matched" && ["parent", "script", "shop"].includes(a.kind)) ledger.choose({ rows: [s.row], lines: a.refs.map((x) => book.byRef.get(x).line) }); }
  return learn(book, ledger);
}

test("the next fest: known payers are suggested, never settled, and forgotten when told", async () => {
  const known = await firstFest(), { files, answers } = makeNext(), back = answers.filter((a) => a.kind === "returning"); assert.ok(back.length >= 5);
  const plain = await runMatch({ files, provider: null }), with_ = await runMatch({ files, known, provider: null }), of = (r) => r.signups.filter((s) => back.some((a) => a.row === s.row));
  assert.ok(of(plain).every((s) => s.kind !== "reading")); assert.ok(of(with_).filter((s) => s.kind === "reading").length >= 5); assert.ok(of(with_).every((s) => s.status !== "matched"));
  const k = score(with_, answers); assert.equal(k.matched.wrong, 0); assert.equal(k.readings.wrong, 0); assert.match(of(with_).find((s) => s.kind === "reading").reason, /at an earlier fest/);
  const none = known.reduce((list, f) => forget(list, f), known); assert.deepEqual(none, []);
  assert.deepEqual(cleanKnown([{ upiId: 4 }, null, "x", { upiId: "a@b", payer: "A", student: "B", extra: 1 }]), [{ upiId: "a@b", payer: "A", student: "B", phone: "", when: 0 }]);
});

test("only payers who are not students themselves are remembered", async () => {
  const known = await firstFest(), names = new Set(makeFest("practice").answers.map((a) => a.name.toUpperCase()));
  assert.ok(known.length >= 5); assert.ok(known.every((k) => !names.has(k.payer)));
});

// A stand in for the web mailbox: just enough Redis, behind the same REST address shape.
function fakeRedis() {
  const kv = new Map(), sets = new Map(), lists = new Map();
  const one = ([c, k, ...a]) => ({ SET: () => (kv.has(k) && a.includes("NX") ? null : (kv.set(k, a[0]), "OK")), GET: () => kv.get(k) ?? null, EXISTS: () => Number(kv.has(k)), EXPIRE: () => 1, SADD: () => { const s = sets.get(k) ?? new Set(); s.add(a[0]); sets.set(k, s); return 1; }, SMEMBERS: () => [...(sets.get(k) ?? [])], LRANGE: () => (lists.get(k) ?? []).slice(a[0], a[1] + 1), LLEN: () => (lists.get(k) ?? []).length, RPUSH: () => { const l = lists.get(k) ?? []; l.push(a[0]); lists.set(k, l); return l.length; }, DEL: () => Number(kv.delete(k) | sets.delete(k) | lists.delete(k)) })[c]();
  return redisMail("https://mail.test/", "none", async (_u, init) => new Response(JSON.stringify(JSON.parse(init.body).map((x) => ({ result: one(x) })))));
}
test("the mailbox, on this computer and on the web: private, limited, and empty when the desk is closed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mail-"));
  for (const mail of [fileMail(join(dir, "mail.json")), fakeRedis()]) {
    const box = mailbox(mail), desk = "one-long-random-desk-code-1", other = "one-long-random-desk-code-2";
    const [a] = await box.open(desk, [{ row: 4, round: 1, name: "Asha", text: "Which payment is yours?" }]); await box.open(other, [{ row: 4, round: 1, name: "Ravi", text: "And yours?" }]);
    assert.equal(await box.look("x".repeat(22)), null); assert.equal(await box.look("../../etc"), null); assert.equal(await box.answer("x".repeat(22), "hello"), false); assert.equal(await box.answer(a.token, "   "), false);
    assert.ok(await box.answer(a.token, "UTR 634512345678")); assert.ok(await box.answer(a.token, "y".repeat(900))); assert.ok(await box.answer(a.token, "three")); assert.equal(await box.answer(a.token, "four"), false);
    const got = await box.check(desk); assert.equal(got.length, 3); assert.equal(got[1].text.length, 500); assert.equal(got[0].row, 4); assert.deepEqual(await box.check(other), []);
    await box.open(desk, [{ row: 4, round: 1, name: "Asha", text: "Changed" }]); assert.equal((await box.look(a.token)).text, "Which payment is yours?"); assert.equal((await box.look(a.token)).replies.length, 3);
    await box.close(desk); assert.equal(await box.look(a.token), null); assert.deepEqual(await box.check(desk), []); await assert.rejects(box.check("short"));
  }
  rmSync(dir, { recursive: true });
});
