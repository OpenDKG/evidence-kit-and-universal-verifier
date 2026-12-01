import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackZip } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "..");
const vectors = JSON.parse(
  readFileSync(resolve(packageRoot, "test/vectors/dkg-v10.json"), "utf8"),
);
const publicVector = vectors.roots.find((vector) => vector.name === "public-only");
const privateVector = vectors.roots.find((vector) => vector.name === "public-plus-private-disclosed");
if (!publicVector || !privateVector) throw new Error("vectors not found");

const zip = createPackZip({
  manifest: {
    ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
    chain: "base:84532",
    state_index: 0,
    expected_root: privateVector.expected.computedRoot,
    expected_leaf_count: privateVector.expected.leafCount,
    has_private: true,
    created_at: "2026-12-01T00:00:00Z",
    tool_version: "0.1.0",
  },
  publicNq: publicVector.nquads,
  privateRoots: privateVector.privateRoots,
  readme: [
    "Synthetic private-root fixture",
    "",
    "This pack is not a real on-chain Knowledge Asset. It exists to exercise",
    "the private_roots.json path and the offline consistency verdict.",
    "",
    "Offline verification with these private roots must return",
    "pack_consistent_offline and a warning that private content was not inspected.",
    "",
  ].join("\n"),
});

const outputDir = resolve(packageRoot, "../../apps/demo/public/fixtures");
mkdirSync(outputDir, { recursive: true });
const outputPath = resolve(outputDir, "synthetic-private.pack.zip");
writeFileSync(outputPath, zip);
console.log(`Wrote ${outputPath} (${zip.byteLength} bytes)`);
