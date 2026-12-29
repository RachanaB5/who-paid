// Sends one job to the server and reads the lines that come back. If the host cuts the line, it carries on from the last save.
export async function work(body, { signal, save, step }) {
  let saved = body.saved, size = -1;
  for (;;) {
    const res = await fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, saved: saved ?? undefined }), signal });
    if (!res.ok || !res.body) { const e = await res.json().catch(() => ({})); throw new Error(e.error ?? "The server did not answer. Try again in a minute."); }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let text = "", end = null;
    while (!end) {
      const { value, done } = await reader.read(); if (done) break;
      text += value; const parts = text.split("\n"); text = parts.pop();
      for (const p of parts) if (p) { const m = JSON.parse(p); if (m.type === "save") { saved = m.state; await save?.(saved); } else if (m.type === "step") step?.(m); else end = m; }
    }
    if (!end) throw new Error("The connection dropped. Your progress is saved, so you can carry on.");
    reader.cancel().catch(() => {});
    if (end.type === "error") throw new Error(end.error);
    if (end.type !== "more") return end;
    const now = JSON.stringify(saved ?? "").length;
    if (now === size) throw new Error("The AI model is very slow right now. Your progress is saved, so wait a few minutes and carry on.");
    size = now;
  }
}
export const sayError = (e) => (e.name === "AbortError" ? "" : e instanceof TypeError ? "The server could not be reached. Check your connection and carry on." : e.message);
export async function box(body) { const res = await fetch("/api/box", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const m = await res.json().catch(() => ({})); if (!res.ok) throw Object.assign(new Error(m.error ?? "The server did not answer. Try again in a minute."), { status: res.status }); return m; }
