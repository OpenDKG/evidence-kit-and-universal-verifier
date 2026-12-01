import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackZip } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "..");
const fixturePath = resolve(packageRoot, "test/fixtures/real/labstrail-ka-58.json");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));

const outputDir = resolve(packageRoot, "../../apps/demo/public/fixtures");
mkdirSync(outputDir, { recursive: true });

const zip = createPackZip({
  manifest: {
    ual: fixture.ual,
    chain: fixture.chain,
    state_index: fixture.state_index,
    expected_root: fixture.expected_root,
    expected_leaf_count: fixture.expected_leaf_count,
    has_private: false,
    created_at: "2026-12-01T00:00:00Z",
    tool_version: "0.1.0",
  },
  publicNq: fixture.nquads,
  readme: [
    "Evidence Kit & Universal Verifier sample pack",
    "",
    "This pack is an offline consistency fixture for a real Base Sepolia",
    "Knowledge Asset published by LabsTrail.",
    "",
    "UAL: " + fixture.ual,
    "On-chain root: " + fixture.expected_root,
    "Leaf count: " + fixture.expected_leaf_count,
    "",
    "manifest.json is unsigned. Offline verification is an internal consistency",
    "check and is NOT proof of on-chain anchoring. Use --rpc or the web app's",
    "RPC field for a live on-chain check.",
    "",
    "Source page: " + fixture.source,
    "",
  ].join("\n"),
});

const outputPath = resolve(outputDir, "labstrail-ka-58.pack.zip");
writeFileSync(outputPath, zip);
console.log(`Wrote ${outputPath} (${zip.byteLength} bytes)`);
