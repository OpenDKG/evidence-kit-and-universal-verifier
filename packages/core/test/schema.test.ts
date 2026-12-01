import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { verify } from "../src/verify.js";
import { vectors } from "./helpers/vectors.js";

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(
  readFileSync(resolve(here, "../schema/dkg-verify-v1.json"), "utf8"),
) as object;
const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);

const publicVector = vectors.roots.find((vector) => vector.name === "public-only")!;

describe("dkg-verify/v1 JSON Schema", () => {
  it("accepts an offline verdict", async () => {
    const verdict = await verify({
      ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
      publicNq: publicVector.nquads,
      expectedRoot: publicVector.expected.computedRoot,
      expectedLeafCount: publicVector.expected.leafCount,
    });

    expect(validate(verdict), JSON.stringify(validate.errors, null, 2)).toBe(true);
  });

  it("rejects an unknown status", () => {
    const invalid = {
      schema: "dkg-verify/v1",
      status: "trust_me",
      verification_mode: "on_chain",
      ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
      chain: "base:84532",
      ka_id: null,
      ka_number: null,
      state_index: null,
      is_latest: null,
      expected_root: null,
      computed_root: null,
      expected_leaf_count: null,
      computed_leaf_count: null,
      leaf_count_comparable: false,
      publisher: null,
      author: null,
      author_attested: false,
      timestamp: null,
      contract_version: null,
      rpc_url: null,
      payload: { source: "file", path: "public.nq", triple_count: 0, blank_nodes_skolemized: 0 },
      checks: {
        ual_parse: { ok: null },
        contract_version: { ok: null },
        payload_hash: { ok: null },
        leaf_count: { ok: null },
        merkle_root: { ok: null },
        on_chain_root: { ok: null },
      },
      warnings: [],
    };

    expect(validate(invalid)).toBe(false);
  });
});
