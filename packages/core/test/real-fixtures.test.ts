import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeRoots } from "../src/dkg/hash.js";
import { parseNQuads } from "../src/parse.js";
import { verify } from "../src/verify.js";

interface RealFixture {
  name: string;
  source: string;
  ual: string;
  chain: string;
  ka_id: string;
  state_index: number;
  contract_version: string;
  expected_root: string;
  expected_leaf_count: number;
  publisher: string;
  author: string | null;
  timestamp: string | null;
  nquads: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, "fixtures/real");
const fixtures = readdirSync(fixtureDir)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(resolve(fixtureDir, name), "utf8")) as RealFixture);

describe("real DKG V10 Knowledge Assets", () => {
  it("contains at least three independently reproduced fixtures", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(3);
  });

  for (const fixture of fixtures) {
    it(`${fixture.ual} reproduces its on-chain root`, async () => {
      const parsed = parseNQuads(fixture.nquads);
      const computed = computeRoots(parsed);
      expect(computed.computedRoot).toBe(fixture.expected_root);
      expect(computed.leafCount).toBe(fixture.expected_leaf_count);

      const verdict = await verify({
        ual: fixture.ual,
        publicNq: fixture.nquads,
        expectedRoot: fixture.expected_root,
        expectedLeafCount: fixture.expected_leaf_count,
      });

      expect(verdict.status).toBe("local_root_match_offline");
      expect(verdict.computed_root).toBe(fixture.expected_root);
      expect(verdict.computed_leaf_count).toBe(fixture.expected_leaf_count);
      expect(verdict.payload.triple_count).toBe(fixture.expected_leaf_count);
      expect(verdict.payload.blank_nodes_skolemized).toBe(0);
    });
  }
});
