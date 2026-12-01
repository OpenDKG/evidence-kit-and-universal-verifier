# Final Handoff (v4.1 — Execution Ready): Independent DKG V10 Content Verifier

**Status:** Execution-ready. Supersedes all prior drafts (v1–v4.0).  
**License:** Apache-2.0 (replace placeholder npm scope `@dkg-verify/*` with an owned scope before publishing).  
**Timeline:** 3–4 weeks for the MVP scope below (1 developer + AI coding agent).  
**Primary Product:** A zero-install, client-side **web application** (drag-and-drop `pack.zip` or UAL + RDF payload, zero uploads) powered by a reusable TypeScript library (`@dkg-verify/core`), paired with a CLI (`dkg-verify`) and an embeddable `<verify-proof>` Web Component.  
**Deferred (Out of MVP):** Generic Evidence Kit (RFC 6962 / JCS / Ed25519 / selective disclosure / RFC 3161), Rust/WASM reimplementation, blockchain indexing/reverse-lookup, NeuroWeb, and Bounty Round 1 alignment. C2PA/PDF inspection is an optional Phase 3 module only after Phase 1–2 ship cleanly.

---

## 1. Product Purpose & Boundaries

### 1.1 What This Tool Does
Gives any user, auditor, developer, or downstream desktop/web app an independent, zero-node way to verify whether an RDF payload matches a DKG V10 Knowledge Asset (KA) commitment:

1. **Zero-Install Web App (`apps/demo`):** Static site deployable on GitHub Pages or `localhost`. Drag-and-drop `pack.zip` works even from `file://` (using `@noble/hashes/sha256` for local hashing; RPC calls still go over the network), while `pack-url`, Web Crypto (`crypto.subtle`), and Phase 3 C2PA WASM require HTTPS, `localhost`, or GitHub Pages. Zero file bytes are ever uploaded.
2. **Reusable Core Engine (`@dkg-verify/core`):** Pure browser- and Node-compatible TypeScript verification library designed to embed cleanly into both web apps and future desktop applications.
3. **CLI (`dkg-verify`):** Scriptable verification (`inspect-ual`, `verify-ual`, `verify-pack`) with `--json` output for CI pipelines, auditors, and developer workflows.
4. **Embeddable Badge (`<verify-proof>`):** Lightweight (`< 200 KB` gzipped) Web Component that runs real client-side verification against a `pack-url` or `ual` + `payload-url`.
5. **Optional Phase 3:** Lazy-loaded C2PA Content Credentials viewer and local PDF/file SHA-256 matching against an explicitly supplied UAL.

### 1.2 Hard Out-of-Scope & Honest Trust Boundaries
* **Not an indexer / reverse-lookup engine:** Cannot replicate `umanitek.ai/verify`'s "drop PDF only" flow without a centralized index. The UAL must be explicitly provided by the user or bundled inside `pack.zip`.
* **Not a DKG node:** No `libp2p`, no triple store, no publishing.
* **Not a Bounty Round 1 submission:** DKG V10 Bounty Round 1 targets Working Memory / Shared Memory × LLM-Wiki / Autoresearch; VM-only/anchoring flows are explicitly out of scope, and Round 2 is not open. Do not frame the repo or docs around the bounty.
* **Not proof of factual truth:** Matching an on-chain Merkle root proves **byte integrity and provenance after anchoring** — NOT that the underlying statement was factually true before anchoring, nor that the publisher is honest.
* **Current contract state caveat:** Reading contract getters verifies against the *current* on-chain state of `DKGKnowledgeAssets`; it does not by itself prove historical roots were never rewritten via privileged/lifecycle functions (`setMerkleRoots` / `popMerkleRoot`). For stronger historical auditability, pin a block number or inspect contract event logs.
* **Not an official OriginTrail, Umanitek, or C2PA product:** Clearly label as an independent open-source verifier.

---

## 2. Pinned Source of Truth (Verify in Phase 0)

All protocol rules target `OriginTrail/dkg` `10.1.3` (2026-11-27) and `@origintrail-official/dkg-core@10.1.3`. Every claim MUST be verified directly against the cloned repository at a pinned commit SHA during Phase 0.

