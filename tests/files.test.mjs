import test from "node:test";
import assert from "node:assert/strict";
import { readTable, splitHeader } from "../lib/csv.js";
import { reportCsv } from "../lib/export.js";
import { amountOf, dateOf, editDistance, nameFits, references } from "../lib/text.js";

test("keeps true line numbers through quotes and line breaks", () => {
  const rows = readTable('A,B,C\n1,"two\nlines",3\n\n4,"say ""hi""",6\n');
  assert.deepEqual(rows.map((r) => r.line), [1, 2, 5]); assert.equal(rows[2].cells[1], 'say "hi"');
});
test("finds the header under a bank's cover lines", () => {
  const { header, headerLine } = splitHeader(readTable("Demo Bank\nPeriod,Dec\n\nDate,Details,Ref,In\n01/12/2026,UPI/X,1,20\n")); assert.equal(headerLine, 4); assert.equal(header[1], "Details");
});
test("reads references, amounts and dates the way people write them", () => {
  assert.deepEqual(references("UTR 6367 0267 7439"), ["636702677439"]); assert.deepEqual(references("0000635033081537"), ["635033081537"]); assert.deepEqual(references("T2691668544826782815"), []);
  assert.equal(amountOf("₹1,04,711.00"), 104711); assert.equal(amountOf("Day pass (Rs 299)"), 299); assert.equal(amountOf("150.00 Cr"), 150); assert.equal(amountOf("paid"), null);
  assert.equal(dateOf("01 Dec 2026"), dateOf("2026-12-01 09:00")); assert.equal(dateOf("20/11/26"), dateOf("20-Nov-2026"));
  assert.equal(editDistance("634502219300", "63450221930"), 1); assert.equal(editDistance("123456", "124356"), 1);
});
test("knows when a payer name fits a student", () => {
  assert.ok(nameFits("Rahul Kaushik", "RAHUL K")); assert.ok(!nameFits("Rahul Mehta", "RAHUL K")); assert.ok(!nameFits("Vikram Naidu", "VIKRAM SEN")); assert.ok(!nameFits("", "RAHUL K"));
});
test("a cell that looks like a formula cannot run in a spreadsheet", () => {
  const csv = reportCsv({ payments: [], signups: [{ row: 2, name: "=HYPERLINK(1)", due: 1, status: "person", lines: [], clues: [], reason: "+cmd" }] }); assert.ok(csv.includes("'=HYPERLINK")); assert.ok(csv.includes("'+cmd"));
});
