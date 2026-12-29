// The checker has to hold even when the model lies.
import test from "node:test";
import assert from "node:assert/strict";
import { makeFest } from "../data/fests.js";
import { attack } from "./helpers.mjs";
for (const name of ["practice", "unseen", "big"]) test(`${name}: an agent that suggests everything never gets a false match in`, () => {
  for (let i = 0; i < (name === "big" ? 1 : 5); i++) assert.deepEqual(attack(makeFest(name, 7000 + i * 13), i).wrong, []);
});

import { Book, readColumns } from "../lib/book.js";
import { Ledger } from "../lib/ledger.js";
const small = (signups, payments) => { const files = { signups: "Name,Phone,Amount,UPI reference,Note\n" + signups.join("\n"), statement: "Date,Description,Credit\n" + payments.join("\n") }; const book = new Book(files, { signups: { name: 0, phone: 1, amount: 2, reference: 3, note: 4 }, statement: { date: 0, details: 1, credit: 2 } }); return new Ledger(book); };
const PAY = ["01/12/2026,UPI/CR/634771243941/LAKSHMI K/DEMO/l@demo,549.00", "02/12/2026,UPI/CR/634771243942/ESHA SAXENA/DEMO/e@demo,300.00", "02/12/2026,UPI/CR/634771243943/ESHA SAXENA/DEMO/e@demo,249.00"];

test("a match that rests on a note waits for a person, with the student's own words", () => {
  const l = small(["Esha Saxena,5173901736,549,,मम्मी ने भेजा है लक्ष्मी नाम से"], PAY);
  const r = l.suggest({ rows: [2], lines: [2], quote: "लक्ष्मी नाम से", reason: "Lakshmi, their mother, paid." });
  assert.equal(r.accepted, true); assert.equal(r.decision.status, "person"); assert.equal(l.usedBy(2), undefined);
  l.choose({ rows: [2], lines: [2] }); assert.deepEqual(l.usedBy(2), [2]);
});
test("made up quotes, wrong sums and taken payments are refused", () => {
  const l = small(["Esha Saxena,5173901736,549,,mummy paid from Lakshmi account", "Karan Shetty,5126992652,549,,papa paid"], PAY);
  assert.match(l.suggest({ rows: [2], lines: [2], quote: "paid by Rekha" }).problem, /not in the note/);
  assert.match(l.suggest({ rows: [2], lines: [3], quote: "mummy paid" }).problem, /249 less/);
  assert.match(l.suggest({ rows: [3], lines: [2], quote: "" }).problem, /Nothing in the files/);
  assert.equal(l.suggest({ rows: [2], lines: [2], quote: "Lakshmi account" }).accepted, true);
  assert.match(l.suggest({ rows: [3], lines: [2], quote: "papa paid" }).problem, /already suggested for row 2/);
});
test("one student can pay in two parts", () => {
  const l = small(["Esha Saxena,5173901736,549,,sent 300 and then 249"], PAY);
  assert.equal(l.suggest({ rows: [2], lines: [3, 4], quote: "sent 300 and then 249", reason: "" }).accepted, true);
});
test("a person's no is kept, and their yes cannot use a payment twice", () => {
  const l = small(["Esha Saxena,5173901736,549,,mummy paid from Lakshmi account", "Karan Shetty,5126992652,549,,papa paid"], PAY);
  l.suggest({ rows: [2], lines: [2], quote: "Lakshmi account" }); l.choose({ rows: [2], no: true });
  assert.equal(l.rows.get(2).kind, "unclear"); l.ask({ rows: [3], lines: [2] }); l.choose({ rows: [3], lines: [2] });
  assert.equal(l.choose({ rows: [2], lines: [2] }).accepted, false);
});