| Component | Source Location | Purpose / Notes |
| :--- | :--- | :--- |
| Monorepo | `https://github.com/OriginTrail/dkg` | Pin tag `10.1.3` + exact commit SHA |
| V10 Merkle tree | `packages/core/src/crypto/v10-merkle.ts` | `keccak256`, sort/dedupe, structured root, sentinels |
| V10 triple hash | `packages/core/src/crypto/canonicalize.ts` | `hashTripleV10`, `tripleContentV10` |
| Literal canonicalization | `packages/core/src/crypto/term-canon.ts` | ~28 KB — the real consensus boundary; do NOT port |
| XSD date/time canon | `packages/core/src/xsd-date-time.ts` | ~10 KB |
| KA skolemization | `packages/publisher/src/ka-skolemization.ts` | RDFC-1.0 over full partition, only for blank-node IDs |
| Publisher Merkle helpers | `packages/publisher/src/merkle.ts` | `computeStructuredKCRootV10` |
| UAL parser/builder | `packages/core/src/ka-ual-identity.ts` | Legacy + rootless identity rules |
| On-chain KA storage | `packages/evm-module/contracts/storage/DKGKnowledgeAssets.sol` | `knowledgeAssetsAmount == 1`, per-KA root history, `version()` (`10.1.0`) |
| KA structs library | `packages/evm-module/contracts/libraries/KnowledgeAssetLib.sol` | `MerkleRoot` and `KnowledgeAsset` struct definitions |
| Committed ABI | `packages/evm-module/abi/DKGKnowledgeAssets.json` | Read directly; no Hardhat compile needed |
| Deployments | `packages/evm-module/deployments/*.json` | Base, Base Sepolia, Gnosis, localhost |
| Reference JS package | `@origintrail-official/dkg-core@10.1.3` | Public on npm; bundles `rdf-canonize` |
| SHA-256 (pack integrity) | `@noble/hashes/sha256` | Pure JS; works under `file://`, HTTPS, and Node |
| Phase 3 C2PA SDK | `@contentauth/c2pa-web` | Resolve & pin latest stable at Phase 3 start; lazy-load only |

**Rule:** Code and committed ABIs always win over docs and comments. (Note: the inline comment in `KnowledgeAssetLib.sol` for `merkleLeafCount` is stale and mentions "public leaves plus private roots"; trust `structuredKARootV10`, which is public-only.) Every protocol statement in `PROTOCOL_NOTES.md` must cite a file + line + pinned commit SHA and be backed by a passing test vector.

---

## 3. Exact DKG V10 Protocol Rules

Do NOT use RFC 6962, SHA-256, DKG V6/V8 logic, or Rust `rdf-canon` for DKG Merkle roots. (SHA-256 via `@noble/hashes/sha256` is used ONLY for `pack.zip` payload integrity, and `crypto.subtle` for Phase 3 file digests.)

### 3.1 Leaf Hash (`hashTripleV10`)
```text
leaf = keccak256(UTF-8(canonical N-Triple line without graph and without trailing newline))
```

* Named graph component is excluded from the leaf hash.
* `s` and `p` are serialized as `<IRI>` (or preserved if already wrapped).
* The RDF parser MUST preserve the literal's lexical form; `term-canon.ts` is applied **after** parsing, not before (N-Triples escaping, language-tag lowercasing, `xsd:string` elision, numeric/boolean/dateTime/duration normalization, Oxigraph ill-typed literal edge cases). Use the same parser family as the publisher or prove byte-identical terms with golden vectors.
* Exact line format: `s p o .` (single ASCII spaces, no trailing `\n`).

### 3.2 Merkle Tree (`V10MerkleTree`)
1. Sort leaves lexicographically by bytes.
2. Deduplicate exact matches.
3. If leaf count is odd, duplicate the last leaf.
4. Pair-hash: `keccak256(left || right)` — NO `0x00`/`0x01` domain-separation prefixes.
5. Repeat until one 32-byte root remains.

