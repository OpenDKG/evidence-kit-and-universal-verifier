# `dkg-verify` CLI

Scriptable verification of DKG V10 Knowledge Assets. Every command supports
`--json` with the `dkg-verify/v1` verdict shape.

## Commands

```bash
dkg-verify inspect-ual <ual> [--rpc URL] [--json]

dkg-verify verify-ual <ual> --payload public.nq \
  (--rpc URL | --expected-root 0x...) \
  [--private-roots roots.json] [--state-index N] [--json]

dkg-verify verify-pack pack.zip [--rpc URL] [--state-index N] [--json]

dkg-verify fingerprint <ual> --file <file> --payload public.nq \
  (--rpc URL | --expected-root 0x...) \
  [--private-roots roots.json] [--state-index N] [--json]

dkg-verify pack create <out.zip> --ual <ual> --payload public.nq \
  (--rpc URL | --expected-root 0x...) \
  [--expected-leaf-count N] [--private-roots roots.json] \
  [--has-private] [--state-index N] [--json]
```

`pack create` writes an unsigned `pack.zip` and records the manifest. With
`--rpc` it reads the root and leaf count from chain; offline creation requires
both `--expected-root` and `--expected-leaf-count`.

`fingerprint` hashes a local file with SHA-256, verifies the KA, and searches the
verified payload for the digest in hex, `sha256:hex`, base64, base64url,
`sha256:base64`, `sha256:base64url`, or SRI form. It reports "fingerprint literal
found", never "file is authentic".

`verify-ual` refuses to run without `--rpc` or `--expected-root` (exit code `2`).
`verify-pack` without `--rpc` returns `pack_consistent_offline`, never
`verified_on_chain`.

## Example

```bash
dkg-verify verify-pack apps/demo/public/fixtures/labstrail-ka-58.pack.zip \
  --rpc https://sepolia.base.org \
  --json
```

## Exit codes

- `0` — verified / consistent / matching;
- `1` — mismatch, unavailable data, unsupported version, or invalid UAL;
- `2` — usage error.

## License

Apache-2.0.
