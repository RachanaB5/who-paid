// The mailbox: what was asked, and what the student answered. A student opens it with a private link, and sees only
// their own question. Opening the same letter twice changes nothing, so a crash while sending never writes twice.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const KEEP = 14 * 24 * 3600, MOST = 3, LONG = 500;
const hash = (t, n) => createHash("sha256").update(t).digest("base64url").slice(0, n);
export const tokenFor = (desk, row, round) => hash(`${desk}:${row}:${round}`, 22);
const nameOf = (desk) => hash(`desk:${desk}`, 32);

// On this computer: one small file. Writing beside it and renaming keeps the last good copy.
export function fileMail(file) {
  const load = () => { try { return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { letters: {}, desks: {} }; } catch { return { letters: {}, desks: {} }; } };
  const change = (fn) => { const all = load(), old = Date.now() - KEEP * 1000; for (const [t, l] of Object.entries(all.letters)) if (l.at < old) delete all.letters[t]; const out = fn(all); mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.part`, JSON.stringify(all)); renameSync(`${file}.part`, file); return out; };
  return {
    async put(desk, list) { change((all) => { const mine = (all.desks[desk] ??= []); for (const { token, ...l } of list) { all.letters[token] ??= { ...l, at: Date.now(), replies: [] }; if (!mine.includes(token)) mine.push(token); } }); },
    async get(tokens) { const all = load(); return tokens.map((t) => all.letters[t] ?? null); },
    async add(token, reply) { return change((all) => { const l = all.letters[token]; if (!l || l.replies.length >= MOST) return false; l.replies.push(reply); return true; }); },
    async list(desk) { return load().desks[desk] ?? []; },
    async drop(desk) { change((all) => { for (const t of all.desks[desk] ?? []) delete all.letters[t]; delete all.desks[desk]; }); },
  };
}

// On the web: any Redis with a REST address, such as the free one a Vercel project can add.
export function redisMail(url, key, fetcher = fetch) {
  const run = async (commands) => { if (!commands.length) return []; const r = await fetcher(`${url.replace(/\/$/, "")}/pipeline`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(commands) }); if (!r.ok) throw new Error("The mailbox did not answer."); return (await r.json()).map((x) => { if (x.error) throw new Error("The mailbox did not answer."); return x.result; }); };
  return {
    async put(desk, list) { await run(list.flatMap(({ token, ...l }) => [["SET", `pp:l:${token}`, JSON.stringify({ ...l, at: Date.now() }), "NX", "EX", KEEP], ["SADD", `pp:d:${desk}`, token]]).concat([["EXPIRE", `pp:d:${desk}`, KEEP]])); },
    async get(tokens) { const out = await run(tokens.flatMap((t) => [["GET", `pp:l:${t}`], ["LRANGE", `pp:r:${t}`, 0, MOST - 1]])); return tokens.map((_, i) => (out[i * 2] ? { ...JSON.parse(out[i * 2]), replies: out[i * 2 + 1].map((x) => JSON.parse(x)) } : null)); },
    async add(token, reply) { const [there, n] = await run([["EXISTS", `pp:l:${token}`], ["LLEN", `pp:r:${token}`]]); if (!there || n >= MOST) return false; await run([["RPUSH", `pp:r:${token}`, JSON.stringify(reply)], ["EXPIRE", `pp:r:${token}`, KEEP]]); return true; },
    async list(desk) { return (await run([["SMEMBERS", `pp:d:${desk}`]]))[0] ?? []; },
    async drop(desk) { const all = await this.list(desk); await run([...all.flatMap((t) => [["DEL", `pp:l:${t}`], ["DEL", `pp:r:${t}`]]), ["DEL", `pp:d:${desk}`]]); },
  };
}

export function mailFrom(env = process.env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL, key = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  if (url && key) return redisMail(url, key);
  if (env.VERCEL) return null; // nothing lasts between two requests there without a store
  return fileMail(env.PAIDPROOF_MAIL ?? ".paidproof/mail.json");
}

// desk is a long random secret made in the organiser's browser. Only its hash is stored.
const good = (desk) => { if (!/^[\w-]{24,80}$/.test(String(desk ?? ""))) throw Object.assign(new Error("That desk code is not valid."), { status: 400 }); return nameOf(desk); };
export function mailbox(mail) {
  return {
    async open(desk, letters) { const list = letters.map((l) => ({ token: tokenFor(desk, l.row, l.round), row: l.row, round: l.round, name: String(l.name).slice(0, 60), text: String(l.text).slice(0, 600) })); await mail.put(good(desk), list); return list.map(({ token, row, round }) => ({ token, row, round })); },
    async look(token) { if (!/^[\w-]{22}$/.test(String(token ?? ""))) return null; const [l] = await mail.get([token]); return l && { name: l.name, text: l.text, replies: l.replies.map((r) => r.text), full: l.replies.length >= MOST }; },
    async answer(token, text) { const said = String(text ?? "").replace(/\p{Cc}+/gu, " ").trim().slice(0, LONG); if (!said || !(await this.look(token))) return false; return mail.add(token, { text: said, at: Date.now() }); },
    async check(desk) { const tokens = await mail.list(good(desk)), all = await mail.get(tokens); return all.flatMap((l, i) => (l ? l.replies.map((r, n) => ({ id: `${tokens[i]}.${n}`, row: l.row, text: r.text, at: r.at })) : [])).sort((a, b) => a.at - b.at); },
    async close(desk) { await mail.drop(good(desk)); },
  };
}