### 3.3 Structured KA Root (On-Chain `merkleRoot`)
```text
SENTINEL_NO_PUBLIC_V10  = keccak256("DKG_NO_PUBLIC_DATA_V10")
SENTINEL_NO_PRIVATE_V10 = keccak256("DKG_NO_PRIVATE_DATA_V10")

publicRoot      = publicLeaves.length > 0 ? V10MerkleTree(publicLeaves).root : SENTINEL_NO_PUBLIC_V10
privateDataHash = privateRoots.length > 0 ? V10MerkleTree(privateRoots).root : SENTINEL_NO_PRIVATE_V10

kaRoot    = keccak256(publicRoot || privateDataHash)   // public LEFT, private RIGHT
leafCount = publicTree.leafCount                       // public-only, post sort + dedupe
```

Confirm exact sentinel constants against `v10-merkle.ts` and `RandomSampling.sol` in Phase 0. A public-only KA NEVER uses `0x00..00` for `privateDataHash`.

### 3.4 Skolemization (Full Partition — NEVER Triple-by-Triple)
RDFC-1.0 (`rdf-canonize`, `algorithm: "RDFC-1.0"`, `maxWorkFactor: 1`) is invoked **only** to assign canonical IDs to blank nodes, and **only when blank nodes exist**:

* **CRITICAL:** RDFC-1.0 MUST run over the **complete public or private partition as a single N-Quads document**, never triple-by-triple. Blank-node `c14nN` IDs depend on the entire graph topology.
* Public blank nodes -> `urn:dkg:ka-skolem:c14nN`
* Private blank nodes -> `urn:dkg:ka-skolem:private:c14nN`
* **Already-skolemized payloads** (typical exports from DKG nodes, zero blank nodes): hash directly and record `blank_nodes_skolemized: 0`.
* **Mixed payloads** (both canonical `urn:dkg:ka-skolem:` IRIs and raw `_:bN` blank nodes): **fail closed** (`MixedSkolemAndBlankNodes`), mirroring publisher behavior.
* **Non-canonical skolem IRIs:** Reject user-authored terms in the `urn:dkg:ka-skolem:` namespace that do not match the canonical `c14nN` form.

### 3.5 On-Chain Storage, Version Check & Historical Leaf Count Rule
V10.1 enforces `knowledgeAssetsAmount == 1` (one ERC-721 token = one KA, root history stored per KA). Verify these exact getters in `DKGKnowledgeAssets.json` and `KnowledgeAssetLib.sol` during Phase 0:

```solidity
function version() external pure returns (string memory);
function getLatestMerkleRoot(uint256 kaId) external view returns (bytes32);
function getLatestMerkleRootTimestamp(uint256 kaId) external view returns (uint256);
function getLatestMerkleRootPublisher(uint256 kaId) external view returns (address);
function getLatestMerkleRootAuthor(uint256 kaId) external view returns (address);
function getMerkleLeafCount(uint256 kaId) external view returns (uint32);
function getMerkleRoots(uint256 kaId) external view returns (MerkleRoot[]);
function getMerkleRootByIndex(uint256 kaId, uint256 index) external view returns (bytes32);
function getMerkleRootTimestampByIndex(uint256 kaId, uint256 index) external view returns (uint256);
function getMerkleRootPublisherByIndex(uint256 kaId, uint256 index) external view returns (address);
function getMerkleRootAuthorByIndex(uint256 kaId, uint256 index) external view returns (address);
```

* **Contract version gate:** `DKGKnowledgeAssets.version()` is `pure` and returns `"10.1.0"` (do not confuse with `KnowledgeAssetsLifecycle`, which is `"10.1.6"`, or the monorepo tag `"10.1.3"`). Verify that the returned version matches major.minor `10.1.x` (and record the exact string in the verdict); if not `10.1.x`, fail closed with `unsupported_version`.
* **Indexing:** `index = 0` is the *first* published state; `getMerkleRoots(kaId).length - 1` is the *latest*. Default `state_index` = latest. If both `manifest.state_index` and CLI `--state-index` (or `<verify-proof state-index="...">`) are present and disagree, **fail closed**.
* **Zero author (`address(0)`):** On-chain `author == 0x0000000000000000000000000000000000000000` means this root carries no author attestation. Emit `"author": null` and `"author_attested": false` in the verdict (UI: `"Not attested"`), never display `0x000...0` as an author.
* **Historical `leafCount`:** `getMerkleLeafCount(kaId)` is **latest-only** (no index parameter; `KnowledgeAsset` stores a single `merkleLeafCount`). Compare `computed_leaf_count` against on-chain `leafCount` **only when `is_latest === true`** (or against `manifest.expected_leaf_count` in offline pack mode). Never fail a valid historical state because a later update changed the triple count.

