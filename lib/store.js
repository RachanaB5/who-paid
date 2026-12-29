// Saves a run's progress to one small file. Writing beside it and renaming means a kill mid write keeps the last good copy.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function fileStore(dir, id) {
  const file = join(dir, `${id}.json`);
  return {
    file,
    read: () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined),
    save: (state) => { mkdirSync(dir, { recursive: true }); writeFileSync(`${file}.part`, JSON.stringify(state)); renameSync(`${file}.part`, file); },
    clear: () => rmSync(file, { force: true }),
  };
}
