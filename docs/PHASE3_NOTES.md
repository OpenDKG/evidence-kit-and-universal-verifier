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

### Pack writer

`dkg-verify pack create` builds an unsigned `pack.zip` from a UAL, a public
payload, and either a live on-chain root or an offline root plus leaf count. The
CLI integration test creates a pack and immediately verifies it offline.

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

### C2PA viewer

The demo has a **C2PA** tab that lazy-loads `@contentauth/c2pa-web@0.17.2` and its
WASM binary. It never enters the main demo bundle or `<verify-proof>`.

The viewer reports:

- whether a manifest is present;
- the validation state (`Valid`, `Trusted`, `Invalid`);
- signer common name / issuer, algorithm, certificate serial;
- manifest title, format, claim generator, ingredient and action counts;
- `c2pa.actions` entries, including AI digital-source types;
- validation statuses with explanations;
- the raw manifest store.

Trust evaluation is opt-in. By default the UI says *signature valid; trust list
not configured*. When the checkbox is enabled, the viewer fetches the official
C2PA trust list
(`c2pa-org/conformance-public/trust-list/C2PA-TRUST-LIST.pem`) and reports an
explicit signer decision. It discloses that C2PA validation may trigger OCSP/CRL
network requests.

The smoke test uses
`https://reconize.me/corpus/files/untrusted-photo.jpg` (a public C2PA corpus
file signed by a certificate that is not on the C2PA trust list) and confirms:

- without trust evaluation: `Valid`, *trust list not configured*;
- with trust evaluation: `Valid`, *signer not in the configured trust list*, and
  the `signingCredential.untrusted` validation code.

![C2PA viewer](media/demo-c2pa.png)

![C2PA trust evaluation](media/demo-c2pa-trust.png)

## Not implemented yet

- Custom trust anchors or the C2PA timestamp-authority trust list.
- Searching a KA fetched from a DKG node; the current input is an explicit
  payload or pack.
- Any blockchain indexing or "drop a PDF and find its UAL" flow.