### 3.6 Private KA Verification Order (No False Negatives, No Leaf-Count Heuristics)
Evaluate in this exact order (applies identically to on-chain and offline modes):

1. Compute `publicRoot` from `public.nq`.
2. **If `private_roots` ARE supplied (non-empty):**
   * Compute `privateDataHash = V10MerkleTree(private_roots).root` and `kaRoot = keccak256(publicRoot || privateDataHash)`.
   * If `kaRoot === expected_root` (and comparable `leafCount` matches) -> return verified status + mandatory warning: `"Private roots match the commitment; private content was not inspected."`
   * Else -> return `content_mismatch`.
3. **If `private_roots` are NOT supplied (or empty):**
   * Compute `publicOnlyRoot = keccak256(publicRoot || SENTINEL_NO_PRIVATE_V10)`.
   * If `publicOnlyRoot === expected_root` (and comparable `leafCount` matches) -> return verified status (public-only). If `has_private === true` was declared, append warning: `"Manifest declared has_private: true, but payload matches the public-only sentinel root."`
   * Else if `has_private === true` -> return `private_content_unavailable`.
   * Else -> return `content_mismatch` + warning: `"Root mismatch. If this KA has private content, supply private_roots.json; otherwise the payload does not match."`

**Rule:** Never infer private content from equal `leafCount` — a tampered public literal preserves `leafCount` and must return `content_mismatch`.

---

## 4. UAL Parsing & Pinned Chain Config

### 4.1 Grammar & Strict Parser
```text
UAL     := "did:dkg:" chainId "/" locator "/" number
chainId := namespace (":" segment)*        // base:8453, base:84532, gnosis:100
locator := "0x" 40 hex chars
number  := "0" | [1-9][0-9]*
```

```ts
const UAL_RE =
  /^did:dkg:([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)\/(0x[0-9a-fA-F]{40})\/(0|[1-9][0-9]*)$/;

const MAX_KA_NUMBER = (1n << 96n) - 1n;
const MAX_UINT256 = (1n << 256n) - 1n;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export function parseUal(ual: string, cfg: ChainConfig) {
  const m = UAL_RE.exec(ual);
  if (!m) throw new Error("InvalidUalFormat");
  const [, chainId, rawLocator, rawNumber] = m;
  const locator = rawLocator.toLowerCase();
  const number = BigInt(rawNumber);

  const chain = cfg.chains[chainId];
  if (!chain) throw new Error("UnsupportedChain");
  if (number > MAX_UINT256) throw new Error("KaIdOverflow");

  if (chain.legacyStorageAddresses.has(locator)) {
    return { chainId, mode: "legacy" as const, locator, kaId: number, kaNumber: null };
  }

  if (locator === ZERO_ADDRESS) throw new Error("ZeroAuthor");
  if (number > MAX_KA_NUMBER) throw new Error("KaNumberOutOfRange");

  const kaId = (BigInt(locator) << 96n) | number;
  return { chainId, mode: "rootless" as const, locator, kaId, kaNumber: number };
}
```

* Always look up `DKGKnowledgeAssets` from the pinned chain config — never assume `locator` is the contract address.
* Always verify `eth_chainId` from the RPC against `chain.evmChainId` before reading state; fail closed on mismatch.

### 4.2 Pinned Chain Config (Verify Every Address in `deployments/*.json` During Phase 0)

