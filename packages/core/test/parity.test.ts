import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { describe, expect, it } from "vitest";
import { CHAINS } from "../src/chains.js";
import { RPC_SELECTORS } from "../src/rpc.js";

interface PinnedReference {
  source: string;
  tag: string;
  commit: string;
  contractVersion: string;
  contracts: Record<string, {
    evmChainId: number;
    dkgKnowledgeAssets: string;
    knowledgeAssetsLifecycle: string;
    legacyStorageAddresses: string[];
  }>;
  abiFunctions: string[];
}

const here = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(
  readFileSync(resolve(here, "fixtures/pinned/reference.json"), "utf8"),
) as PinnedReference;

describe("pinned upstream parity", () => {
  it("pins the expected upstream", () => {
    expect(reference.tag).toBe("v10.1.3");
    expect(reference.commit).toBe("4e3c028abd64dc752a7b2c5dc1d214481d8a375f");
  });

  for (const [chainId, expected] of Object.entries(reference.contracts)) {
    it(`${chainId} addresses match the pinned deployments`, () => {
      const actual = CHAINS[chainId];
      expect(actual).toBeDefined();
      expect(actual?.evmChainId).toBe(expected.evmChainId);
      expect(actual?.dkgKnowledgeAssets.toLowerCase()).toBe(expected.dkgKnowledgeAssets.toLowerCase());
      expect(actual?.knowledgeAssetsLifecycle.toLowerCase()).toBe(
        expected.knowledgeAssetsLifecycle.toLowerCase(),
      );
      expect([...(actual?.legacyStorageAddresses ?? [])].sort()).toEqual(
        [...expected.legacyStorageAddresses].map((value) => value.toLowerCase()).sort(),
      );
    });
  }

  it("uses selectors derived from the pinned ABI functions", () => {
    const selectors = new Set(Object.values(RPC_SELECTORS));
    for (const signature of reference.abiFunctions) {
      const selector = `0x${Array.from(keccak_256(new TextEncoder().encode(signature)))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 8)}`;
      expect(selectors.has(selector), `missing selector for ${signature}`).toBe(true);
    }
  });
});
