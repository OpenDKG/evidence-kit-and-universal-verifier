# Deploying the demo

The demo is a static Vite build with no backend and no upload endpoint.

## Build

```bash
pnpm install
pnpm build
```

Output: `apps/demo/dist/`.

The Vite `base` is `./`, so the build works from a subdirectory as well as from
a domain root.

## Cloudflare Pages / Netlify / Vercel

Use these settings:

| Setting | Value |
| :--- | :--- |
| Build command | `pnpm build` |
| Output directory | `apps/demo/dist` |
| Node version | 22 |

No environment variables are required. The RPC endpoint is entered in the UI
and defaults to `https://sepolia.base.org`.

## GitHub Pages

Enable Pages for the repository, then publish `apps/demo/dist`. GitHub Pages on
a private repository depends on the organization's plan. The build uses relative
asset paths, so a project subpath works.

## CORS

- RPC endpoints must allow browser `POST` requests from the deployment origin.
- `pack-url`, `payload-url`, and `private-roots-url` must allow `GET` from the
  deployment origin.
- HTTPS (or `localhost`) is required for Web Crypto SHA-256, C2PA WASM, and ES module loading (opening `dist/index.html` directly over `file://` is blocked by browser CORS on `<script type="module">`; serve `apps/demo/dist` via any static HTTP server or GitHub Pages).

## Trust boundary

Deployment does not change the verifier's claims. The browser still performs
zero payload uploads; it only reads the URLs the user supplies and sends
`kaId`-scoped JSON-RPC requests to the selected RPC.
