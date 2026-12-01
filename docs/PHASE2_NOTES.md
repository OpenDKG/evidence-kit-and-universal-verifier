# Phase 2 browser notes

## Verified so far

| Item | Result |
| :--- | :--- |
| Chrome, localhost HTTP | Pass |
| Demo sample pack, live Base Sepolia | `verified_on_chain` |
| Demo sample pack, empty RPC | `pack_consistent_offline` |
| `<verify-proof>` sample pack, live Base Sepolia | `verified_on_chain` |
| `<verify-proof>` bundle size | 119.9 KB raw / 34.5 KB gzip |
| Demo bundle size | 90.9 KB raw / 29.6 KB gzip |
| Zero-upload network audit | Pass (see below) |
| CLI vs component parity | **Pass** — automated `happy-dom` test compares the full offline verdict |
| Firefox | **Pass** — demo and `<verify-proof>` verified on-chain (screenshot below) |
| Accessibility audit | Not done |
| Static deployment | Not done |
| History selector | Partial — optional `state-index` input; no root dropdown yet |
| Session cache | Not implemented |

## Zero-upload network audit

Environment: local Vite dev server, Chrome, demo page, **Load sample pack** then
**Verify pack** with `https://sepolia.base.org`.

Network requests observed:

- `GET /` and Vite module/style requests;
- `GET /fixtures/labstrail-ka-58.pack.zip`;
- five `POST https://sepolia.base.org/` JSON-RPC requests.

The POST bodies contain only JSON-RPC calls, for example:

```json
{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}
{"jsonrpc":"2.0","id":2,"method":"eth_call","params":[{"to":"0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0","data":"0x54fd4d50"},"latest"]}
```

No request contains `public.nq`, the pack bytes, or any multipart body. The
payload is read with `File.arrayBuffer()`/`readPack` and never uploaded.

## CORS notes

- The demo fetches `pack-url`/`payload-url`/`private-roots-url` from the page's
  origin. Cross-origin URLs must allow CORS.
- RPC endpoints must allow browser `POST` requests from the page origin.
- Base Sepolia's public RPC allows the browser flow used in this audit.

## Firefox smoke test

`pnpm smoke:firefox` drives the running demo in headless Firefox, loads the
sample pack, verifies it on Base Sepolia, and then checks the
`<verify-proof>` page. If Playwright is installed globally, set
`PLAYWRIGHT_MODULE` to its module path.

![Firefox demo verification](media/demo-firefox.png)

## Open Phase 2 gates

1. Test the UAL + payload mode and private-roots input in a browser.
2. Add a historical root dropdown and a short-lived session cache to the demo.
3. Accessibility and mobile review.
4. Deploy the static app.
