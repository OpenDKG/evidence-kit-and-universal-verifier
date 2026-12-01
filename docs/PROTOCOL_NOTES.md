# DKG V10 protocol notes

**Audit date:** 2026-12-01
**Pinned upstream:** `OriginTrail/dkg` tag `v10.1.3`
**Resolved commit:** `4e3c028abd64dc752a7b2c5dc1d214481d8a375f`
**Resolved tag object:** `45fee9242e3c38e333852b34daa8e14e3d63d2cc`
**Reference package:** `@origintrail-official/dkg-core@10.1.3`

All line references below are against the pinned commit. Code wins over comments
and over the handoff document. Where the handoff and the code disagree, the
disagreement is recorded in [Discrepancies](#discrepancies-found-during-phase-0).

---

## 1. Hash and Merkle primitives

### 1.1 Canonical triple content

`packages/core/src/crypto/canonicalize.ts:80-104`

```text
content = `${s} ${p} ${o} .`
leaf    = keccak256(UTF-8(content))
```

- `s`, `p`, `o` are formatted by `formatTerm` (`canonicalize.ts:106-111`):
  - strings starting with `"` are literals and are passed through unchanged;
  - strings starting with `_:` are blank nodes and are passed through unchanged;
  - strings starting with `<` are already wrapped;
  - everything else is treated as a bare IRI and wrapped in `<...>`.
- The graph term is not part of the leaf.
- There is no trailing newline.
- The object is normalized by `canonicalizeObjectTermForHash` **before**
  serialization (`canonicalize.ts:85-91`). This is the consensus boundary in
  `term-canon.ts`; this project imports it from the pinned package and never
  reimplements it.
- `hashTriple` (SHA-256) also exists in the upstream file but is **not** used
  for V10 Merkle roots.

### 1.2 V10 Merkle tree

`packages/core/src/crypto/v10-merkle.ts:29-68`

1. Sort leaves by unsigned byte order (`compareBytes`, `v10-merkle.ts:4-10`).
2. Deduplicate exact 32-byte matches.
3. If the count is odd, duplicate the last leaf.
4. Pair-hash `keccak256(left || right)` with no domain-separation prefixes.
5. Repeat until one root remains.

The tree's `leafCount` is the post-sort, post-dedupe count
(`v10-merkle.ts:49`, `75-77`).

### 1.3 Structured KA root

`packages/core/src/crypto/v10-merkle.ts:218-258`

```text
SENTINEL_NO_PRIVATE_V10 = keccak256("DKG_NO_PRIVATE_DATA_V10")
SENTINEL_NO_PUBLIC_V10  = keccak256("DKG_NO_PUBLIC_DATA_V10")

publicRoot      = publicLeaves.length > 0
                    ? V10MerkleTree(publicLeaves).root
                    : SENTINEL_NO_PUBLIC_V10
privateDataHash = privateRoots.length > 0
                    ? V10MerkleTree(privateRoots).root
                    : SENTINEL_NO_PRIVATE_V10
kaRoot          = keccak256(publicRoot || privateDataHash)   // public LEFT, private RIGHT
leafCount       = publicTree.leafCount                       // public-only
```

`structuredKARootV10` always returns a `privateDataHash`, using the private
sentinel when no private roots are supplied. `V10MerkleTree.computeKARoot`
therefore always takes the `hashPair(publicRoot, privateDataHash)` branch for a
structured KA (`v10-merkle.ts:141-149`, `250-258`).

The publisher wrapper is `computeStructuredKCRootV10`
(`packages/publisher/src/merkle.ts:86-92`). The deprecated
`computeFlatKCRootV10` name now returns this structured root
(`merkle.ts:99-104`).

### 1.4 What is not used

- No RFC 6962 leaf/node prefixes.
- No SHA-256 for DKG Merkle roots.
- No Rust `rdf-canon` output.
- No flat mixing of public leaves and private roots. The structured root is the
  only current commitment shape.

---

## 2. Blank nodes and skolemization

`packages/publisher/src/ka-skolemization.ts`

- The public and private partitions are canonicalized **separately**.
- Public blank nodes become `urn:dkg:ka-skolem:c14nN`.
- Private-only blank nodes become `urn:dkg:ka-skolem:private:c14nN`.
- Blank nodes shared across the boundary are grounded by their public label
  before the private-only pass (`ka-skolemization.ts:105-126`).
- RDFC-1.0 is invoked only when blank nodes exist
  (`ka-skolemization.ts:189-207`).
- RDFC-1.0 runs over the **complete partition**, not triple-by-triple
  (`ka-skolemization.ts:196-199`).
- A payload that mixes canonical `urn:dkg:ka-skolem:` IRIs with raw `_:bN`
  blank nodes fails closed (`ka-skolemization.ts:89-103`).
- User-authored terms in the reserved namespace are rejected; only canonical
  `urn:dkg:ka-skolem:[private:]c14nN` terms are allowed when
  `allowCanonicalSkolemTerms` is enabled (`ka-skolemization.ts:219-235`).
- `allowCanonicalSkolemTerms: true` is the verifier path: exports from DKG nodes
  typically contain canonical skolem IRIs and zero blank nodes. That path
  normalizes the partition without invoking RDFC-1.0.

The verifier port is `packages/core/src/dkg/skolemize.ts`. It is a line-for-line
behavioral port with attribution, not a new canonicalization algorithm.

---

## 3. UAL identity

### 3.1 Canonical builder

`packages/core/src/ka-ual-identity.ts:94-113`

```text
did:dkg:<chainId>/<legacyStorageAddress>/<kaId>       when kaId >> 96 == 0
did:dkg:<chainId>/<authorAddress>/<kaNumber>          otherwise
```

- The rootless KA id is `(uint160(author) << 96) | uint96(number)`.
- The canonical builder lowercases the address.
- `MAX_ROOTLESS_KA_NUMBER_V1 = (1n << 96n) - 1n`
  (`ka-ual-identity.ts:18-21`).

### 3.2 Deterministic parser

`packages/core/src/ka-content-scope.ts:108-179`

```text
did:dkg:<chain>/<0x-author>/<number>
```

- The number must round-trip through the packed uint96 field
  (`ka-content-scope.ts:159-171`).
- The address is canonicalized to lowercase for graph identity, but strict wire
  parsers can require the exact canonical spelling.

### 3.3 Ambiguity on the legacy storage address

`packages/core/src/vm-update-convergence.ts:856-941` is explicit: a UAL whose
locator is the KA storage contract can denote **two** candidates:

1. `legacy-sequential` with `kaId = number`; and
2. `rootless-packed` with `kaId = (locator << 96) | number`.

The upstream resolution refuses to guess. Our verifier does the same:

- on-chain: probe both candidates when the locator is a pinned legacy storage
  address and the number is nonzero; if exactly one has roots, use it; if both
  have roots, fail closed as ambiguous;
- offline: default to the legacy candidate for a pinned legacy storage address,
  emit a warning that the UAL is ambiguous, and allow an explicit `ka_id` in the
  pack manifest to disambiguate.

This is stricter than the handoff's `legacyStorageAddresses.has(locator)` rule.

### 3.4 Zero author

`DKGKnowledgeAssets` stores a parallel `merkleRootAuthors` mapping. The latest
author getter returns `address(0)` when the latest state change carried no
author attestation (`DKGKnowledgeAssets.sol:626-637`). The verifier emits
`author: null` and `author_attested: false` for that case, never a formatted
zero address.

---

## 4. On-chain storage

### 4.1 Contract version

`packages/evm-module/contracts/storage/DKGKnowledgeAssets.sol:85-86`

```solidity
string private constant _NAME = "DKGKnowledgeAssets";
string private constant _VERSION = "10.1.0";
```

`version()` is `external pure` (`DKGKnowledgeAssets.sol:208-210`). The verifier
requires `10.1.x` and records the exact string.

Do not confuse these version strings:

| Contract | Version at the pinned commit |
| :--- | :--- |
| `DKGKnowledgeAssets` | `10.1.0` |
| `KnowledgeAssetsLifecycle` | `10.1.6` |
| `RandomSampling` | `10.6.0` (not a KA storage contract) |
| Monorepo tag | `v10.1.3` |

### 4.2 One KA per token

`DKGKnowledgeAssets.sol:216-231` rejects `knowledgeAssetsAmount != 1`. One
ERC-721 token is one KA, with a per-KA root history.

### 4.3 Root history

`DKGKnowledgeAssets.sol:273-287` pushes the first `MerkleRoot` and sets
`merkleLeafCount`. Updates push another root (`DKGKnowledgeAssets.sol:374-395`).

Relevant getters:

| Getter | Location | Notes |
| :--- | :--- | :--- |
| `version()` | `DKGKnowledgeAssets.sol:208-210` | `pure`, returns `10.1.0` |
| `getLatestMerkleRoot(uint256)` | `DKGKnowledgeAssets.sol:605-607` | latest only |
| `getLatestMerkleRootTimestamp(uint256)` | `DKGKnowledgeAssets.sol:613-615` | latest only |
| `getLatestMerkleRootPublisher(uint256)` | `DKGKnowledgeAssets.sol:609-611` | latest only |
| `getLatestMerkleRootAuthor(uint256)` | `DKGKnowledgeAssets.sol:633-637` | `address(0)` means not attested |
| `getMerkleLeafCount(uint256)` | `DKGKnowledgeAssets.sol:463-467` | **latest only** |
| `getMerkleRoots(uint256)` | `DKGKnowledgeAssets.sol:555-557` | full history |
| `getMerkleRootByIndex(uint256,uint256)` | `DKGKnowledgeAssets.sol:589-591` | historical |
| `getMerkleRootTimestampByIndex(uint256,uint256)` | `DKGKnowledgeAssets.sol:597-599` | historical |
| `getMerkleRootPublisherByIndex(uint256,uint256)` | `DKGKnowledgeAssets.sol:593-595` | historical |
| `getMerkleRootAuthorByIndex(uint256,uint256)` | `DKGKnowledgeAssets.sol:617-624` | historical |
| `getMerkleRootObjectByIndex(uint256,uint256)` | `DKGKnowledgeAssets.sol:582-587` | historical struct |
| `getLatestMerkleRootObject(uint256)` | `DKGKnowledgeAssets.sol:601-603` | latest struct |

`index = 0` is the first published state. The latest index is
`getMerkleRoots(kaId).length - 1`.

### 4.4 Historical leaf count

`KnowledgeAsset` stores a single `uint32 merkleLeafCount`
(`packages/evm-module/contracts/libraries/KnowledgeAssetLib.sol:24-41`). There is
no per-index leaf count. Therefore:

- compare the computed leaf count against on-chain `getMerkleLeafCount` **only
  when the selected state is the latest**;
- for historical states, use `manifest.expected_leaf_count` if it is scoped to
  the same `state_index`, otherwise set `leaf_count_comparable: false` and
  `checks.leaf_count.ok: null`.

### 4.5 Privileged history rewrites

`setMerkleRoots` wholesale-replaces a KA's root array
(`DKGKnowledgeAssets.sol:559-580`). `popMerkleRoot` removes the latest root
(`DKGKnowledgeAssets.sol:654+`). Reading current getters does not prove that
historical roots were never rewritten. Every on-chain verdict carries this
caveat. For stronger historical auditability, pin a block number and inspect
event logs.

### 4.6 Struct comment is stale

`KnowledgeAssetLib.sol:42-45` says the leaf count covers "public leaves plus
private roots". The current structured-root implementation returns a
**public-only** leaf count (`v10-merkle.ts:250-258`,
`packages/publisher/src/merkle.ts:86-92`). The contract stores whatever the
caller supplies. Trust the code, not the comment.

---

## 5. Pinned deployments

Source: `packages/evm-module/deployments/*.json` at the pinned commit.

| UAL chain | EVM chain | File | `DKGKnowledgeAssets` | `KnowledgeAssetsLifecycle` | Default RPC |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `base:8453` | `8453` | `base_mainnet_contracts.json` | `0x80738050893C3E769560331C8FD63A421b340D46` | `0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5` | `https://mainnet.base.org` |
| `base:84532` | `84532` | `base_sepolia_v10_contracts.json` | `0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0` | `0x835F921A0fC8D6365C34A0bB9b37D10C98C1B8c3` | `https://sepolia.base.org` |
| `gnosis:100` | `100` | `gnosis_mainnet_contracts.json` | `0x80738050893C3E769560331C8FD63A421b340D46` | `0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5` | `https://rpc.gnosischain.com` |

`legacyStorageAddresses` for each chain is the lowercase union of the two
contract addresses above. No NeuroWeb deployment is pinned.

Every RPC read is preceded by `eth_chainId`; a mismatch fails closed.

---

## 6. N-Quads parsing

The publisher's incoming-payload parser is
`parseSimpleNQuads` (`packages/publisher/src/publish-handler.ts:1021-1040`),
with `splitNQuadLine` (`1042-1090`) and `stripAngleBrackets` (`1092-1095`).

Characteristics that matter at the consensus boundary:

- it preserves literal lexical form (quotes, escapes, language tags, datatypes);
- it strips angle brackets from IRIs;
- it ignores the graph term for hashing;
- it handles backslash escapes when locating the end of a literal;
- it is deliberately minimal and permissive.

Our parser is a strict derivative: it preserves the same term strings, but adds
line-shape validation and fails closed on malformed input. Golden vectors prove
byte-identical leaves against the pinned official functions.

---

## 7. Verdict ordering for private KAs

The handoff's private-KA order is correct and is implemented exactly:

1. Compute `publicRoot` from `public.nq`.
2. If `private_roots` are supplied:
   - compute `privateDataHash` and `kaRoot`;
   - match -> verified + warning that private content was not inspected;
   - mismatch -> `content_mismatch`.
3. If `private_roots` are not supplied:
   - compute the public-only sentinel root;
   - match -> verified (public-only), plus a warning if the manifest declared
     `has_private: true`;
   - else if `has_private: true` -> `private_content_unavailable`;
   - else -> `content_mismatch` with a hint to supply `private_roots.json`.

Never infer private content from an equal leaf count. A tampered public literal
can preserve the leaf count and must return `content_mismatch`.

---

## 8. Discrepancies found during Phase 0

| # | Handoff statement | Pinned code | Resolution |
| :--- | :--- | :--- | :--- |
| 1 | Tag is `10.1.3` | Tag is `v10.1.3`; commit `4e3c028...` | Pin the commit, not the tag name |
| 2 | Sentinels must match constants hardcoded in `RandomSampling.sol` | No sentinel constants exist in `RandomSampling.sol` at this commit; the contract verifies a Merkle proof and snapshots the root (`RandomSampling.sol:340-379`) | Sentinels are off-chain only; do not expect on-chain constants |
| 3 | UAL parser decides legacy by `legacyStorageAddresses.has(locator)` | `ka-ual-identity.ts:107` decides by `kaId >> 96 == 0`; `vm-update-convergence.ts:856-941` treats a storage-address UAL as two possible candidates | Probe both candidates on-chain; fail closed on ambiguity |
| 4 | `KnowledgeAssetLib.sol` comment about leaf count is stale | Confirmed stale: comment says public + private roots, code commits public-only count | Public-only count |
| 5 | Contract version gate is `10.1.x` | `DKGKnowledgeAssets.version()` is exactly `10.1.0`; `RandomSampling` is `10.6.0` | Gate only `DKGKnowledgeAssets` |
| 6 | `getMerkleLeafCount` is latest-only | Confirmed: single `uint32` field, no index parameter | Compare only for latest state |
| 7 | `setMerkleRoots` / `popMerkleRoot` can rewrite history | Confirmed at `DKGKnowledgeAssets.sol:559-580` and `654+` | Keep current-state caveat in every on-chain verdict |
| 8 | Zero author is displayed as "Not attested" | Confirmed parallel author mapping returns `address(0)` | Emit `author: null`, `author_attested: false` |

---

## 9. Real KA reproductions

Five public Base Sepolia Knowledge Assets published by LabsTrail were independently
reproduced from their public paper records. Each row was generated by
`node scripts/reproduce-real-kas.mjs`, which rebuilds the exact Target KA
triples from the project's published `targetKaQuads` builder, computes the V10
structured root, reads the live `DKGKnowledgeAssets` root and leaf count, and
compares them.

| KA | Source page | Leaf count | Root |
| :--- | :--- | ---: | :--- |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/51` | [paper](https://labstrail.vercel.app/papers/bafybeihngqil5lgg3ea4mkcnahkcowwvehwqosl7krxqygzjsg6runwqsq) | 20 | `0xe36489f2b1605bea791cc4410d16a6430146d2bf1a975bc3f35c39278870cc6f` |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/52` | [paper](https://labstrail.vercel.app/papers/bafybeieos2nscvngp3daidx44pazc47zyasf3xkf3aacaouy5pjbtbziji) | 23 | `0x276b20a53d159616fdb6758b9665650ca77c6c4451a090f7e23950a9b93925d9` |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/54` | [paper](https://labstrail.vercel.app/papers/bafybeid7gheuvducr5qamhspahhewuiclqxdfl3w6ol2y4xq5terofqjju) | 41 | `0xb68a6907665b3db6878e34f87f914a47f12c3430cb1ca7afd1670621da1c2927` |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/55` | [paper](https://labstrail.vercel.app/papers/bafybeia4vtdiq6ihzjvdknt4hncr76lpw7utpiqhex3n3wga4myqcnoine) | 17 | `0x5bf65c2a1cbf6a4d290af863b325dd8f07719dc460faf0310c8b0ef49ea2b537` |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/58` | [paper](https://labstrail.vercel.app/papers/bafybeiamz67hnb3j6v5ptcgy44bokkfn3ushqgsojlzuv7raajytmvbosy) | 32 | `0xeb7557768d60c866539637e6d7c42906e09dcfe5090ddaac2a8df991026947b5` |

The compact fixtures are in `packages/core/test/fixtures/real/`. They contain
the exact N-Quads payload, the on-chain root and leaf count, the publisher,
author and timestamp. The offline test suite re-computes every root without
network access.

**Result: 5/5 reproduced exactly (root and leaf count).**

---

## 10. Phase 0 gate status

| Gate | Status |
| :--- | :--- |
| Protocol audit with file/line/commit citations | **Complete** (this document) |
| Golden vectors generated from pinned official code | **Complete** — 11 leaf vectors, 8 root vectors, 2 skolemization vectors, invariant and tamper sets |
| Browser bundling spike (no libp2p, size target) | **Pass** — 61.5 KB raw / 21.9 KB gzip, no libp2p or Node built-in imports |
| 3-5 real KA reproductions on Base Sepolia | **Pass** — 5/5 reproduced exactly |
| Gateway mode and TrueSeal Go/No-Go notes | Deferred until those features are in scope |

Phase 0 is closed. The core engine, CLI, demo web app, and `<verify-proof>`
Web Component are now in early Phase 1–2 implementation. The built component is
119.9 KB raw / 34.5 KB gzip, and the demo bundle is 90.9 KB raw / 29.6 KB gzip.

One bundling-spike caveat: the `setimmediate` polyfill in `rdf-canonize`
contains a guarded `process.nextTick` branch, and the bundle contains the string
`Buffer` as part of `ArrayBuffer` checks. Neither is a Node built-in import, and
the spike contains no `libp2p`, `node:*`, or `require("fs")` references.

---

## 11. Phase 1 exit gate status

| Gate | Status |
| :--- | :--- |
| CLI verifies 3–5 real KAs on-chain | **Pass** — 5/5 via `pnpm verify:live` against Base Sepolia |
| 20+ tampered fixtures rejected | **Pass** — 24 tamper variants plus a one-character literal change |
| Offline `verify-pack` with no network | **Pass** — CLI integration test asserts `pack_consistent_offline` and `on_chain_root: null` |
| `verify-ual` without `--rpc`/`--expected-root` exits 2 | **Pass** — CLI integration test |
| CI with mocked RPC failures | **Pass** — HTTP error, network error, invalid JSON, JSON-RPC error, chain mismatch, unsupported version, empty root history |
| Real ZIP bomb / ZIP64 / encrypted ZIP rejected | **Pass** — pack tests |
| ABI selectors and deployment addresses pinned | **Pass** — `test/parity.test.ts` against `test/fixtures/pinned/reference.json` |
| Verdict v1 JSON Schema | **Pass** — `schema/dkg-verify-v1.json` validated with Ajv |
| Reorder/dedupe invariants and graph exclusion | **Pass** — golden vectors |

Phase 1 is closed for the CLI/core surface. Phase 2 browser gates (Firefox,
automated CLI/component parity, zero-upload DevTools evidence, accessibility)
and Phase 3 remain open.
