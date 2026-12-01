import { describe, expect, it } from "vitest";
import { ConflictingStateIndexError, verify } from "../src/verify.js";
import type { PackManifest } from "../src/types.js";
import { mockFetch, type MockRpcOptions } from "./helpers/abi.js";
import { vectors } from "./helpers/vectors.js";

const AUTHOR = "0x1111111111111111111111111111111111111111";
const STORAGE = "0x2b2e1bcb7c52a1587264e01f6b53782d791e6fa0";
const PUBLISHER = "0x2222222222222222222222222222222222222222";
const ATTESTED_AUTHOR = "0x3333333333333333333333333333333333333333";
const UAL = `did:dkg:base:84532/${AUTHOR}/7`;
const KA_ID = ((BigInt(AUTHOR) << 96n) | 7n).toString();

const publicVector = vectors.roots.find((vector) => vector.name === "public-only")!;
const singleVector = vectors.roots.find((vector) => vector.name === "single-triple")!;
const privateVector = vectors.roots.find((vector) => vector.name === "public-plus-private-disclosed")!;
const privateRoot = privateVector.privateRoots[0]!;

function manifest(overrides: Partial<PackManifest> = {}): PackManifest {
  return {
    schema: "dkg-verify-pack/v1",
    ual: UAL,
    chain: "base:84532",
    state_index: 0,
    expected_root: publicVector.expected.computedRoot,
    expected_leaf_count: publicVector.expected.leafCount,
    has_private: false,
    payload_sha256: `0x${"ab".repeat(32)}`,
    created_at: "2026-12-01T00:00:00Z",
    tool_version: "0.1.0",
    ...overrides,
  };
}

function rpcOptions(overrides: Partial<MockRpcOptions> = {}): MockRpcOptions {
  return {
    chainId: 84532,
    version: "10.1.0",
    roots: [{
      root: publicVector.expected.computedRoot,
      publisher: PUBLISHER,
      timestamp: 1_764_547_200,
      author: ATTESTED_AUTHOR,
    }],
    leafCount: publicVector.expected.leafCount,
    authors: { [`${KA_ID}:0`]: ATTESTED_AUTHOR },
    ...overrides,
  };
}

describe("verify on-chain", () => {
  it("returns verified_on_chain for a matching payload", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions()),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.verification_mode).toBe("on_chain");
    expect(verdict.chain).toBe("base:84532");
    expect(verdict.ka_id).toBe(KA_ID);
    expect(verdict.expected_root).toBe(publicVector.expected.computedRoot);
    expect(verdict.computed_root).toBe(publicVector.expected.computedRoot);
    expect(verdict.expected_leaf_count).toBe(3);
    expect(verdict.computed_leaf_count).toBe(3);
    expect(verdict.leaf_count_comparable).toBe(true);
    expect(verdict.checks.leaf_count.ok).toBe(true);
    expect(verdict.checks.merkle_root.ok).toBe(true);
    expect(verdict.checks.on_chain_root.ok).toBe(true);
    expect(verdict.publisher).toBe(PUBLISHER);
    expect(verdict.author).toBe(ATTESTED_AUTHOR);
    expect(verdict.author_attested).toBe(true);
    expect(verdict.contract_version).toBe("10.1.0");
    expect(verdict.payload.triple_count).toBe(3);
  });

  it("returns content_mismatch for a tampered payload", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: singleVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions()),
    });

    expect(verdict.status).toBe("content_mismatch");
    expect(verdict.checks.merkle_root.ok).toBe(false);
    expect(verdict.checks.leaf_count.ok).toBe(false);
  });

  it("does not compare leaf count for a historical state", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: singleVector.nquads,
      stateIndex: 0,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({
        roots: [
          { root: singleVector.expected.computedRoot, publisher: PUBLISHER, timestamp: 1_700_000_000, author: ATTESTED_AUTHOR },
          { root: publicVector.expected.computedRoot, publisher: PUBLISHER, timestamp: 1_764_547_200, author: ATTESTED_AUTHOR },
        ],
        leafCount: 3,
      })),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.state_index).toBe(0);
    expect(verdict.is_latest).toBe(false);
    expect(verdict.leaf_count_comparable).toBe(false);
    expect(verdict.expected_leaf_count).toBeNull();
    expect(verdict.checks.leaf_count.ok).toBeNull();
    expect(verdict.checks.leaf_count.detail).toBe("not_stored_on_chain_for_historical_state");
  });

  it("returns private_content_unavailable without private roots", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      hasPrivate: true,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({
        roots: [{
          root: privateVector.expected.computedRoot,
          publisher: PUBLISHER,
          timestamp: 1_764_547_200,
          author: ATTESTED_AUTHOR,
        }],
      })),
    });

    expect(verdict.status).toBe("private_content_unavailable");
    expect(verdict.checks.merkle_root.ok).toBe(false);
  });

  it("verifies when private roots are supplied", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      privateRoots: [privateRoot],
      hasPrivate: true,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({
        roots: [{
          root: privateVector.expected.computedRoot,
          publisher: PUBLISHER,
          timestamp: 1_764_547_200,
          author: ATTESTED_AUTHOR,
        }],
      })),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.warnings).toContain(
      "Private roots match the commitment; private content was not inspected.",
    );
  });

  it("flags has_private true on a public-only root but still verifies", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      hasPrivate: true,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions()),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.warnings.some((warning) => warning.includes("public-only sentinel root"))).toBe(true);
  });

  it("returns not_found_on_chain for an empty root history", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({ roots: [] })),
    });

    expect(verdict.status).toBe("not_found_on_chain");
    expect(verdict.checks.on_chain_root.ok).toBe(false);
  });

  it("returns unsupported_version for a non-10.1 contract", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({ version: "10.0.9" })),
    });

    expect(verdict.status).toBe("unsupported_version");
    expect(verdict.checks.contract_version.ok).toBe(false);
  });

  it("returns data_unavailable on a chain id mismatch", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({ chainId: 1 })),
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("chain id 1"))).toBe(true);
  });

  it("emits null author and author_attested false for a zero author", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({ authors: {} })),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.author).toBeNull();
    expect(verdict.author_attested).toBe(false);
  });

  it("fails closed on an RPC HTTP error", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: (async () => new Response("boom", { status: 500 })) as typeof fetch,
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("HTTP 500"))).toBe(true);
  });

  it("fails closed on a network error", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: (async () => {
        throw new Error("network down");
      }) as typeof fetch,
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("network down"))).toBe(true);
  });

  it("fails closed on invalid JSON", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: (async () => new Response("not json", { status: 200 })) as typeof fetch,
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("invalid JSON"))).toBe(true);
  });

  it("fails closed on a JSON-RPC error", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: (async () => new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32000, message: "execution reverted" },
      }), { status: 200 })) as typeof fetch,
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("execution reverted"))).toBe(true);
  });

  it("resolves an ambiguous legacy-storage UAL to the rootless candidate when only it exists", async () => {
    const legacyKaId = "7";
    const packedKaId = ((BigInt(STORAGE) << 96n) | 7n).toString();
    const verdict = await verify({
      ual: `did:dkg:base:84532/${STORAGE}/7`,
      publicNq: publicVector.nquads,
      rpcUrl: "https://mock.invalid",
      fetch: mockFetch(rpcOptions({
        rootsByKaId: {
          [legacyKaId]: [],
          [packedKaId]: [{
            root: publicVector.expected.computedRoot,
            publisher: PUBLISHER,
            timestamp: 1_764_547_200,
            author: ATTESTED_AUTHOR,
          }],
        },
        authors: { [`${packedKaId}:0`]: ATTESTED_AUTHOR },
      })),
    });

    expect(verdict.status).toBe("verified_on_chain");
    expect(verdict.ka_id).toBe(packedKaId);
  });
});

