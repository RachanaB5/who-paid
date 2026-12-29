import { fillIcons } from "./icons.js";
import { startDesk } from "./desk.js";
import { tie } from "./threads.js";

fillIcons();
const desk = startDesk(document.getElementById("desk"));
for (const id of ["hero-start", "last-start"]) document.getElementById(id).addEventListener("click", () => desk.sample());
document.getElementById("hero-own").addEventListener("click", () => desk.own());

// Menu for small screens
const btn = document.getElementById("menu-btn"), menu = document.getElementById("menu");
const setMenu = (open) => { btn.setAttribute("aria-expanded", String(open)); btn.setAttribute("aria-label", open ? "Close the menu" : "Open the menu"); menu.hidden = !open; document.documentElement.classList.toggle("menu-open", open); };
btn.addEventListener("click", () => setMenu(btn.getAttribute("aria-expanded") !== "true"));
menu.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); btn.focus(); } });
matchMedia("(min-width: 768px)").addEventListener("change", () => setMenu(false));

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// The first screen: threads run from each sign up to its payment, and one of them waits for a real yes
const board = document.getElementById("board"), yes = document.getElementById("try-yes"), said = document.getElementById("try-text");
document.fonts.ready.then(() => new IntersectionObserver(([e], me) => { if (e.isIntersecting) { me.disconnect(); tie(board, { still: calm }); } }, { threshold: .1 }).observe(board));
yes.addEventListener("click", () => {
  const paid = yes.dataset.done !== "1"; yes.dataset.done = paid ? "1" : "";
  document.getElementById("try-slip").dataset.state = paid ? "matched" : "waiting";
  board.querySelectorAll('.thread[data-pays="88"]').forEach((t) => { t.dataset.state = paid ? "matched" : "waiting"; });
  said.textContent = paid ? "You said yes. Dhruv is marked as paid." : "Is this Dhruv’s payment?";
  yes.classList.toggle("btn--plain", paid); yes.querySelector("span").textContent = paid ? "Undo" : "Yes, match it";
  yes.querySelector(".ic").dataset.ic = paid ? "arrow-u-up-left" : "check-circle"; fillIcons(yes);
});

// The tagline fills in word by word as it crosses the screen
const tag = document.getElementById("tagline");
if (!calm && "IntersectionObserver" in window) {
  const words = []; let near = false, asked = false;
  for (const node of [...tag.childNodes]) if (node.nodeType === 3) node.replaceWith(...node.textContent.trim().split(/\s+/).flatMap((w) => { const s = document.createElement("span"); s.className = "word"; s.textContent = w; words.push(s); return [s, " "]; }));
  const fill = () => { asked = false; const r = tag.getBoundingClientRect(), way = (innerHeight * .85 - r.top) / (innerHeight * .35 + r.height); words.forEach((w, i) => { if (way * words.length > i) w.classList.add("on"); }); };
  new IntersectionObserver(([e]) => { near = e.isIntersecting; if (near) fill(); }).observe(tag);
  addEventListener("scroll", () => { if (near && !asked) { asked = true; requestAnimationFrame(fill); } }, { passive: true });
}
