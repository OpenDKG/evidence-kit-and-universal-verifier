# `<verify-proof>`

Embeddable Web Component for proving that an RDF payload matches a DKG V10
Knowledge Asset commitment.

## Install

```bash
pnpm add @opendkg/verify-proof
```

```html
<script type="module" src="/node_modules/@opendkg/verify-proof/dist/verify-proof.js"></script>

<verify-proof
  pack-url="./pack.zip"
  rpc="https://sepolia.base.org"
></verify-proof>
```

Or with a payload URL:

```html
<verify-proof
  ual="did:dkg:base:84532/0x5ea07ffddc58dd261102746e6651747e18429dbe/15"
  payload-url="./public.nq"
  rpc="https://sepolia.base.org"
></verify-proof>
```

## Attributes

| Attribute | Required | Meaning |
| :--- | :--- | :--- |
| `pack-url` | one of | URL of a `pack.zip` |
| `ual` | one of | Knowledge Asset UAL |
| `payload-url` | with `ual` | URL of the public N-Quads payload |
| `rpc` | for on-chain | EVM JSON-RPC endpoint |
| `state-index` | no | Historical root index (default: latest) |
| `private-roots-url` | no | JSON array of private 32-byte sub-roots |

A bare `ual` + `rpc` is rejected: it is not content verification. Offline pack
verification returns `pack_consistent_offline`, never `verified_on_chain`.

## Events

- `verify-result` — `CustomEvent` whose `detail` is the `dkg-verify/v1` verdict.
- `verify-error` — `CustomEvent` whose `detail` is the thrown error.

## CORS

`pack-url`, `payload-url`, and `private-roots-url` must be fetchable from the
page origin. RPC endpoints must allow browser CORS. The component never uploads
file bytes; it only fetches the URLs you provide and sends `kaId` reads to the
RPC.

## Size

The built component bundles the core engine and is expected to stay well under
the 200 KB gzip target. See the repository's Phase 0 browser bundle spike.
