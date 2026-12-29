// Small, exact helpers for names, references, amounts and dates.
export const digitsOf = (s) => String(s ?? "").replace(/\D/g, "");

// A UPI reference has 12 digits. Bank exports sometimes add zeros in front of it.
export function references(s) {
  const joined = String(s ?? "").replace(/(\d)[ -](?=\d)/g, "$1");
  return [...joined.matchAll(/\d{9,}/g)].map((m) => m[0]).map((d) => (d.length > 12 && /^0+/.test(d) ? d.replace(/^0+(?=\d{12}$)/, "") : d)).filter((d) => d.length >= 9 && d.length <= 13);
}

export function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

const FILLER = new Set("the and for from paid pay payment upi fest fee pass sent done with name account his her has have both friend father mother dad mom sir mam also are was this that people person parent student college".split(" "));
export const words = (s) => String(s ?? "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
export const nameWords = (s) => words(s).filter((w) => w.length >= 3 && !FILLER.has(w));

// Two spellings of one name part: equal, or one letter apart in a long word.
export const sameWord = (a, b) => a === b || (a.length >= 6 && b.length >= 6 && editDistance(a, b) <= 1);
export const sharedNameWords = (a, b) => nameWords(a).filter((w) => nameWords(b).some((v) => sameWord(w, v)));

// "Rahul Kaushik" fits "RAHUL K": every full word is shared and every initial fits.
export function nameFits(person, payer) {
  const a = words(person), b = words(payer);
  if (!a.length || !b.length) return false;
  const full = b.filter((w) => w.length >= 3);
  if (!full.length) return false;
  // Banks cut long names, so a last word may be only the start of the real one.
  const hit = (w) => a.some((v) => sameWord(w, v) || (w.length >= 4 && v.startsWith(w)));
  return full.every(hit) && b.filter((w) => w.length < 3).every((w) => a.some((v) => v.startsWith(w)));
}

export function amountOf(s) {
  const text = String(s ?? "");
  const m = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text) ?? /^\s*[-+]?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:cr|dr)?\.?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
// Day first, as Indian banks and forms write it, unless the year leads.
export function dateOf(s) {
  const text = String(s ?? "").trim();
  let y, m, d;
  let hit = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (hit) [, y, m, d] = hit.map(Number);
  else if ((hit = /(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/. ,]+(\d{2,4})/i.exec(text))) { d = Number(hit[1]); m = MONTHS.indexOf(hit[2].toLowerCase()) + 1; y = Number(hit[3]); }
  else if ((hit = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(text))) [, d, m, y] = hit.map(Number);
  else return null;
  if (y < 100) y += 2000;
  if (!m || m > 12 || !d || d > 31) return null;
  return Date.UTC(y, m - 1, d) / 86400000;
}
export const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
