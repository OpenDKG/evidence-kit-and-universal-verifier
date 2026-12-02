import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readPack, verify } from "@opendkg/evidence-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VerifyProofElement } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const packPath = resolve(here, "../../../apps/demo/public/fixtures/labstrail-ka-58.pack.zip");
const packBytes = new Uint8Array(readFileSync(packPath));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("<verify-proof> parity", () => {
  it("returns the same offline verdict as the core engine", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(packBytes, { status: 200 })));

    const element = new VerifyProofElement();
    element.setAttribute("pack-url", "https://example.test/pack.zip");
    const componentVerdict = await element.verify();

    const pack = readPack(packBytes);
    const coreVerdict = await verify({
      ual: pack.manifest.ual,
      publicNq: pack.publicNq,
      privateRoots: pack.privateRoots,
      manifest: pack.manifest,
      payloadHashOk: pack.payloadHashOk,
      payloadSource: "pack",
      payloadPath: "public.nq",
      hasPrivate: pack.manifest.has_private,
      ...(pack.manifest.ka_id ? { kaId: pack.manifest.ka_id } : {}),
    });

    expect(componentVerdict).not.toBeNull();
    expect(componentVerdict?.status).toBe(coreVerdict.status);
    expect(componentVerdict?.verification_mode).toBe(coreVerdict.verification_mode);
    expect(componentVerdict?.computed_root).toBe(coreVerdict.computed_root);
    expect(componentVerdict?.expected_root).toBe(coreVerdict.expected_root);
    expect(componentVerdict?.computed_leaf_count).toBe(coreVerdict.computed_leaf_count);
    expect(componentVerdict?.expected_leaf_count).toBe(coreVerdict.expected_leaf_count);
    expect(componentVerdict?.checks.merkle_root).toEqual(coreVerdict.checks.merkle_root);
    expect(componentVerdict?.warnings).toEqual(coreVerdict.warnings);
  });

  it("fails closed for a bare ual", async () => {
    const element = new VerifyProofElement();
    element.setAttribute("ual", "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1");
    element.setAttribute("rpc", "https://sepolia.base.org");

    const verdict = await element.verify();
    expect(verdict).toBeNull();
    expect(element.shadowRoot?.textContent).toContain("payload-url");
  });

  it("fails closed when pack ual and ual attribute conflict", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(packBytes, { status: 200 })));

    const element = new VerifyProofElement();
    element.setAttribute("pack-url", "https://example.test/pack.zip");
    element.setAttribute("ual", "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1");

    const verdict = await element.verify();
    expect(verdict).toBeNull();
    expect(element.shadowRoot?.textContent).toContain("does not match");
  });

  it("fails closed when state-index conflicts with manifest.state_index", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(packBytes, { status: 200 })));

    const element = new VerifyProofElement();
    element.setAttribute("pack-url", "https://example.test/pack.zip");
    element.setAttribute("state-index", "99");

    const errors: unknown[] = [];
    element.addEventListener("verify-error", (event) => errors.push((event as CustomEvent).detail));

    const verdict = await element.verify();
    expect(verdict).toBeNull();
    expect(element.shadowRoot?.textContent).toContain("conflicts with manifest.state_index");
    expect(errors).toHaveLength(1);
  });

  it("rejects non-http(s) URL protocols and HTTP error responses", async () => {
    const element = new VerifyProofElement();
    element.setAttribute("pack-url", "javascript:alert(1)");
    expect(await element.verify()).toBeNull();
    expect(element.shadowRoot?.textContent).toContain("Unsupported URL protocol");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    element.setAttribute("pack-url", "https://example.test/missing.zip");
    expect(await element.verify()).toBeNull();
    expect(element.shadowRoot?.textContent).toContain("HTTP 404");
  });

  it("emits verify-result and renders aria-live status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(packBytes, { status: 200 })));

    const element = new VerifyProofElement();
    element.setAttribute("pack-url", "https://example.test/pack.zip");

    const results: unknown[] = [];
    element.addEventListener("verify-result", (event) => results.push((event as CustomEvent).detail));

    const verdict = await element.verify();
    expect(verdict?.status).toBe("pack_consistent_offline");
    expect(results).toHaveLength(1);
    expect(element.shadowRoot?.querySelector('[aria-live="polite"]')).not.toBeNull();
  });
});
