# Evidence Kit & Universal Verifier 0.1.0-alpha.1

Source preview of an independent, zero-node verifier for DKG V10 Knowledge
Assets. The npm packages are **not published yet**; this is a GitHub source
pre-release.

## Highlights

- **Phase 0 closed** against `OriginTrail/dkg` tag `v10.1.3`, commit
  `4e3c028abd64dc752a7b2c5dc1d214481d8a375f`.
- **Five real Base Sepolia KAs** reproduced exactly and verified live against
  `DKGKnowledgeAssets` (root and leaf count).
- **`@opendkg/evidence-core`**: UAL parsing, pinned chain config, V10 hashing,
  full-partition RDFC-1.0 skolemization, ZIP pack reader/writer, RPC client, and
  `dkg-verify/v1` verdicts with JSON Schema.
- **`dkg-verify` CLI**: `inspect-ual`, `verify-ual`, `verify-pack`,
  `fingerprint`, and `pack create`.
- **`<verify-proof>` Web Component**: 34.5 KB gzip, pack and UAL + payload modes.
- **Zero-upload demo**: evidence pack, UAL + payload, root history, file
  fingerprint, and lazy-loaded C2PA viewer.
- **Phase 1 gate**: 24+ tamper variants, real ZIP bomb/ZIP64/encryption tests,
  RPC failure tests, ABI/deployment parity, npm pack contents gate.
- **Browser audit**: Chrome and Firefox, 390 px mobile layout, axe-core zero
  serious/critical WCAG 2 A/AA violations, zero-upload network evidence.

## Verification run

- Core: 103 tests
- CLI: 12 tests
- Web component: 3 tests
- Live Base Sepolia: 5/5 real KAs
- CI: build, typecheck, tests, package contents, bundle spike, golden vectors

## Known limits

- npm publication and a release tag for the packages are not done.
- The demo is not deployed to a public static host.
- C2PA trust-list evaluation is disabled; the viewer reports signature validity
  and signer data, not a trusted-signer decision.
- A manual accessibility review beyond the automated axe-core pass is pending.
- C2PA validation can trigger OCSP/CRL network requests.
- The verifier proves payload-to-commitment integrity and provenance after
  anchoring; it does not prove factual truth or publisher honesty.
- Current contract reads do not prove historical roots were never rewritten by
  `setMerkleRoots` / `popMerkleRoot`.

## Documentation

- `README.md`
- `docs/PROTOCOL_NOTES.md`
- `docs/TRUST_MODEL.md`
- `docs/PHASE2_NOTES.md`
- `docs/PHASE3_NOTES.md`
- `docs/DEPLOY.md`
- `docs/RELEASE.md`
