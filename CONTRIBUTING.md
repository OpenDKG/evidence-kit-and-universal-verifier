# Contributing

This repository verifies cryptographic commitments. A change that is merely
"probably correct" is not acceptable at the consensus boundary.

## Ground rules

1. Read the pinned upstream code, not just documentation. Every protocol claim
   must cite a file, line, and commit in `docs/PROTOCOL_NOTES.md`.
2. Do not reimplement `term-canon.ts`. Use the pinned
   `@origintrail-official/dkg-core@10.1.3` implementation.
3. Do not run RDFC-1.0 triple-by-triple. It runs over a complete public or
   private partition.
4. Do not use RFC 6962, SHA-256, or Rust `rdf-canon` for DKG Merkle roots.
   SHA-256 is only used for `pack.zip` payload integrity and Phase 3 file
   fingerprints.
5. Fail closed. When the input is ambiguous, return an error or an explicit
   non-green status; never guess.
6. Offline verification never returns `verified_on_chain`.
7. Add a golden vector or fixture for every protocol-visible change.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## Commit style

Use short imperative subjects. Keep protocol changes in their own commits and
explain the upstream evidence in the body.

## Security

Do not open a public issue for a vulnerability. See `SECURITY.md`.
