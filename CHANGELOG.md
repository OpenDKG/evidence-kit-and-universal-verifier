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
- Phase 2 browser audit: live on-chain and offline modes in Chrome, zero-upload
  network evidence, and `<verify-proof>` bundle under 35 KB gzip.

### Known limits

- Firefox, automated CLI/component parity, accessibility, and static deployment
  are still open Phase 2 items.
- C2PA and PDF/file fingerprint tabs (Phase 3) are not implemented.
- The `@opendkg` npm scope must be confirmed before publishing.
