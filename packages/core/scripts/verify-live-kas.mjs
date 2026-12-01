/**
 * Phase 1 live integration check.
 *
 * Verifies every real KA fixture against the live DKGKnowledgeAssets contract
 * on Base Sepolia. Network-dependent; not part of CI.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verify } from "../dist/index.js";

const RPC = process.env.DKG_RPC_URL ?? "https://sepolia.base.org";
const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, "../test/fixtures/real");
const fixtures = readdirSync(fixtureDir)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(resolve(fixtureDir, name), "utf8")));

let passed = 0;
for (const fixture of fixtures) {
  const verdict = await verify({
    ual: fixture.ual,
    publicNq: fixture.nquads,
    rpcUrl: RPC,
  });

  const ok = verdict.status === "verified_on_chain"
    && verdict.computed_root === fixture.expected_root
    && verdict.computed_leaf_count === fixture.expected_leaf_count;

  console.log(`${ok ? "PASS" : "FAIL"}  ${fixture.ual}`);
  console.log(`      status=${verdict.status} leaves=${verdict.computed_leaf_count}/${fixture.expected_leaf_count} root=${verdict.computed_root}`);

  if (ok) passed += 1;
}

console.log(`\n${passed}/${fixtures.length} real KAs verified live via ${RPC}.`);
if (passed !== fixtures.length) {
  console.error("FAIL: not every fixture verified on-chain.");
  process.exit(1);
}
console.log("PASS: all real KAs verified live.");
