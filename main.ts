import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir)[0];
const rows = JSON.parse(readFileSync(join(inDir, name), "utf8"));

// Quote exactly when a field holds a comma, quote, LF or CR.
const NEEDS_QUOTE = /[",\n\r]/;
function quote(cell) {
  return NEEDS_QUOTE.test(cell)
    ? '"' + cell.replaceAll('"', '""') + '"'
    : cell;
}

// Column name -> discovery index; each row keeps interleaved
// [discoveryIndex, quotedCell, ...] so the final sorted order is
// applied through one remap table instead of re-walking the objects.
const colIndex = new Map();
const colNames = [];
const flatRows = new Array(rows.length);

function walk(obj, prefix, flat) {
  for (const key in obj) {
    const value = obj[key];
    const path = prefix === "" ? key : prefix + "." + key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      walk(value, path, flat);
    } else {
      let idx = colIndex.get(path);
      if (idx === undefined) {
        idx = colNames.length;
        colIndex.set(path, idx);
        colNames.push(path);
      }
      let cell;
      if (value === null) cell = "";
      else if (typeof value === "string") cell = quote(value);
      else if (Array.isArray(value)) cell = quote(JSON.stringify(value));
      // Numbers/booleans stay raw: the final join/concat stringifies
      // them exactly as JSON.stringify would (no comma/quote/LF/CR
      // can appear, so quoting is never needed), skipping an
      // explicit String() conversion per leaf.
      else cell = value;
      flat.push(idx, cell);
    }
  }
}

for (let i = 0; i < rows.length; i++) {
  const flat = [];
  walk(rows[i], "", flat);
  flatRows[i] = flat;
}

const sorted = colNames.slice().sort();
const remap = new Int32Array(colNames.length);
for (let pos = 0; pos < sorted.length; pos++) {
  remap[colIndex.get(sorted[pos])] = pos;
}

const parts = new Array(rows.length + 1);
parts[0] = sorted.map(quote).join(",");
const width = sorted.length;
const cells = new Array(width);
for (let i = 0; i < rows.length; i++) {
  const flat = flatRows[i];
  if (flat.length * 2 < width) {
    // Sparse row in a wide table: don't fill/join a width-long
    // array of mostly empty strings. Sort the present cells by
    // output position and emit comma runs for the gaps instead.
    const pairs = new Array(flat.length / 2);
    for (let j = 0, k = 0; j < flat.length; j += 2, k++) {
      pairs[k] = [remap[flat[j]], flat[j + 1]];
    }
    pairs.sort((a, b) => a[0] - b[0]);
    let line = "";
    let prev = -1;
    for (let k = 0; k < pairs.length; k++) {
      const pos = pairs[k][0];
      line += ",".repeat(pos - prev - 1) + (prev >= 0 ? "," : "") + pairs[k][1];
      prev = pos;
    }
    line += prev >= 0
      ? ",".repeat(width - 1 - prev)
      : ",".repeat(Math.max(0, width - 1));
    parts[i + 1] = line;
  } else {
    cells.fill("");
    for (let j = 0; j < flat.length; j += 2) {
      cells[remap[flat[j]]] = flat[j + 1];
    }
    parts[i + 1] = cells.join(",");
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, name.replace(/\.[^.]*$/, "") + ".out"),
  parts.join("\n") + "\n",
);
