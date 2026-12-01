# Third-party notices

This project is Apache-2.0 licensed. It depends on and, in a few small places,
ports logic from the following Apache-2.0 projects.

## OriginTrail DKG

- Source: https://github.com/OriginTrail/dkg
- Pinned release: `v10.1.3`
- Pinned commit: `4e3c028abd64dc752a7b2c5dc1d214481d8a375f`
- License: Apache-2.0

Ported or adapted with attribution:

- `packages/core/src/dkg/skolemize.ts` — verifier-side port of the full-partition
  RDFC-1.0 blank-node mapping from `packages/publisher/src/ka-skolemization.ts`.
- `packages/core/src/parse.ts` — strict N-Quads parser derived from the
  publisher's `parseSimpleNQuads` in `packages/publisher/src/publish-handler.ts`.

The canonical hashing and Merkle primitives are imported directly from
`@origintrail-official/dkg-core@10.1.3` rather than reimplemented.

## rdf-canonize

- Source: https://github.com/digitalbazaar/rdf-canonize
- License: BSD-3-Clause
- Used transitively by `@origintrail-official/dkg-core` for RDFC-1.0.

## @noble/hashes

- Source: https://github.com/paulmillr/noble-hashes
- License: MIT
- Used for keccak256 and SHA-256.

## fflate

- Source: https://github.com/101arrowz/fflate
- License: MIT
- Used for ZIP decompression in the pack reader.

## @contentauth/c2pa-web

- Source: https://github.com/contentauth/c2pa-js
- License: MIT
- Used only by the demo's lazy-loaded C2PA tab. It is not part of
  `@opendkg/evidence-core` or `<verify-proof>`. The SDK ships a WASM binary that
  is served as a separate asset.

