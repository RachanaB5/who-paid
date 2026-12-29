import { fillIcons } from "./icons.js";
import { startDesk } from "./desk.js";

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

// The tagline fills in word by word as it is read
const tag = document.getElementById("tagline");
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window) {
  const words = [];
  for (const node of [...tag.childNodes]) if (node.nodeType === 3) node.replaceWith(...node.textContent.trim().split(/\s+/).flatMap((w) => { const s = document.createElement("span"); s.className = "word"; s.textContent = w; words.push(s); return [s, " "]; }));
  new IntersectionObserver(([e], me) => { if (e.isIntersecting) { me.disconnect(); words.forEach((w, i) => setTimeout(() => w.classList.add("on"), 90 * i)); } }, { rootMargin: "0px 0px -30% 0px" }).observe(tag);
}

// The link for the section on screen is marked in the menu
const links = [...document.querySelectorAll(".nav-links a")];
const spy = new IntersectionObserver((list) => { for (const e of list) { const a = links.find((l) => l.hash === `#${e.target.id}`); if (e.isIntersecting) a?.setAttribute("aria-current", "true"); else a?.removeAttribute("aria-current"); } }, { rootMargin: "-45% 0px -50% 0px" });
for (const id of ["match", "how", "questions"]) spy.observe(document.getElementById(id));