| UAL Chain ID | EVM Chain ID | Network | `DKGKnowledgeAssets` | `KnowledgeAssetsLifecycle` | `legacyStorageAddresses` (lowercased) | Default Public RPC |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `base:8453` | `8453` | Base Mainnet | `0x80738050893C3E769560331C8FD63A421b340D46` | `0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5` | `["0x80738050893c3e769560331c8fd63a421b340d46", "0x38b54901f0ade112fd9002024dbdd0db3d7321b5"]` | `https://mainnet.base.org` |
| `base:84532` | `84532` | Base Sepolia | `0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0` | `0x835F921A0fC8D6365C34A0bB9b37D10C98C1B8c3` | `["0x2b2e1bcb7c52a1587264e01f6b53782d791e6fa0", "0x835f921a0fc8d6365c34a0bb9b37d10c98c1b8c3"]` | `https://sepolia.base.org` |
| `gnosis:100` | `100` | Gnosis Mainnet | `0x80738050893C3E769560331C8FD63A421b340D46` | `0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5` | `["0x80738050893c3e769560331c8fd63a421b340d46", "0x38b54901f0ade112fd9002024dbdd0db3d7321b5"]` | `https://rpc.gnosischain.com` |

* **No NeuroWeb** until an official V10 deployment file exists and is tested.

---

## 5. Repository Layout, Pack Format & Verdict Schema

### 5.1 Monorepo Layout
```text
dkg-verify/
  package.json
  pnpm-workspace.yaml
  LICENSE                     # Apache-2.0
  PROTOCOL_NOTES.md
  README.md
  packages/
    core/                     # @dkg-verify/core (browser + Node + desktop-embeddable TS; NO libp2p)
      src/
        ual.ts                # legacy/rootless parser + strict 96-bit bounds + zero-author check
        chains.ts             # pinned chain config, ABIs, legacyStorageAddresses
        rpc.ts                # viem or lean JSON-RPC client (eth_chainId + version() check + timeouts)
        dkg/
          hash.ts             # wraps @origintrail-official/dkg-core (or vendored pure subset)
          skolemize.ts        # full-partition RDFC-1.0 blank-node mapping + mixed-input fail-closed
          verify.ts           # root calculation, private KA order, on-chain & offline comparison
        pack.ts               # pack.zip reader/writer (@noble/hashes/sha256 + zip-slip/zip-bomb guards)
        verdict.ts            # status enum + strict Verdict v1 schema
    cli/                      # dkg-verify CLI (Node 22+)
      src/index.ts
    verify-proof/             # <verify-proof> Web Component (< 200 KB gzipped)
      src/index.ts
  apps/
    demo/                     # Static zero-install web app (drag-and-drop pack.zip or UAL + payload)
      index.html
  test/
    vectors/                  # Golden vectors generated from @origintrail-official/dkg-core@10.1.3
    fixtures/                 # Synthetic + 3–5 real KA payloads
  .github/workflows/ci.yml
```

### 5.2 Pack Format (`pack.zip`) & Safety Limits
```text
pack.zip
  manifest.json          # required (unsigned; consistency metadata only)
  public.nq              # required (public RDF partition in N-Quads / N-Triples)
  private_roots.json     # optional (JSON array of 0x-prefixed 32-byte hex sub-roots)
  receipt.json           # optional (informative exporter snapshot; non-authoritative)
  README.txt             # honest trust boundary + offline instructions
```

`manifest.json` (single `expected_leaf_count` field scoped to `state_index`):

```json
{
  "schema": "dkg-verify-pack/v1",
  "ual": "did:dkg:base:8453/0x1111111111111111111111111111111111111111/1",
  "chain": "base:8453",
  "state_index": 2,
  "expected_root": "0x...",
  "expected_leaf_count": 42,
  "has_private": false,
  "payload_sha256": "0x...",
  "created_at": "2026-12-01T00:00:00Z",
  "tool_version": "0.1.0"
}
```

**Mandatory Zip Guards (`pack.ts`):**
* Max `20` entries, max `25 MB` total decompressed size.
* Reject path traversal (`..`), absolute paths, symlinks, and duplicate entry names.
* Validate `payload_sha256` against raw `public.nq` bytes using `@noble/hashes/sha256` *before* parsing RDF (ensures compatibility under `file://`, HTTPS, and Node).
* **Authenticity notice:** `manifest.json` is unsigned. An attacker can modify both `public.nq` and `expected_root`. Offline pack verification is an internal consistency check (`pack_consistent_offline`), NEVER proof of on-chain anchoring.

