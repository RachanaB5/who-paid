// What the first real run taught us: a free key allows 15 calls a minute, and the run used to end there.
import assert from "node:assert/strict";
import test from "node:test";
import { createProviderFromModel } from "@future-agi/omega-core";
import { patient, spentToday, waitAsked } from "../lib/patience.js";
import { runMatch } from "../lib/run.js";
import { fakeModel, filesOf } from "./helpers.mjs";

const files = filesOf("practice");
// The body Google really sends, with the wait made short.
const full = (wait, per = "Minute") => new Response(JSON.stringify([{ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: `You exceeded your current quota.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 15, model: gemini-3.5-flash-lite\nPlease retry in ${wait}.`, details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: `GenerateRequestsPer${per}PerProjectPerModel-FreeTier`, quotaValue: "15" }] }] } }]), { status: 429, headers: { "content-type": "application/json" } });
const model = (answer, clock) => { const good = fakeModel(({ rows, turn }) => (turn === 0 ? [["ask_person", { rows: rows.map((r) => r.row), lines: [], question: "Who paid?" }]] : null)); let calls = 0; const said = [], tell = (e) => said.push(e);
  return { said, tell, calls: () => calls, provider: patient(createProviderFromModel("google:stand-in", { apiKey: "none", fetch: (u, i) => answer(++calls, clock) ?? good.fetch(u, i) }), { tell, ...clock }) }; };
const clock = () => { let t = 0; const naps = []; return { naps, now: () => t, sleep: async (ms) => { naps.push(ms); t += ms; } }; };

test("reads how long the model asks us to wait", () => {
  assert.equal(waitAsked(new Error("Please retry in 28.865573063s.")), 28866); assert.equal(waitAsked(new Error("Please retry in 500ms.")), 500);
  assert.equal(waitAsked(new Error("Please retry in 13h2m5s.")), 46925000); assert.equal(waitAsked(new Error("socket closed")), 0);
  assert.equal(spentToday(new Error("429 Please retry in 28.8s. PerMinute")), false); assert.equal(spentToday(new Error("429 PerDay")), true); assert.equal(spentToday(new Error("429 Please retry in 13h2m5s.")), true);
});

test("a full minute is waited out, once for everyone, and the run finishes", async () => {
  const c = clock(), m = model((n, k) => (n > 3 && k.now() < 29000 ? full("28.8s") : null), c);
  const r = await runMatch({ files, provider: m.provider, tell: m.tell });
  assert.equal(r.counts.signups, 123); assert.ok(c.naps.some((ms) => ms >= 28800), `waited ${c.naps}`);
  const waits = m.said.filter((e) => e.kind === "wait"); assert.equal(waits.length, 1); assert.match(waits[0].text, /in 29 seconds/);
});

test("a model that is overloaded for a while is asked again", async () => {
  const c = clock(), m = model((n) => (n > 3 && n < 9 ? new Response(JSON.stringify([{ error: { code: 503, status: "UNAVAILABLE", message: "This model is currently experiencing high demand." } }]), { status: 503, headers: { "content-type": "application/json" } }) : null), c);
  const r = await runMatch({ files, provider: m.provider, tell: m.tell }); assert.equal(r.counts.signups, 123); assert.ok(c.naps.length >= 5);
});

test("an answer that is cut off halfway is asked for again", async () => {
  const half = 'data: {"id":"x","object":"chat.completion.chunk","model":"stand-in","choices":[{"index":0,"delta":{"role":"assistant","content":"Let me l"},"finish_reason":null}]}\n\n', c = clock(), stream = (text) => new Response(text, { headers: { "content-type": "text/event-stream" } });
  const m = model((n) => (n % 3 === 0 ? stream(half) : n === 4 ? stream("") : null), c), clean = model(() => null, clock());
  const r = await runMatch({ files, provider: m.provider, tell: m.tell }), good = await runMatch({ files, provider: clean.provider });
  assert.deepEqual({ ...r.counts }, { ...good.counts }); assert.ok(m.calls() > clean.calls());
});

test("a dropped connection does not end the run, and a long one says so in the end", async () => {
  const drop = () => { throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("timed out"), { code: "UND_ERR_CONNECT_TIMEOUT" }) }); }, c = clock();
  const m = model((n) => (n > 3 && n < 7 ? drop() : null), c); assert.equal((await runMatch({ files, provider: m.provider, tell: m.tell })).counts.signups, 123);
  await assert.rejects(runMatch({ files, provider: model(drop, clock()).provider }), /fetch failed/);
});

test("with no calls left today, plain rules finish the job and nothing extra is marked as paid", async () => {
  const c = clock(), m = model(() => full("9h12m4s", "Day"), c);
  const r = await runMatch({ files, provider: m.provider, tell: m.tell }), plain = await runMatch({ files, provider: null });
  assert.equal(c.naps.length, 0); assert.deepEqual({ ...r.counts }, { ...plain.counts }); assert.ok(m.said.some((e) => /no calls left today/.test(e.text)));
});

test("stop ends the wait, and the model is not called again", async () => {
  const stop = new AbortController(), m = model(() => full("1s"), {});
  setTimeout(() => stop.abort(new Error("stopped")), 300); const t = Date.now();
  await assert.rejects(runMatch({ files, provider: m.provider, tell: m.tell, signal: stop.signal })); assert.ok(Date.now() - t < 1200);
  const before = m.calls(); await new Promise((r) => setTimeout(r, 2500)); assert.equal(m.calls(), before);
});
