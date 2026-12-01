# Phase 3 notes

Phase 3 is optional and is being built only after the Phase 1–2 verifier surface
was stable. The first increment is a **file fingerprint**, not C2PA.

## Implemented

### Core API

`@opendkg/evidence-core` exports:

- `sha256Hex(bytes)` — SHA-256 of raw bytes, `0x`-prefixed;
- `normalizeDigestHex(value)` — accepts hex, `0x`-hex, and `sha256:hex`;
- `digestCandidates(digest)` — hex, `sha256:hex`, base64, base64url,
  `sha256:base64`, `sha256:base64url`, and `sha256-<base64url>` SRI forms;
- `findDigestLiterals(quads, digest)` — searches object literals only and
  returns every match with its format.

Tests: `packages/core/test/digest.test.ts`.

### CLI

```bash
dkg-verify fingerprint <ual> --file <file> --payload public.nq \
  --rpc https://sepolia.base.org --json
```

- Computes the file digest locally.
- Verifies the KA on-chain (or offline with `--expected-root`).
- Searches the verified payload literals.
- Exit `0` only when the KA is verified and at least one literal matches.
- Offline searches are explicitly labelled as not on-chain.

### Demo tab

The demo has a **File fingerprint** tab. It hashes the selected file locally,
verifies the KA on-chain, and searches the payload. The Firefox smoke test
reaches this tab with the real LabsTrail KA `/58` and an unrelated file, and
confirms the honest negative result: *No digest literal in the verified KA*.
The positive match path is covered by the core and CLI tests.

## Trust boundary

The command reports:

> Fingerprint literal found in the verified KA payload.

It never reports "file is authentic". A matching digest means the digest appears
in a payload whose commitment was verified; it does not prove the file is the
only file with that digest, that the publisher was honest, or that the statement
was true before anchoring.

There is no reverse lookup: the UAL and payload must be supplied explicitly.

## Not implemented yet

- C2PA Content Credentials viewer (`@contentauth/c2pa-web`), trust-list status,
  and OCSP/CRL disclosure.
- Searching a KA fetched from a DKG node; the current input is an explicit
  payload or pack.
- Any blockchain indexing or "drop a PDF and find its UAL" flow.
