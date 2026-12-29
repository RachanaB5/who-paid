// A free model key allows only a few calls a minute, and a few hundred a day. When the model says "wait 29 seconds",
// every call waits that long together, so a busy minute never ends a run.
import { createRetryingModelProvider, isTransientModelError, modelErrorHttpStatus } from "@future-agi/omega-core";

const LONGEST = 75_000;
const wordsOf = (e) => { const said = []; for (let x = e, i = 0; x && i < 8; x = x.cause, i++) said.push(String(x.message ?? x), typeof x.body === "string" ? x.body : ""); return said.join("\n"); };
export const waitAsked = (e) => { const m = /retry in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i.exec(wordsOf(e)); return m ? Math.ceil((Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + (m[4] === "ms" ? Number(m[3]) / 1000 : Number(m[3] ?? 0))) * 1000) : 0; };
// No calls left today. Waiting will not help, so the caller finishes with plain rules.
export const spentToday = (e) => { const said = wordsOf(e); return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(said) && (/PerDay|per day/i.test(said) || waitAsked(e) > LONGEST); };

// The answer stopped halfway, or the connection dropped. The model never said no.
const cutShort = (e) => modelErrorHttpStatus(e) === undefined && isTransientModelError(e);

const nap = (ms, signal) => new Promise((done, stop) => {
  if (signal?.aborted) return stop(signal.reason);
  const off = () => { clearTimeout(t); stop(signal.reason); }, t = setTimeout(() => { signal?.removeEventListener("abort", off); done(); }, ms);
  signal?.addEventListener("abort", off, { once: true });
});

// Hands an answer over only when all of it is here. One that stops halfway, or is lost on the way, is asked for again, and nothing is done twice.
function whole(provider, sleep, times = 5) {
  const again = async (work, signal) => { for (let n = 1; ; n++) try { return await work(); } catch (e) { if (n >= times || signal?.aborted || !cutShort(e)) throw e; await sleep(1000 * n, signal); } };
  return Object.create(provider, {
    generate: { enumerable: true, value: (request) => again(() => provider.generate(request), request.signal) },
    stream: { enumerable: true, value: async function* (request) { yield* await again(async () => { const all = []; for await (const event of provider.stream(request)) all.push(event); return all; }, request.signal); } },
  });
}

export function patient(provider, { tell = () => {}, now = Date.now, sleep = nap } = {}) {
  let until = 0;
  return whole(createRetryingModelProvider(provider, {
    maxRetries: 8, baseDelayMs: 2000, maxDelayMs: 20_000, maxRetryAfterMs: LONGEST,
    isTransient: (e) => !spentToday(e) && isTransientModelError(e),
    // Google says "you exceeded your current quota" for a busy minute too, so Omega takes it for an empty account and
    // gives up. A refusal that names a short wait did no work, so it is safe to send again. So is a call that met an
    // overloaded model: the model only suggests, and the checker decides, so asking twice changes nothing.
    isAdditionalReplaySafe: (e) => { const status = modelErrorHttpStatus(e); return status === 429 ? waitAsked(e) > 0 && !spentToday(e) : [500, 502, 503, 504, 529].includes(status); },
    onRetry: ({ error, attempt }) => {
      const asked = waitAsked(error); if (!asked) { if (attempt === 2) tell({ kind: "wait", rows: [], text: "The AI is slow to answer. Trying again by itself" }); return; }
      const next = now() + asked + 500; if (next <= until + 1000) return;
      until = next; tell({ kind: "wait", rows: [], text: `The AI is busy. Carrying on by itself in ${Math.ceil(asked / 1000)} seconds` });
    },
    sleep: (ms, signal) => sleep(Math.max(ms, until - now()), signal),
  }), sleep);
}

// Runs the agent. If the day's calls are used up, says so once and lets plain rules do what is left.
export async function orRules(work, rules, tell = () => {}) {
  try { return await work(); } catch (e) {
    if (!spentToday(e)) throw e;
    tell({ kind: "wait", rows: [], text: "The AI has no calls left today. Plain rules are doing the rest, so more is left for you" });
    return rules();
  }
}