### 5.3 Verdict Schema (`dkg-verify/v1`)
```json
{
  "schema": "dkg-verify/v1",
  "status": "verified_on_chain",
  "verification_mode": "on_chain",
  "ual": "did:dkg:base:8453/0x1111111111111111111111111111111111111111/1",
  "chain": "base:8453",
  "ka_id": "0x...",
  "ka_number": "1",
  "state_index": 2,
  "is_latest": true,
  "expected_root": "0x...",
  "computed_root": "0x...",
  "expected_leaf_count": 42,
  "computed_leaf_count": 42,
  "leaf_count_comparable": true,
  "publisher": "0x...",
  "author": "0x...",
  "author_attested": true,
  "timestamp": "2026-11-27T12:00:00Z",
  "contract_version": "10.1.0",
  "rpc_url": "https://mainnet.base.org",
  "payload": {
    "source": "pack",
    "path": "public.nq",
    "triple_count": 42,
    "blank_nodes_skolemized": 0
  },
  "checks": {
    "ual_parse": { "ok": true },
    "contract_version": { "ok": true },
    "payload_hash": { "ok": true },
    "leaf_count": { "ok": true },
    "merkle_root": { "ok": true },
    "on_chain_root": { "ok": true }
  },
  "warnings": []
}
```

* `checks` is always a keyed object.
* For offline modes (`verification_mode: "offline_pack"` or `"offline_expected_root"`), set `rpc_url: null`, `contract_version: null`, `checks.contract_version: { "ok": null, "detail": "skipped_offline" }`, and `checks.on_chain_root: { "ok": null, "detail": "skipped_offline" }`.
* For `verify-ual` without a pack manifest, set `checks.payload_hash: { "ok": null, "detail": "no_manifest" }`.
* When `leaf_count_comparable` is `false` (historical on-chain state without manifest count), set `expected_leaf_count: null` and `checks.leaf_count: { "ok": null, "detail": "not_stored_on_chain_for_historical_state" }`.
* When on-chain `author` is `0x0000000000000000000000000000000000000000`, set `"author": null` and `"author_attested": false`.

**Status Enum:**
* `verified_on_chain` (**Green**): Computed root matches live `DKGKnowledgeAssets` root at `state_index` (and `leafCount` matches when comparable).
* `pack_consistent_offline` (**Blue / Neutral — NEVER Green**): Computed root matches unsigned `manifest.json`; no live RPC check performed.
* `local_root_match_offline` (**Blue / Neutral — NEVER Green**): Computed root matches caller-supplied `--expected-root`; no live RPC check performed.
* `content_mismatch` (**Red**): Computed root (or comparable leaf count) disagrees with expected value.
* `private_content_unavailable` (**Amber / Grey**): Public-only root did not match, `has_private: true` was declared, and `private_roots` were not supplied.
* `not_found_on_chain` (**Red / Grey**): Contract has no root for `kaId` at `state_index`.
* `data_unavailable` (**Grey**): Missing payload, RPC timeout, or network error (fail closed).
* `unsupported_version` (**Grey**): Unpinned chain, contract `version()`, ABI, or pack schema.
* `invalid_ual` (**Red**): Parse failure, unsupported chain, zero author, or 96-bit/256-bit overflow.

---

## 6. Execution Phases & Mandatory Exit Gates

### Phase 0 — Protocol Audit, Golden Vectors & Bundling Spike (2–3 days — HARD STOP BEFORE CODING)
**Do NOT write Phase 1 production code until every Phase 0 exit item passes.**

Deliver `PROTOCOL_NOTES.md` with exact file paths, line numbers, and pinned `OriginTrail/dkg` commit SHA (`10.1.3`):

