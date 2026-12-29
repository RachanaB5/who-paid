// Reads any small spreadsheet export and keeps the real line number of every row, so a match can point at it.
export function readTable(text) {
  const src = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sep = pickSeparator(src);
  const rows = [];
  let cells = [], cell = "", quoted = false, line = 1, started = 1;
  const endCell = () => { cells.push(cell.trim()); cell = ""; };
  const endRow = () => { endCell(); if (cells.some(Boolean)) rows.push({ line: started, cells }); cells = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else { if (c === "\n") line++; cell += c; }
    } else if (c === '"' && cell.trim() === "") { cell = ""; quoted = true; }
    else if (c === sep) endCell();
    else if (c === "\n") { endRow(); line++; started = line; }
    else cell += c;
  }
  if (cell || cells.length) endRow();
  return rows;
}

export function pickSeparator(src) {
  const lines = src.split("\n").filter((l) => l.trim()).slice(0, 40);
  let best = ",", most = -1;
  for (const s of [",", ";", "\t", "|"]) {
    const counts = lines.map((l) => l.split(s).length - 1).filter((n) => n >= 2);
    if (!counts.length) continue;
    const common = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    const score = counts.length * 100 + common;
    if (score > most) { most = score; best = s; }
  }
  return best;
}

// The header is the first row that is as wide as the table itself and holds words, not numbers.
export function splitHeader(rows) {
  const width = Math.max(0, ...rows.map((r) => r.cells.length));
  const at = rows.findIndex((r) => r.cells.length >= width - 1 && r.cells.filter(Boolean).length >= Math.min(3, width) && r.cells.filter((c) => /^[\d.,\s/:-]+$/.test(c)).length <= 1);
  if (at < 0) return { header: [], body: rows };
  return { header: rows[at].cells, headerLine: rows[at].line, body: rows.slice(at + 1).filter((r) => r.cells.length >= width - 2) };
}
