#!/usr/bin/env node
// Match two files from the terminal:  npm run match -- signups.csv statement.csv
// Stop it any time with Ctrl C. Run the same command again and it carries on.
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fingerprint, runMatch } from "./lib/run.js";
import { fileStore } from "./lib/store.js";
import { modelFrom } from "./lib/agent.js";
import { rupees } from "./lib/text.js";
import { reportCsv } from "./lib/export.js";

const [signupsFile, statementFile, outFile = "paidproof-report.csv"] = process.argv.slice(2);
if (!signupsFile || !statementFile) { console.log("Usage: npm run match -- signups.csv statement.csv [report.csv]"); process.exit(1); }
const files = { signups: readFileSync(signupsFile, "utf8"), statement: readFileSync(statementFile, "utf8") };
const store = fileStore(process.env.PAIDPROOF_DIR ?? ".paidproof", fingerprint(files));
const saved = store.read();
const provider = modelFrom();
const pause = Number(process.env.PAIDPROOF_SLOW_MS ?? 0);
console.log(saved ? "Found saved progress for these files. Carrying on from there." : `Reading ${basename(signupsFile)} and ${basename(statementFile)}.`);
if (!provider) console.log("No model key found, so plain rules do the work and more is left for you. See the readme.");
const report = await runMatch({
  files, saved, save: store.save, provider,
  beforeBatch: pause ? () => new Promise((r) => setTimeout(r, pause)) : undefined,
  tell: (e) => { if (e.kind === "exact") console.log(`${e.count} proven by the files alone. ${e.open} have notes to read, in ${e.batches} batches.`); else if (e.kind === "batch") console.log(`Batch ${e.batch + 1}: rows ${e.rows.join(", ")}`); else if (e.text) console.log(`  ${e.text}`); },
});
store.clear();
writeFileSync(outFile, reportCsv(report));
const { counts: c, totals: t } = report;
console.log(`\n${c.matched} of ${c.signups} sign ups matched, ${c.person} for you to check, ${c.notFound} with no payment found.`);
if (c.readings) console.log(`${c.readings} of the ones to check come with a suggestion from a note. They are in the report as "Not checked yet".`);
console.log(`${rupees(t.arrived)} arrived: ${rupees(t.matched)} matched, ${rupees(t.waiting)} waiting on you, ${rupees(t.extra)} with no sign up.`);
console.log(`Saved to ${outFile}`);
