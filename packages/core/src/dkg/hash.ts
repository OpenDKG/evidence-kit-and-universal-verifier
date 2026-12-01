import {
  SENTINEL_NO_PRIVATE_V10,
  SENTINEL_NO_PUBLIC_V10,
  V10MerkleTree,
  structuredKARootV10,
} from "@origintrail-official/dkg-core/dist/crypto/v10-merkle.js";
import {
  hashTripleV10,
  tripleContentV10,
} from "@origintrail-official/dkg-core/dist/crypto/canonicalize.js";
import type { Quad } from "../types.js";

export {
  SENTINEL_NO_PRIVATE_V10,
  SENTINEL_NO_PUBLIC_V10,
  V10MerkleTree,
  hashTripleV10,
  structuredKARootV10,
  tripleContentV10,
};

export class InvalidRootError extends Error {
  constructor(value: string, message: string) {
    super(`Invalid 32-byte root ${value}: ${message}`);
    this.name = "InvalidRootError";
  }
}

export interface ComputedRoots {
  computedRoot: string;
  publicRoot: string;
  privateDataHash: string;
  publicOnlyRoot: string;
  leafCount: number;
  privateLeafCount: number;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "0x";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function hexToBytes(value: string): Uint8Array {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]*$/.test(value)) {
    throw new InvalidRootError(value, "expected a 0x-prefixed hex string");
  }
  if (value.length % 2 !== 0) {
    throw new InvalidRootError(value, "hex string has an odd length");
  }
  const bytes = new Uint8Array((value.length - 2) / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(value.slice(2 + i * 2, 2 + i * 2 + 2), 16);
  }
  return bytes;
}

export function hexToBytes32(value: string): Uint8Array {
  const bytes = hexToBytes(value);
  if (bytes.length !== 32) {
    throw new InvalidRootError(value, `expected 32 bytes, found ${bytes.length}`);
  }
  return bytes;
}

export function normalizeRoot(value: string): string {
  return bytesToHex(hexToBytes32(value));
}

export function rootsEqual(left: string, right: string): boolean {
  return normalizeRoot(left) === normalizeRoot(right);
}

export function computeRoots(
  publicQuads: readonly Quad[],
  privateRoots: readonly string[] = [],
): ComputedRoots {
  const leaves = publicQuads.map((quad) => hashTripleV10(quad.subject, quad.predicate, quad.object));
  const privateRootBytes = privateRoots.map(hexToBytes32);

  const structured = structuredKARootV10(leaves, privateRootBytes);
  const publicOnly = structuredKARootV10(leaves, []);
  const publicTree = new V10MerkleTree(leaves);

  const publicRoot = leaves.length > 0
    ? bytesToHex(publicTree.root)
    : bytesToHex(SENTINEL_NO_PUBLIC_V10);

  return {
    computedRoot: bytesToHex(structured.root),
    publicRoot,
    privateDataHash: bytesToHex(structured.privateDataHash),
    publicOnlyRoot: bytesToHex(publicOnly.root),
    leafCount: structured.leafCount,
    privateLeafCount: privateRootBytes.length > 0
      ? new V10MerkleTree(privateRootBytes).leafCount
      : 0,
  };
}
