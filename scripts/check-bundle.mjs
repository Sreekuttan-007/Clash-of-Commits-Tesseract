// @ts-check
// First-load JavaScript budget for the web build. Reads web/dist/index.html, gzips the entry
// script and every chunk it preloads, and fails if the total passes the budget. Chunks loaded
// later (the 3D sign-in scene, wallet SDK extras, locale files) are listed but not counted.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// Measured 313 kB after splitting the workspace out of the sign-in page; the budget leaves ~5% room.
const BUDGET_KB = Number(process.env.FIRST_LOAD_BUDGET_KB ?? 330);
const dist = new URL("../web/dist/", import.meta.url);
const html = readFileSync(new URL("index.html", dist), "utf8");

const firstLoad = [
  ...html.matchAll(/<script[^>]+src="\/([^"]+\.js)"/g),
  ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+\.js)"/g),
].flatMap((m) => (m[1] ? [m[1]] : []));

/** Gzipped size of a built file, in kB. @param {string} file */
const kb = (file) => gzipSync(readFileSync(new URL(file, dist))).length / 1024;
const rows = [...new Set(firstLoad)].map((file) => ({ file, kb: kb(file) }));
const total = rows.reduce((sum, r) => sum + r.kb, 0);

const lazy = readdirSync(fileURLToPath(new URL("assets/", dist)))
  .filter((f) => f.endsWith(".js") && !firstLoad.includes(`assets/${f}`))
  .map((f) => ({ file: `assets/${f}`, kb: kb(`assets/${f}`) }))
  .sort((a, b) => b.kb - a.kb)
  .slice(0, 5);

console.log("First load (gzipped):");
for (const r of rows.sort((a, b) => b.kb - a.kb)) console.log(`  ${r.kb.toFixed(1).padStart(7)} kB  ${r.file}`);
console.log(`  ${total.toFixed(1).padStart(7)} kB  total, budget ${BUDGET_KB} kB`);
console.log("Largest lazy chunks (not counted):");
for (const r of lazy) console.log(`  ${r.kb.toFixed(1).padStart(7)} kB  ${r.file}`);

if (total > BUDGET_KB) {
  console.error(`First-load JavaScript is ${total.toFixed(1)} kB, over the ${BUDGET_KB} kB budget.`);
  process.exit(1);
}
