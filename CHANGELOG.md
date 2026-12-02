# Changelog

## 0.1.0 — 2026-12-01

### Added

- `@opendkg/evidence-core`: strict UAL parsing, pinned chain config, V10 leaf
  hashing, structured Merkle roots, full-partition RDFC-1.0 skolemization,
  `pack.zip` reader/writer with ZIP guards, `DKGKnowledgeAssets` RPC client, and
  the `dkg-verify/v1` verdict engine with JSON Schema.
- `dkg-verify` CLI: `inspect-ual`, `verify-ual`, `verify-pack`, `--json`, and
  stable exit codes.
- `@opendkg/verify-proof`: `<verify-proof>` Web Component for pack and
  UAL + payload modes.
- Zero-upload static demo app with evidence-pack and UAL + payload modes.
- Phase 0 artifacts: pinned upstream audit, golden vectors, browser bundle spike,
  five real Base Sepolia KA fixtures, and live verification of all five.
- Phase 1 hardening: CLI integration tests, RPC failure coverage, real ZIP bomb
  and ZIP64 rejection, ABI/deployment parity checks, and 24+ tamper variants.
- Phase 2 browser audit: live on-chain and offline modes in Chrome and Firefox,
  UAL + payload mode, a 390 px mobile layout, a root-history selector,
  zero-upload network evidence, automated CLI/component parity, and
  `<verify-proof>` under 35 KB gzip.
- Phase 3 start: local SHA-256 file fingerprints, digest literal search in
  verified KA payloads, the `dkg-verify fingerprint` CLI command, a
  **File fingerprint** tab in the demo, and a lazy-loaded **C2PA** viewer with
  signature/signer/action reporting. C2PA trust evaluation is opt-in against
  the official C2PA trust list and reports untrusted signers explicitly.

### Known limits

- Static deployment and a short-lived RPC session cache are still open Phase 2
  items.
- Automated axe-core checks pass with zero serious/critical WCAG 2 A/AA
  violations, but a manual accessibility review is still advisable.
- C2PA and PDF/file fingerprint tabs (Phase 3) are not implemented.
- The `@opendkg` npm scope must be confirmed before publishing.