1. Confirm exact implementations of: leaf hash (`canonicalize.ts`, `term-canon.ts`), Merkle tree + sentinels (`v10-merkle.ts`, `RandomSampling.sol`), full-partition skolemization + mixed raw/canonical rejection (`ka-skolemization.ts`), UAL legacy/rootless + zero-author rejection (`ka-ual-identity.ts`), `DKGKnowledgeAssets.sol` getters + `pure version()` (`10.1.0`), and `KnowledgeAssetLib.sol` structs + historical `leafCount` behavior.
2. Confirm `deployments/*.json` addresses for Base Mainnet, Base Sepolia, and Gnosis Mainnet (including `legacyStorageAddresses`).
3. **Browser bundling spike:** Bundle `hashTripleV10`, `V10MerkleTree`, `structuredKARootV10`, and `canonicalBlankNodeIdMap` with Vite/esbuild. Verify **zero `libp2p` or Node built-ins** and `< 200 KB` gzipped target. If root imports of `@origintrail-official/dkg-core` pull `libp2p`, use verified subpath imports OR vendor the minimal Apache-2.0 crypto files under `packages/core/src/dkg/vendor/` locked by an automated CI parity test against `@origintrail-official/dkg-core@10.1.3`.
4. **10+ golden test vectors** generated directly from the official TS code (`test/vectors/`): single triple; 42 triples (odd count + duplicates); blank nodes / full-partition RDFC; `xsd:integer/decimal/boolean/double/dateTime/duration` + ill-typed literals; public+private disclosed; public+private withheld; `has_private: true` on a public-only KA (verifies no false negative); 2-version KA history; tamper set (edit/delete/add/reorder/duplicate); UAL legacy/rootless/zero-author/96-bit overflow; RPC errors.
5. **3–5 real KA fixtures** (Base Mainnet or Base Sepolia) with exported payloads, UAL, `kaId`, root, leaf count, publisher, author, timestamp, and exact export command/source. Reproduce the live on-chain root for **every** fixture using the official code — if any fails, stop and diagnose before proceeding.
6. Written Go/No-Go notes on **gateway mode** (test DKG node HTTP read endpoint for CORS + bearer auth; drop if not publicly usable) and **TrueSeal** (require 2–3 real PDF certificates before assuming UAL auto-extraction; otherwise lock Phase 3 PDF mode to manual UAL input).

### Phase 1 — `@dkg-verify/core` + `dkg-verify` CLI (7–10 days)
* Implement UAL parser, chain config, minimal EVM RPC client (`viem` or lean JSON-RPC with `eth_chainId` + `version()` `10.1.x` check + timeout), DKG V10 full-partition skolemization & hashing wrapper, `pack.zip` reader/writer (`@noble/hashes/sha256` + zip safety guards), and Verdict v1 schema.
* CLI commands (`--json` on all):
  * `dkg-verify inspect-ual <ual> [--rpc URL]`
  * `dkg-verify verify-ual <ual> --payload public.nq --rpc URL [--private-roots roots.json] [--state-index N]`
  * `dkg-verify verify-ual <ual> --payload public.nq --expected-root 0x... [--private-roots roots.json] [--state-index N]`
  * *(If `verify-ual` receives neither `--rpc` nor `--expected-root`, exit with code `2` usage error — never allow a "verify" command that compares against nothing.)*
  * `dkg-verify verify-pack pack.zip [--rpc URL] [--state-index N]` (offline default -> `pack_consistent_offline`; live with `--rpc` -> `verified_on_chain`; fail closed if `--state-index` conflicts with `manifest.state_index`)
* Tests: 100% golden vectors, 20+ tamper fixtures, property tests (reorder invariance, dedupe invariance, 1-char literal change breaks root, zip-slip/zip-bomb rejection), mocked RPC failures, and live integration verification on 3–5 real KAs.

**Exit Gate:** CLI verifies 3–5 real KAs on-chain, rejects 20+ tampered fixtures, passes offline `verify-pack` with network disabled (returning `pack_consistent_offline`), rejects `verify-ual` without `--rpc`/`--expected-root` with exit code 2, and passes CI with mocked RPC.

