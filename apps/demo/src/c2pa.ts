import { Context, Reader, createC2pa } from "@contentauth/c2pa-web";
import type { ManifestStore } from "@contentauth/c2pa-web";
import wasmSrc from "@contentauth/c2pa-web/resources/c2pa.wasm?url";

export type C2paInspection =
  | { found: false }
  | { found: true; store: ManifestStore };

/**
 * Lazy C2PA reader. This module is imported only when the C2PA tab is used, so
 * the WASM SDK never enters the main demo bundle or <verify-proof>.
 *
 * Trust evaluation is intentionally disabled: this viewer reports signature
 * validity and the raw validation state, not a configured trust-list decision.
 */
export async function inspectC2pa(file: File): Promise<C2paInspection> {
  const c2pa = await createC2pa({ wasmSrc });
  try {
    const context = new Context({ verify: { verifyTrust: false } });
    const reader = await Reader.fromBlob(c2pa, file.type || undefined, file, context);
    if (!reader) return { found: false };
    try {
      return { found: true, store: await reader.manifestStore() };
    } finally {
      await reader.free();
    }
  } finally {
    c2pa.dispose();
  }
}
