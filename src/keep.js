// Remembers one run in this browser, so a closed tab or a dead battery loses nothing. Known payers are kept apart from
// it, and the ones from the made up samples never mix with real ones.
const open = () => new Promise((ok, no) => { const r = indexedDB.open("paidproof", 1); r.onupgradeneeded = () => r.result.createObjectStore("run"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const act = async (mode, fn) => { try { const db = await open(); return await new Promise((ok, no) => { const t = db.transaction("run", mode), q = fn(t.objectStore("run")); t.oncomplete = () => { db.close(); ok(q?.result); }; t.onerror = () => no(t.error); }); } catch { return undefined; } };
export const keep = (run) => act("readwrite", (s) => s.put(run, "now"));
export const recall = () => act("readonly", (s) => s.get("now"));
export const forget = () => act("readwrite", (s) => s.delete("now"));
export const keepKnown = (kind, list) => act("readwrite", (s) => s.put(list, `known ${kind}`));
export const recallKnown = (kind) => act("readonly", (s) => s.get(`known ${kind}`));
