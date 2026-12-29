// Draws the thread from a sign up slip to the bank line that pays for it.
// A slip carries data-to="88", a payment carries data-line="88". Side by side they get a curve, stacked they get a short straight line.
const NS = "http://www.w3.org/2000/svg", END = 6;
const make = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
function draw(board, still = true) {
  board.querySelectorAll(":scope > .thread").forEach((t) => t.remove());
  const at = board.getBoundingClientRect(); if (!at.width) return;
  const place = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - at.left, r: r.right - at.left, t: r.top - at.top, b: r.bottom - at.top, y: r.top - at.top + r.height / 2 }; };
  let n = 0;
  for (const slip of board.querySelectorAll("[data-to]")) for (const line of slip.dataset.to.split(" ").filter(Boolean)) {
    const pay = board.querySelector(`[data-line="${line}"]`); if (!pay) continue;
    const a = place(slip), b = place(pay), beside = b.l > a.r;
    if (!beside && (b.t < a.b || b.t - a.b > 64)) continue;
    const x = beside ? a.r - END : a.l + 28 - END, y = beside ? Math.min(a.y, b.y) - END : a.b - END;
    const w = beside ? b.l - a.r + 2 * END : 2 * END, h = beside ? Math.abs(a.y - b.y) + 2 * END : b.t - a.b + 2 * END;
    const p = beside ? [END, a.y - y, w - END, b.y - y] : [END, END, END, h - END], mid = w / 2;
    const svg = make("svg", { class: "thread", width: w, height: h, viewBox: `0 0 ${w} ${h}`, "aria-hidden": "true" });
    svg.style.cssText = `left:${x}px;top:${y}px;--i:${n++}`; svg.dataset.pays = line; svg.dataset.state = slip.dataset.state ?? board.dataset.state ?? "matched"; svg.classList.toggle("still", still); svg.classList.toggle("down", !beside);
    svg.append(make("path", { d: beside ? `M${p[0]} ${p[1]}C${mid} ${p[1]} ${mid} ${p[3]} ${p[2]} ${p[3]}` : `M${p[0]} ${p[1]}V${p[3]}` }), make("circle", { cx: p[0], cy: p[1], r: 4 }), make("circle", { cx: p[2], cy: p[3], r: 4 }));
    board.append(svg);
  }
}

export function tie(board, { still = true } = {}) {
  draw(board, still);
  if (board.dataset.watched || !("ResizeObserver" in window)) return;
  board.dataset.watched = "1"; let first = true;
  const eye = new ResizeObserver(() => { if (first) first = false; else if (board.isConnected) draw(board); else eye.disconnect(); });
  eye.observe(board);
}
