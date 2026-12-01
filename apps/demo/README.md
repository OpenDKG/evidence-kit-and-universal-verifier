# Evidence Kit demo

A zero-backend static verifier for DKG V10 Knowledge Assets.

## Run

```bash
pnpm --filter @opendkg/evidence-demo dev
```

Open the printed localhost URL.

## What it does

- **Evidence pack** — drag a `pack.zip`, choose an RPC (or leave it empty for an
  offline consistency check), and verify. File bytes never leave the browser.
- **UAL + payload** — paste a UAL, choose a public N-Quads payload, optionally a
  private-roots JSON file, and run a live on-chain check.

The sample pack in `public/fixtures/labstrail-ka-58.pack.zip` is a real Base
Sepolia Knowledge Asset published by LabsTrail. Loading it and pressing
**Verify pack** with the default Base Sepolia RPC should produce
`verified_on_chain`.

## Deploy

The app is a static Vite build:

```bash
pnpm --filter @opendkg/evidence-demo build
```

Deploy `apps/demo/dist` to GitHub Pages, Cloudflare Pages, or any static host.
The Vite base is `./`, so it works from a subdirectory. RPC endpoints and any
cross-origin pack URLs must send CORS headers.

## Trust boundary

The UI uses the same verdict engine as the CLI. Green is reserved for a live
`DKGKnowledgeAssets` match. Offline packs return `pack_consistent_offline`, never
`verified_on_chain`.