### Phase 2 — Zero-Install Web App (`apps/demo`) + `<verify-proof>` (5–7 days)
* Build a clean, approachable, zero-backend static web app (`apps/demo/index.html`, deployable on GitHub Pages or `localhost`; drag-and-drop `pack.zip` works even under `file://` via `@noble/hashes/sha256`, while `pack-url`, Web Crypto, and Phase 3 C2PA require HTTPS/localhost):
  * Plain-language primary verdict banner (Green / Blue / Red / Amber-Grey) understandable in 2 seconds.
  * Expandable technical drawer: computed vs. expected root, leaf counts, `state_index` + `is_latest`, history selector (`0..N`), publisher, author (`"Not attested"` when zero), timestamp, contract version, payload source, RPC endpoint used (`"root reported by <RPC>"`), privacy note (public RPC learns queried `kaId`), current-state caveat (`setMerkleRoots`/`popMerkleRoot`), and honest trust boundary statement.
  * Drag-and-drop `pack.zip` OR paste UAL + RDF payload; custom RPC URL override; `sessionStorage` cache (keyed by chain + contract + `kaId` + `state_index`, short TTL, manual refresh button).
* Build `<verify-proof>` Web Component supporting ONLY payload-backed modes:
  * `<verify-proof pack-url="./pack.zip" [rpc="https://..."] [state-index="N"]></verify-proof>`
  * `<verify-proof ual="did:dkg:..." payload-url="./public.nq" rpc="https://..." [private-roots-url="..."] [state-index="N"]></verify-proof>`
  * Never accept bare `ual` + `rpc` as content verification. Fail closed if `ual` conflicts with `pack-url`'s manifest UAL, or if `state-index` conflicts with `manifest.state_index`. Document CORS requirements for cross-origin URLs.

**Exit Gate:** Works in Chrome & Firefox on plain static HTML over `localhost`/HTTPS; `<verify-proof>` `< 200 KB` gzipped; identical verdict to CLI on the same `pack.zip`; zero file upload bytes verified in DevTools Network tab.

### Phase 3 — Optional C2PA + PDF Fingerprint Tab (3–5 days, ONLY after Phase 1–2 ship)
* **C2PA tab:** Resolve & pin current stable `@contentauth/c2pa-web` at Phase 3 start; lazy-load exclusively inside the C2PA tab (never bundled into `<verify-proof>`). Show manifest presence, signature validity, signer, explicit trust-list status (*"signature valid; signer not in configured trust list"*), edit actions, and AI assertions. Disclose that C2PA verification may trigger OCSP/CRL network requests.
* **PDF / File Fingerprint tab:** Compute local SHA-256 via Web Crypto API (HTTPS/localhost); require explicit UAL (no reverse lookup); verify KA on-chain; search verified KA object literals for the digest (`hex`, `base64`, `base64url`, `sha256:` formats); display *"fingerprint literal found in verified KA"*, never *"file is authentic"*.

---

## 7. Non-Negotiable Agent Rules

1. **Stop after Phase 0 for review.** No production code before `PROTOCOL_NOTES.md`, golden vectors, browser bundle spike, and 3+ real KA reproductions pass.
2. **Read the code, not just docs.** Cite commit SHA + file + line in `PROTOCOL_NOTES.md`.
3. **Never reimplement `term-canon.ts`.** Use `@origintrail-official/dkg-core@10.1.3` (or a minimal Apache-2.0 vendored subset locked by CI parity tests).
4. **Never run RDFC-1.0 triple-by-triple.** Always run over the complete partition; apply `term-canon` after parsing while preserving literal lexical form.
5. **Never use RFC 6962, SHA-256, or Rust `rdf-canon` for DKG Merkle roots.**
6. **Never return `verified_on_chain` without a live RPC check.** Offline checks return `pack_consistent_offline` or `local_root_match_offline`.
7. **Always try the public-only sentinel root before returning `private_content_unavailable`**, and never infer private content from `leafCount`.
8. **Enforce `kaNumber <= (1n << 96n) - 1n`, non-zero author, pinned chain ID, `eth_chainId` match, and `DKGKnowledgeAssets.version()` `10.1.x` check.**
9. **Fail closed on every ambiguity** (mixed skolem/blank, conflicting `state_index`, missing `--rpc`/`--expected-root`, zip-slip, oversized zip, RPC timeout, wrong chain, malformed RDF, unsupported version).
10. **Zero uploads in browser; no network calls in unit tests; `<verify-proof>` bundle `< 200 KB` gzipped.**
11. **Honest trust boundary everywhere:** Integrity & provenance after anchoring — never factual truth, and current contract state does not prove absence of privileged root rewrites.