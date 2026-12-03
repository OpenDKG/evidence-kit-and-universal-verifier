# Evidence Kit & Universal Verifier

**Independent, zero-node verification of DKG V10 Knowledge Assets.**

Evidence Kit & Universal Verifier is an open-source toolkit for answering one narrow, testable question:

> Does this RDF payload match the Merkle commitment that a DKG V10 Knowledge Asset anchored on-chain?

It is built for auditors, developers, data publishers, and downstream applications that need to check **byte integrity and provenance** without running a DKG node, without uploading private data to a server, and without trusting a vendor's verification page.

> **Status (Preview 0.1.0):** Live zero-install **Web Verifier**, cross-platform **CLI** (`Windows`, `macOS`, `Linux`), and embeddable **`<verify-proof>`** Web Component (Phases 0–3 implemented). Zero file uploads, Apache-2.0.
>
> **Live Web App:** [opendkg.org/verifier/app/](https://opendkg.org/verifier/app/) · **Project Site:** [opendkg.org/verifier/](https://opendkg.org/verifier/) · **Source:** [github.com/OpenDKG/evidence-kit-and-universal-verifier](https://github.com/OpenDKG/evidence-kit-and-universal-verifier)
>
> **npm publishing:** Intentionally deferred for now; no npm account or token is needed to use the web app or install the CLI. The `@opendkg` scope is reserved if npm publishing is resumed later.

---

## Quick Install (1-Line Installer — Windows, macOS & Linux)

Requires **Node.js 22+** and **Git**. Installs the `dkg-verify` CLI natively on Windows, macOS, and Linux from this repository:

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/OpenDKG/evidence-kit-and-universal-verifier/main/scripts/install.ps1 | iex
```

**macOS & Linux (`sh`):**
```bash
curl -fsSL https://raw.githubusercontent.com/OpenDKG/evidence-kit-and-universal-verifier/main/scripts/install.sh | sh
```

Then verify your installation:
```bash
dkg-verify --help
```

---

## Why this exists

Publishing a Knowledge Asset (KA) on OriginTrail DKG V10 produces an on-chain commitment: a Merkle root stored by `DKGKnowledgeAssets`. Recomputing that root from the published RDF is possible, but the details are unforgiving:

- V10 uses **keccak256**, not SHA-256, for its Merkle tree.
- Literals must be canonicalized with the **exact protocol rules**, not a generic RDF canonicalizer.
- Blank nodes require **RDFC-1.0 over the complete partition**, never triple-by-triple.
- Public and private partitions are committed with a **structured root** and protocol sentinels.
- UAL identity, chain configuration, contract version, and historical state all have strict rules.

A small mistake in any of these produces a false verdict. This project makes the rules explicit, testable, and reusable.

---

## What it does

The verifier checks **DKG V10 Knowledge Assets** against:

1. **Live on-chain state** — the root reported by `DKGKnowledgeAssets` on Base Mainnet, Base Sepolia, or Gnosis Mainnet.
2. **An offline evidence pack** (`pack.zip`) — an internal consistency check against an unsigned manifest.
3. **A caller-supplied expected root** — for CI and air-gapped audit workflows.

It ships as four surfaces:

| Surface | Package | Purpose |
| :--- | :--- | :--- |
| Core engine | `@opendkg/evidence-core` | Pure TypeScript verification library for browsers, Node, and desktop apps |
| CLI | `dkg-verify` | Scriptable `inspect-ual`, `verify-ual`, and `verify-pack` with stable JSON output |
| Web app | `apps/demo` | Zero-install static site; drag-and-drop `pack.zip`; zero file uploads |
| Embeddable badge | `<verify-proof>` | Lightweight Web Component for proof-backed pages |

Today the CLI and the web app can already verify the five real fixtures in this
repository, and the web app's **Load sample pack** button runs a live Base
Sepolia check in the browser.

### Who it serves

- **Auditors** who need a reproducible verdict and a machine-readable evidence trail.
- **Developers** who want to verify a KA inside CI or a desktop application.
- **Publishers** who want to prove that an exported payload still matches what was anchored.
- **Readers** who want a plain-language answer before trusting a claim.

---

## What a verdict means — and what it does not

A green `verified_on_chain` verdict means:

> The supplied public payload, plus any supplied private sub-roots, hashes to the Merkle root that the pinned `DKGKnowledgeAssets` contract reports for this KA at this state index.

It **does not** prove:

- that the underlying statement was factually true before it was anchored;
- that the publisher is honest;
- that the payload is complete if private content was withheld;
- that historical roots were never rewritten by a privileged contract call;
- that the reader is talking to an honest RPC endpoint.

The tool reports these boundaries explicitly in every verdict. Offline pack verification is always `pack_consistent_offline` or `local_root_match_offline` — **never** `verified_on_chain` — because `manifest.json` is unsigned.

This is **not** an official OriginTrail, Umanitek, or C2PA product. It is an independent open-source verifier.

---

## Proof it works

Phase 0 closed with five real Base Sepolia Knowledge Assets reproduced exactly — same root and same leaf count as `DKGKnowledgeAssets` — and all five also pass a live on-chain check:

| KA number (LabsTrail publisher) | Leaves | Result |
| :--- | ---: | :--- |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/51` | 20 | root + leaf count match |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/52` | 23 | root + leaf count match |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/54` | 41 | root + leaf count match |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/55` | 17 | root + leaf count match |
| `.../0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/58` | 32 | root + leaf count match |

The exact payloads are stored as offline fixtures in `packages/core/test/fixtures/real/` and re-checked by the test suite without network access. Run the live check with:

```bash
pnpm verify:live
```

---

## How verification works

```text
pack.zip / public.nq / UAL
        │
        ▼
  strict N-Quads parsing          (literal lexical form preserved)
        │
        ▼
  full-partition skolemization    (RDFC-1.0 only when blank nodes exist)
        │
        ▼
  V10 leaf = keccak256(canonical N-Triple bytes)
        │
        ▼
  V10 Merkle tree                 (sort, dedupe, odd-duplicate, pair-hash)
        │
        ▼
  structured KA root              (publicRoot || privateDataHash)
        │
        ▼
  compare with on-chain root      (or unsigned manifest / expected root)
        │
        ▼
  Verdict v1                      (status, checks, warnings, evidence)
```

The exact protocol rules, pinned source commits, and the discrepancies found against the handoff are recorded in [`docs/PROTOCOL_NOTES.md`](docs/PROTOCOL_NOTES.md).

---

## Supported networks

| UAL chain ID | EVM chain ID | Network | `DKGKnowledgeAssets` |
| :--- | :--- | :--- | :--- |
| `base:8453` | `8453` | Base Mainnet | `0x80738050893C3E769560331C8FD63A421b340D46` |
| `base:84532` | `84532` | Base Sepolia | `0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0` |
| `gnosis:100` | `100` | Gnosis Mainnet | `0x80738050893C3E769560331C8FD63A421b340D46` |

No NeuroWeb support until an official V10 deployment is pinned and tested.

---

## Evidence pack format

```text
pack.zip
  manifest.json          # required, unsigned consistency metadata
  public.nq              # required, public RDF partition
  private_roots.json     # optional, array of 32-byte private sub-roots
  receipt.json           # optional, informative exporter snapshot
  README.txt             # optional, trust boundary and offline instructions
```

Safety limits: at most 20 entries, at most 25 MB decompressed, no path traversal, no absolute paths, no symlinks, no duplicate names. `payload_sha256` is checked against the raw `public.nq` bytes before parsing.

---

## Repository layout

```text
evidence-kit-and-universal-verifier/
  packages/
    core/             # @opendkg/evidence-core (includes test/vectors, test/fixtures, spikes)
    cli/              # dkg-verify
    verify-proof/     # <verify-proof> Web Component
  apps/
    demo/             # static zero-install web app
  docs/
    PROTOCOL_NOTES.md
    TRUST_MODEL.md
    PHASE2_NOTES.md
    PHASE3_NOTES.md
    ACCESSIBILITY.md
    DEPLOY.md
    RELEASE.md
  .github/workflows/  # CI and manual live chain check
```

---

## Development

Requirements: Node.js 22 or newer and pnpm 11.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

### Try the CLI

Build once, then verify a payload offline against a known root:

```bash
pnpm build
node packages/cli/dist/index.js verify-ual \
  "did:dkg:base:84532/0x5ea07ffddc58dd261102746e6651747e18429dbe/15" \
  --payload public.nq \
  --expected-root 0x...
```

Inspect live on-chain state:

```bash
node packages/cli/dist/index.js inspect-ual \
  "did:dkg:base:84532/0x5ea07ffddc58dd261102746e6651747e18429dbe/15" \
  --rpc https://sepolia.base.org
```

Every command supports `--json` with the stable `dkg-verify/v1` verdict shape. `dkg-verify pack create` writes a `pack.zip` from a UAL, payload, and verified or caller-supplied root.

### Try the web app

```bash
pnpm dev:demo
```

Open the printed localhost URL, click **Load sample pack**, and press
**Verify pack**. With the default Base Sepolia RPC it returns
`verified_on_chain`; clear the RPC field and it returns
`pack_consistent_offline`. The page performs zero file uploads.

There is also a `<verify-proof>` component test page at `/component.html` after
starting the demo.

![Demo verifying a real Base Sepolia Knowledge Asset on-chain](docs/media/demo-verified.png)

Chrome and Firefox are both smoke-tested, including the UAL + payload mode,
the `<verify-proof>` component, and a 390 px mobile layout. axe-core reports no
serious or critical WCAG 2 A/AA violations. The optional browser runs use
`pnpm smoke:firefox`, `pnpm smoke:a11y`, and `pnpm smoke:c2pa`; if Playwright is
installed globally, set `PLAYWRIGHT_MODULE` to its path.

### Phase 0 reproducibility commands

```bash
pnpm golden:generate      # regenerate test vectors from pinned DKG code
pnpm phase0:spike         # browser bundle-size / libp2p leakage spike
pnpm real:kas             # reproduce real Labstrail KAs from their public pages
pnpm verify:live          # verify all real fixtures against Base Sepolia
```

---

## Roadmap

- **Phase 0** — protocol audit, golden vectors, browser bundling spike, real KA reproductions. **Complete.**
- **Phase 1** — `@opendkg/evidence-core` + `dkg-verify` CLI. **Exit gate closed: live 5/5 KAs, 24+ tamper variants, ZIP guards, ABI/deployment parity, JSON Schema.**
- **Phase 2** — zero-install web app + `<verify-proof>` Web Component. **Implemented; Firefox, UAL + payload, mobile, history, accessibility (`axe-core`), and zero-upload audited. Static deployment guide ready.**
- **Phase 3** — optional C2PA content-credentials viewer and local PDF/file fingerprint matching. **File fingerprint core, CLI, and demo tab; C2PA viewer with optional official trust-list evaluation. Custom anchors and TSA trust remain.**

The architecture is deliberately protocol-adapter shaped: DKG V10 is the first complete adapter. Additional evidence formats are out of scope until the DKG MVP ships cleanly.

---

## License

Apache-2.0. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