describe("verify offline", () => {
  it("returns local_root_match_offline against an expected root", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      expectedRoot: publicVector.expected.computedRoot,
      expectedLeafCount: publicVector.expected.leafCount,
    });

    expect(verdict.status).toBe("local_root_match_offline");
    expect(verdict.verification_mode).toBe("offline_expected_root");
    expect(verdict.checks.on_chain_root.ok).toBeNull();
    expect(verdict.checks.contract_version.ok).toBeNull();
    expect(verdict.checks.merkle_root.ok).toBe(true);
  });

  it("returns pack_consistent_offline against a manifest", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      manifest: manifest(),
      payloadHashOk: true,
    });

    expect(verdict.status).toBe("pack_consistent_offline");
    expect(verdict.verification_mode).toBe("offline_pack");
    expect(verdict.checks.payload_hash.ok).toBe(true);
    expect(verdict.checks.on_chain_root.ok).toBeNull();
  });

  it("fails closed when the pack payload hash does not match", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      manifest: manifest(),
      payloadHashOk: false,
    });

    expect(verdict.status).toBe("content_mismatch");
    expect(verdict.checks.payload_hash.ok).toBe(false);
    expect(verdict.warnings.some((warning) => warning.includes("payload_sha256"))).toBe(true);
  });

  it("returns content_mismatch for a wrong expected root", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      expectedRoot: `0x${"00".repeat(32)}`,
    });

    expect(verdict.status).toBe("content_mismatch");
  });

  it("returns data_unavailable without a verification source", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: publicVector.nquads,
    });

    expect(verdict.status).toBe("data_unavailable");
  });

  it("rejects conflicting state_index values", async () => {
    await expect(verify({
      ual: UAL,
      publicNq: publicVector.nquads,
      manifest: manifest(),
      stateIndex: 1,
    })).rejects.toBeInstanceOf(ConflictingStateIndexError);
  });

  it("returns invalid_ual for a malformed UAL", async () => {
    const verdict = await verify({
      ual: "not-a-ual",
      publicNq: publicVector.nquads,
      expectedRoot: publicVector.expected.computedRoot,
    });

    expect(verdict.status).toBe("invalid_ual");
    expect(verdict.checks.ual_parse.ok).toBe(false);
  });

  it("returns data_unavailable for malformed N-Quads", async () => {
    const verdict = await verify({
      ual: UAL,
      publicNq: "not n-quads",
      expectedRoot: publicVector.expected.computedRoot,
    });

    expect(verdict.status).toBe("data_unavailable");
    expect(verdict.warnings.some((warning) => warning.includes("could not be parsed"))).toBe(true);
  });
});
