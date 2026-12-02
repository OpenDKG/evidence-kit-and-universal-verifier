import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "./dkg/hash.js";
import type { Quad } from "./types.js";

export type DigestFormat =
  | "hex"
  | "0x-hex"
  | "sha256-hex"
  | "base64"
  | "base64url"
  | "sha256-base64"
  | "sha256-base64url"
  | "sha256-sri"
  | "sha256-sri-url";

export interface DigestCandidate {
  format: DigestFormat;
  value: string;
}

export interface DigestMatch extends DigestCandidate {
  subject: string;
  predicate: string;
  object: string;
}

export interface DigestSearchResult {
  digest_hex: string;
  candidates: DigestCandidate[];
  matches: DigestMatch[];
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export function digestCandidates(rawDigest: string): DigestCandidate[] {
  const hex = normalizeDigestHex(rawDigest);
  const bytes = hexToBytes(hex);
  const base64 = bytesToBase64(bytes);
  const base64url = base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return [
    { format: "hex", value: hex },
    { format: "0x-hex", value: `0x${hex}` },
    { format: "sha256-hex", value: `sha256:${hex}` },
    { format: "base64", value: base64 },
    { format: "base64url", value: base64url },
    { format: "sha256-base64", value: `sha256:${base64}` },
    { format: "sha256-base64url", value: `sha256:${base64url}` },
    { format: "sha256-sri", value: `sha256-${base64}` },
    { format: "sha256-sri-url", value: `sha256-${base64url}` },
  ];
}

/**
 * Find a SHA-256 digest in the object literals of a verified KA payload.
 *
 * This never asserts that a file is authentic. It only reports that a literal
 * carrying the digest appears in the verified payload.
 */
export function findDigestLiterals(
  quads: readonly Quad[],
  rawDigest: string,
): DigestSearchResult {
  const digestHex = normalizeDigestHex(rawDigest);
  const candidates = digestCandidates(digestHex);
  const hexCandidates = new Map<string, DigestFormat>(
    candidates
      .filter((candidate) => candidate.format === "hex" || candidate.format === "0x-hex" || candidate.format === "sha256-hex")
      .map((candidate) => [candidate.value.toLowerCase(), candidate.format]),
  );
  const exactCandidates = new Map(
    candidates
      .filter((candidate) => candidate.format !== "hex" && candidate.format !== "0x-hex" && candidate.format !== "sha256-hex")
      .map((candidate) => [candidate.value, candidate.format]),
  );

  const matches: DigestMatch[] = [];
  for (const quad of quads) {
    const literal = literalValue(quad.object);
    if (literal === null) continue;

    const lower = literal.toLowerCase();
    const format = hexCandidates.get(lower) ?? exactCandidates.get(literal);
    if (!format) continue;

    matches.push({
      format,
      value: literal,
      subject: quad.subject,
      predicate: quad.predicate,
      object: quad.object,
    });
  }

  return { digest_hex: digestHex, candidates, matches };
}

export function normalizeDigestHex(rawDigest: string): string {
  const value = rawDigest.trim().toLowerCase().replace(/^sha256:/, "").replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error("digest must be a 32-byte SHA-256 value in hex, 0x-hex, or sha256:hex form");
  }
  return value;
}

function literalValue(object: string): string | null {
  if (!object.startsWith('"')) return null;
  const match = /^"((?:[^"\\]|\\.)*)"/.exec(object);
  return match?.[1] ?? null;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(32);
  for (let index = 0; index < 32; index++) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] as number;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const chunk = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    output += BASE64_ALPHABET[(chunk >> 18) & 63];
    output += BASE64_ALPHABET[(chunk >> 12) & 63];
    output += second === undefined ? "=" : BASE64_ALPHABET[(chunk >> 6) & 63];
    output += third === undefined ? "=" : BASE64_ALPHABET[chunk & 63];
  }
  return output;
}
