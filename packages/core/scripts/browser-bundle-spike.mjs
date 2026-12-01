import { gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "..");
const outDir = resolve(packageRoot, "spikes/out");
const outfile = resolve(outDir, "bundle.js");
const metafilePath = resolve(outDir, "meta.json");

mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [resolve(packageRoot, "spikes/browser-entry.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  sourcemap: false,
  write: true,
  outfile,
  metafile: true,
  logLevel: "silent",
});

const bytes = readFileSync(outfile);
const gzipBytes = gzipSync(bytes);
const source = bytes.toString("utf8");

const forbidden = ["libp2p", "node:fs", "node:path", "node:crypto", "require(\"fs\")", "require(\"path\")"];
const found = forbidden.filter((needle) => source.includes(needle));
const nodeGlobals = ["process.", "Buffer", "__dirname"].filter((needle) => source.includes(needle));

writeFileSync(metafilePath, JSON.stringify(result.metafile, null, 2), "utf8");

const outputInfo = Object.values(result.metafile.outputs)[0];
const inputs = Object.entries(outputInfo?.inputs ?? {})
  .map(([path, info]) => ({ path, bytes: info.bytesInOutput }))
  .sort((a, b) => b.bytes - a.bytes)
  .slice(0, 15);

console.log("Phase 0 browser bundle spike");
console.log(`  raw:   ${(bytes.byteLength / 1024).toFixed(1)} KB`);
console.log(`  gzip:  ${(gzipBytes.byteLength / 1024).toFixed(1)} KB`);
console.log(`  target gzip: 200.0 KB`);
console.log("");
console.log("Largest inputs:");
for (const input of inputs) {
  console.log(`  ${(input.bytes / 1024).toFixed(1).padStart(7)} KB  ${input.path}`);
}
console.log("");
console.log(`Forbidden markers: ${found.length === 0 ? "none" : found.join(", ")}`);
console.log(`Node globals seen: ${nodeGlobals.length === 0 ? "none" : nodeGlobals.join(", ")}`);

if (found.length > 0) {
  console.error("FAIL: the browser bundle contains a forbidden marker.");
  process.exit(1);
}
if (gzipBytes.byteLength > 200 * 1024) {
  console.error("FAIL: the browser bundle exceeds the 200 KB gzip target.");
  process.exit(1);
}
console.log("PASS: no libp2p/Node builtins and within the 200 KB gzip target.");
