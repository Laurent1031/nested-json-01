// Fastest Nested JSON Flattener: nested plain objects flatten to dotted
// column names, one CSV-like line per row, columns sorted by name.
//
// Column lookup uses a key-segment trie instead of building a dotted path
// string for every leaf and probing a Map with it. Each trie node caches
// the column index for the path ending at that node, so a leaf that has
// been seen before costs one Map lookup per key segment and no string
// concatenation at all. A node's full dotted path is assembled exactly
// once, when the node is first created.
//
// Dotted-key collisions: {"a.b": 1} and {a: {b: 2}} name the same column
// "a.b" but reach it through different trie nodes (one child of the root
// keyed "a.b", the other a child of node "a" keyed "b"). A separate
// nameIndex Map from full path to column index is consulted the first
// time a node turns out to be a leaf, so both nodes end up sharing one
// column index. After that first resolution the node caches the index
// and nameIndex is never touched for that path again.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const inputName = readdirSync(inputDir)[0];
const rows = JSON.parse(readFileSync(join(inputDir, inputName), "utf8"));

const NEEDS_QUOTE = /[",\n\r]/;
function quote(cell) {
  return NEEDS_QUOTE.test(cell)
    ? '"' + cell.replaceAll('"', '""') + '"'
    : cell;
}

const colNames = [];
const nameIndex = new Map();
const root = { children: new Map(), idx: -1, path: "" };

function walk(obj, node, flat) {
  for (const key in obj) {
    let child = node.children.get(key);
    if (child === undefined) {
      child = {
        children: new Map(),
        idx: -1,
        path: node.path === "" ? key : node.path + "." + key,
      };
      node.children.set(key, child);
    }
    const value = obj[key];
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      walk(value, child, flat);
    } else {
      if (child.idx < 0) {
        let idx = nameIndex.get(child.path);
        if (idx === undefined) {
          idx = colNames.length;
          nameIndex.set(child.path, idx);
          colNames.push(child.path);
        }
        child.idx = idx;
      }
      // Arrays are leaf cells holding their JSON text; null is an empty
      // cell; strings are quoted as needed; numbers and booleans stay
      // as-is and stringify during the final join/concatenation.
      flat.push(
        child.idx,
        value === null
          ? ""
          : Array.isArray(value)
            ? quote(JSON.stringify(value))
            : typeof value === "string"
              ? quote(value)
              : value,
      );
    }
  }
}

// Each row flattens to one interleaved [columnIndex, cell, ...] array.
const flatRows = new Array(rows.length);
for (let r = 0; r < rows.length; r++) {
  const flat = [];
  walk(rows[r], root, flat);
  flatRows[r] = flat;
}

const width = colNames.length;
const sorted = colNames.slice().sort();
const remap = new Int32Array(width);
for (let pos = 0; pos < width; pos++) {
  remap[nameIndex.get(sorted[pos])] = pos;
}

const parts = new Array(rows.length + 1);
parts[0] = sorted.map(quote).join(",");

const cells = new Array(width);
for (let r = 0; r < rows.length; r++) {
  const flat = flatRows[r];
  if (flat.length * 2 < width) {
    // Sparse row: sort the present cells by output position and stitch
    // the line together with runs of commas for the gaps, rather than
    // materialising a full-width array of empty strings.
    const pairs = [];
    for (let i = 0; i < flat.length; i += 2) {
      pairs.push([remap[flat[i]], flat[i + 1]]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    let line = "";
    let prev = -1;
    for (let i = 0; i < pairs.length; i++) {
      const pos = pairs[i][0];
      // Same column twice in one row (dotted-key collision): the last
      // occurrence wins, matching the dense scatter below.
      if (i + 1 < pairs.length && pairs[i + 1][0] === pos) continue;
      line += ",".repeat(prev < 0 ? pos : pos - prev) + pairs[i][1];
      prev = pos;
    }
    line += ",".repeat(prev < 0 ? width - 1 : width - 1 - prev);
    parts[r + 1] = line;
  } else {
    cells.fill("");
    for (let i = 0; i < flat.length; i += 2) {
      cells[remap[flat[i]]] = flat[i + 1];
    }
    parts[r + 1] = cells.join(",");
  }
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(
  join(outputDir, inputName.replace(/\.[^.]*$/, "") + ".out"),
  parts.join("\n") + "\n",
);
