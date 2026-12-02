import { describe, expect, it } from "vitest";
import {
  digestCandidates,
  findDigestLiterals,
  normalizeDigestHex,
  sha256Hex,
} from "../src/digest.js";
import type { Quad } from "../src/types.js";

const HELLO_DIGEST = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
const HELLO_BASE64 = "LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ=";
const HELLO_BASE64URL = "LPJNul-wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ";

const quad = (object: string): Quad => ({
  subject: "urn:test:file",
  predicate: "https://schema.org/sha256",
  object,
  graph: "",
});

describe("digest fingerprint", () => {
  it("computes the SHA-256 of raw bytes", () => {
    expect(sha256Hex(new TextEncoder().encode("hello"))).toBe(`0x${HELLO_DIGEST}`);
  });

  it("normalizes 0x and sha256: forms", () => {
    expect(normalizeDigestHex(`0x${HELLO_DIGEST}`)).toBe(HELLO_DIGEST);
    expect(normalizeDigestHex(`sha256:${HELLO_DIGEST}`)).toBe(HELLO_DIGEST);
    expect(() => normalizeDigestHex("not-a-digest")).toThrowError(/SHA-256/);
  });

  it("offers the documented literal formats", () => {
    const candidates = digestCandidates(HELLO_DIGEST);
    expect(candidates).toContainEqual({ format: "hex", value: HELLO_DIGEST });
    expect(candidates).toContainEqual({ format: "sha256-hex", value: `sha256:${HELLO_DIGEST}` });
    expect(candidates).toContainEqual({ format: "base64", value: HELLO_BASE64 });
    expect(candidates).toContainEqual({ format: "base64url", value: HELLO_BASE64URL });
  });

  it("finds a digest in hex, 0x-hex, sha256:hex, base64, base64url, and W3C SRI literals", () => {
    for (const literal of [
      HELLO_DIGEST,
      `0x${HELLO_DIGEST}`,
      `sha256:${HELLO_DIGEST}`,
      HELLO_BASE64,
      HELLO_BASE64URL,
      `sha256-${HELLO_BASE64}`,
      `sha256-${HELLO_BASE64URL}`,
    ]) {
      const result = findDigestLiterals([quad(`"${literal}"`)], HELLO_DIGEST);
      expect(result.matches, literal).toHaveLength(1);
    }
  });

  it("does not match an IRI object or a different digest", () => {
    expect(findDigestLiterals([quad(`<https://example.org/${HELLO_DIGEST}>`)], HELLO_DIGEST).matches)
      .toHaveLength(0);
    expect(findDigestLiterals([quad(`"${"00".repeat(32)}"`)], HELLO_DIGEST).matches)
      .toHaveLength(0);
  });

  it("matches hex case-insensitively but keeps base64 case-sensitive", () => {
    expect(findDigestLiterals([quad(`"${HELLO_DIGEST.toUpperCase()}"`)], HELLO_DIGEST).matches)
      .toHaveLength(1);
    expect(findDigestLiterals([quad(`"${HELLO_BASE64.toLowerCase()}"`)], HELLO_DIGEST).matches)
      .toHaveLength(0);
  });
});
