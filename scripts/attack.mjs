// A lying agent suggests every open row, and every pair, against every free payment, on fests nobody has seen.
//   node scripts/attack.mjs [first seed] [seconds]
import { makeFest } from "../data/fests.js";
import { attack } from "../tests/helpers.mjs";
const first = Number(process.argv[2] ?? 1), seconds = Number(process.argv[3] ?? 30), started = Date.now();
let fests = 0, matched = 0, tried = 0, readings = 0; const wrong = [];
for (let i = 0; Date.now() - started < seconds * 1000; i++) for (const name of ["practice", "unseen"]) { const r = attack(makeFest(name, first + i * 17), first + i); fests++; matched += r.matched; tried += r.tried; readings += r.readings; wrong.push(...r.wrong.map((w) => `${name} ${first + i * 17}: ${w}`)); }
console.log(JSON.stringify({ fests, tried, matched, wrong: wrong.length, heldForAPerson: readings })); for (const w of wrong.slice(0, 5)) console.log("  " + w);
if (wrong.length) process.exitCode = 1;
