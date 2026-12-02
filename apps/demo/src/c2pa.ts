import { Context, Reader, createC2pa } from "@contentauth/c2pa-web";
import type { ManifestStore } from "@contentauth/c2pa-web";
import wasmSrc from "@contentauth/c2pa-web/resources/c2pa.wasm?url";

export type C2paInspection =
  | { found: false }
  | { found: true; store: ManifestStore };

export const OFFICIAL_C2PA_TRUST_ANCHORS =
  "https://raw.githubusercontent.com/c2pa-org/conformance-public/c85d394f25f663f1e43a9c3bee422ac988a66b16/trust-list/C2PA-TRUST-LIST.pem";

export interface C2paInspectOptions {
  verifyTrust?: boolean;
  trustAnchorsUrl?: string;
}

let cachedC2paPromise: ReturnType<typeof createC2pa> | null = null;

function getC2pa(): ReturnType<typeof createC2pa> {
  if (!cachedC2paPromise) {
    cachedC2paPromise = createC2pa({ wasmSrc }).catch((error) => {
      cachedC2paPromise = null;
      throw error;
    });
  }
  return cachedC2paPromise;
}

/**
 * Lazy C2PA reader. This module is imported only when the C2PA tab is used, so
 * the WASM SDK never enters the main demo bundle or <verify-proof>.
 *
 * Trust evaluation is opt-in: by default this viewer reports signature validity
 * and the raw validation state, not a configured trust-list decision.
 */
export async function inspectC2pa(
  file: File,
  options: C2paInspectOptions = {},
): Promise<C2paInspection> {
  const c2pa = await getC2pa();
  const context = options.verifyTrust
    ? new Context({
        verify: { verifyTrust: true },
        trust: { trustAnchors: options.trustAnchorsUrl ?? OFFICIAL_C2PA_TRUST_ANCHORS },
      })
    : new Context({ verify: { verifyTrust: false } });
  const reader = await Reader.fromBlob(c2pa, file.type || undefined, file, context);
  if (!reader) return { found: false };
  try {
    return { found: true, store: await reader.manifestStore() };
  } finally {
    await reader.free();
  }
}
