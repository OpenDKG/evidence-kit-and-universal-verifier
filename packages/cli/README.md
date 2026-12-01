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
```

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
