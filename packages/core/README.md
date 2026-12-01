# `@opendkg/evidence-core`

Pure TypeScript verification engine for **DKG V10 Knowledge Assets**. Runs in
browsers, Node.js, and desktop applications. No `libp2p`, no DKG node, no
filesystem dependency in the browser path.

## What it does

Given a UAL, a public N-Quads payload, and optionally private sub-roots, it:

1. parses the payload and preserves literal lexical forms;
2. canonicalizes objects with the pinned `@origintrail-official/dkg-core@10.1.3`
   `term-canon` implementation;
3. skolemizes blank nodes with RDFC-1.0 over the complete partition;
4. computes the V10 keccak256 Merkle tree and the structured public/private root;
5. compares the result with a live `DKGKnowledgeAssets` root, an unsigned pack
   manifest, or a caller-supplied root;
6. returns a `dkg-verify/v1` verdict with checks and warnings.

## Install

```bash
pnpm add @opendkg/evidence-core
```

## Verify offline against a known root

```ts
import { verify } from "@opendkg/evidence-core";

const verdict = await verify({
  ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
  publicNq: "<http://example.org/s> <http://example.org/p> \"hello\" .\n",
  expectedRoot: "0x...",
  expectedLeafCount: 1,
});

console.log(verdict.status); // local_root_match_offline
```

## Verify on-chain

```ts
const verdict = await verify({
  ual,
  publicNq,
  rpcUrl: "https://sepolia.base.org",
});
```

A live check verifies `eth_chainId`, `DKGKnowledgeAssets.version()` (`10.1.x`),
the selected root, and the leaf count when comparable. Offline checks never
return `verified_on_chain`.

## Read a pack

```ts
import { readPack } from "@opendkg/evidence-core";

const pack = readPack(new Uint8Array(await file.arrayBuffer()));
const verdict = await verify({
  ual: pack.manifest.ual,
  publicNq: pack.publicNq,
  privateRoots: pack.privateRoots,
  manifest: pack.manifest,
  payloadHashOk: pack.payloadHashOk,
});
```

The pack reader enforces entry count, decompressed size, path traversal,
absolute paths, symlinks, duplicate names, encryption, ZIP64, and the
`payload_sha256` check.

## Trust boundary

Integrity and provenance after anchoring are not factual truth. A current
contract read does not prove that historical roots were never rewritten by
`setMerkleRoots` or `popMerkleRoot`. See `docs/TRUST_MODEL.md` in the repository.

## License

Apache-2.0.
