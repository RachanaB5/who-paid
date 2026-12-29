// Writes the practice fests to disk:  npm run fests
// The answers go to data/answers/. Only the tests and the measuring script read them.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FESTS, makeFest } from "./fests.js";

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, "answers"), { recursive: true });
for (const name of Object.keys(FESTS)) {
  const { files, answers, fest } = makeFest(name);
  mkdirSync(join(here, name), { recursive: true });
  writeFileSync(join(here, name, "signups.csv"), files.signups);
  writeFileSync(join(here, name, "statement.csv"), files.statement);
  writeFileSync(join(here, "answers", `${name}.json`), JSON.stringify(answers, null, 1) + "\n");
  const incoming = fest.payments.filter((p) => p.credit);
  console.log(`${name}: ${answers.length} sign ups, ${incoming.length} payments in, Rs ${incoming.reduce((a, p) => a + p.amount, 0)}`);
}
