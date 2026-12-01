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
| CLI vs component parity | Same verdict on the same sample pack; automated test still open |
| Firefox | Not tested |
| Accessibility audit | Not done |
| Static deployment | Not done |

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

## Open Phase 2 gates

1. Test Firefox.
2. Automate CLI vs `<verify-proof>` verdict parity.
3. Test the UAL + payload mode and private-roots input in a browser.
4. Add a historical state selector and session cache to the demo.
5. Accessibility and mobile review.
6. Deploy the static app.
