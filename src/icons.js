const files = import.meta.glob("./icons/*.svg", { eager: true, query: "?raw", import: "default" });
export const svg = (name) => (files[`./icons/${name}.svg`] ?? "").replace("<svg", '<svg aria-hidden="true"');
export const fillIcons = (root = document) => root.querySelectorAll(".ic[data-ic]").forEach((el) => { el.innerHTML = svg(el.dataset.ic); });
export function ic(name, cls = "") { const i = document.createElement("i"); i.className = `ic ${cls}`.trim(); i.dataset.ic = name; i.innerHTML = svg(name); return i; }
