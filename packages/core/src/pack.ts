import { sha256 } from "@noble/hashes/sha2.js";
import { Inflate, strToU8, zipSync } from "fflate";
import { bytesToHex, hexToBytes32 } from "./dkg/hash.js";
import type { PackContents, PackManifest } from "./types.js";

export const PACK_LIMITS = Object.freeze({
  maxEntries: 20,
  maxTotalUncompressedBytes: 25 * 1024 * 1024,
  maxNameBytes: 255,
  maxPrivateRoots: 10_000,
});

const REQUIRED_ENTRIES = new Set(["manifest.json", "public.nq"]);
const OPTIONAL_ENTRIES = new Set(["private_roots.json", "receipt.json", "README.txt"]);
const KNOWN_ENTRIES = new Set([...REQUIRED_ENTRIES, ...OPTIONAL_ENTRIES]);

export type PackErrorCode =
  | "InvalidZip"
  | "UnsupportedZip"
  | "ZipLimitExceeded"
  | "UnsafeZipEntry"
  | "DuplicateZipEntry"
  | "UnexpectedPackEntry"
  | "MissingPackEntry"
  | "InvalidManifest"
  | "InvalidPrivateRoots"
  | "InvalidReceipt"
  | "PayloadHashMismatch";

export class PackError extends Error {
  readonly code: PackErrorCode;

  constructor(code: PackErrorCode, message: string) {
    super(message);
    this.name = "PackError";
    this.code = code;
  }
}

interface ZipEntry {
  name: string;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/**
 * Read and validate a `pack.zip`.
 *
 * The ZIP central directory is inspected before any decompression so that
 * path traversal, symlinks, duplicate names, encryption, ZIP64, and declared
 * size limits fail closed.
 */
export function readPack(zipBytes: Uint8Array): PackContents {
  const files = readZipEntries(zipBytes);

  for (const name of REQUIRED_ENTRIES) {
    if (!files.has(name)) {
      throw new PackError("MissingPackEntry", `pack.zip is missing required entry ${name}`);
    }
  }

  for (const name of files.keys()) {
    if (!KNOWN_ENTRIES.has(name)) {
      throw new PackError("UnexpectedPackEntry", `pack.zip contains unexpected entry ${name}`);
    }
  }

  const manifestBytes = files.get("manifest.json") as Uint8Array;
  const publicBytes = files.get("public.nq") as Uint8Array;

  const manifest = parseManifest(decodeUtf8(manifestBytes, "manifest.json"));
  const publicNq = decodeUtf8(publicBytes, "public.nq");

  const actualSha256 = bytesToHex(sha256(publicBytes));
  const payloadHashOk = actualSha256.toLowerCase() === manifest.payload_sha256.toLowerCase();
  if (!payloadHashOk) {
    throw new PackError(
      "PayloadHashMismatch",
      `public.nq SHA-256 ${actualSha256} does not match manifest payload_sha256 ${manifest.payload_sha256}`,
    );
  }

  const privateRoots = files.has("private_roots.json")
    ? parsePrivateRoots(decodeUtf8(files.get("private_roots.json") as Uint8Array, "private_roots.json"))
    : [];

  const receipt = files.has("receipt.json")
    ? parseJson(decodeUtf8(files.get("receipt.json") as Uint8Array, "receipt.json"), "receipt.json")
    : null;

  const readme = files.has("README.txt")
    ? decodeUtf8(files.get("README.txt") as Uint8Array, "README.txt")
    : null;

  return {
    manifest,
    publicNq,
    privateRoots,
    receipt,
    readme,
    payloadHashOk,
    payloadSha256: actualSha256,
  };
}

export function parseManifest(text: string): PackManifest {
  const value = parseJson(text, "manifest.json");
  if (!isRecord(value)) {
    throw new PackError("InvalidManifest", "manifest.json must be a JSON object");
  }

  if (value.schema !== "dkg-verify-pack/v1") {
    throw new PackError("InvalidManifest", "manifest.json schema must be dkg-verify-pack/v1");
  }

  const ual = requireString(value, "ual");
  const chain = requireString(value, "chain");
  const stateIndex = requireSafeInteger(value, "state_index", 0);
  const expectedRoot = requireRoot(value, "expected_root");
  const expectedLeafCount = requireSafeInteger(value, "expected_leaf_count", 0);
  const hasPrivate = requireBoolean(value, "has_private");
  const payloadSha256 = requireRoot(value, "payload_sha256");
  const createdAt = requireString(value, "created_at");
  const toolVersion = requireString(value, "tool_version");

  const manifest: PackManifest = {
    schema: "dkg-verify-pack/v1",
    ual,
    chain,
    state_index: stateIndex,
    expected_root: expectedRoot,
    expected_leaf_count: expectedLeafCount,
    has_private: hasPrivate,
    payload_sha256: payloadSha256,
    created_at: createdAt,
    tool_version: toolVersion,
  };

  if (value.ka_id !== undefined) {
    const kaId = requireString(value, "ka_id");
    if (!/^(0|[1-9][0-9]*)$/.test(kaId)) {
      throw new PackError("InvalidManifest", "manifest.ka_id must be a canonical decimal string");
    }
    manifest.ka_id = kaId;
  }

  return manifest;
}

function parsePrivateRoots(text: string): string[] {
  const value = parseJson(text, "private_roots.json");
  if (!Array.isArray(value)) {
    throw new PackError("InvalidPrivateRoots", "private_roots.json must be a JSON array");
  }
  if (value.length > PACK_LIMITS.maxPrivateRoots) {
    throw new PackError("InvalidPrivateRoots", "private_roots.json contains too many entries");
  }
  return value.map((entry, index) => {
    if (typeof entry !== "string") {
      throw new PackError("InvalidPrivateRoots", `private_roots[${index}] must be a hex string`);
    }
    try {
      hexToBytes32(entry);
    } catch {
      throw new PackError(
        "InvalidPrivateRoots",
        `private_roots[${index}] must be a 0x-prefixed 32-byte hex string`,
      );
    }
    return entry;
  });
}

function readZipEntries(zipBytes: Uint8Array): Map<string, Uint8Array> {
  if (!(zipBytes instanceof Uint8Array) || zipBytes.length < 22) {
    throw new PackError("InvalidZip", "pack.zip is too short to be a ZIP archive");
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEocd(view);
  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdStartDisk = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirectorySize = view.getUint32(eocdOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(eocdOffset + 16, true);

  if (diskNumber !== 0 || cdStartDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new PackError("UnsupportedZip", "multi-disk ZIP archives are not supported");
  }
  if (totalEntries === 0xffff || centralDirectorySize === 0xffffffff || centralDirectoryOffset === 0xffffffff) {
    throw new PackError("UnsupportedZip", "ZIP64 archives are not supported");
  }
  if (totalEntries > PACK_LIMITS.maxEntries) {
    throw new PackError(
      "ZipLimitExceeded",
      `pack.zip has ${totalEntries} entries; the limit is ${PACK_LIMITS.maxEntries}`,
    );
  }
  if (centralDirectoryOffset + centralDirectorySize > zipBytes.length) {
    throw new PackError("InvalidZip", "ZIP central directory is out of range");
  }

  const entries: ZipEntry[] = [];
  const seenNames = new Set<string>();
  let totalUncompressed = 0;
  let offset = centralDirectoryOffset;

  for (let index = 0; index < totalEntries; index++) {
    if (offset + 46 > zipBytes.length || view.getUint32(offset, true) !== 0x02014b50) {
      throw new PackError("InvalidZip", "ZIP central directory entry is malformed");
    }

    const versionMadeBy = view.getUint16(offset + 4, true);
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc32 = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const externalAttributes = view.getUint32(offset + 38, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new PackError("UnsupportedZip", "ZIP64 entries are not supported");
    }
    if (flags & 0x1) {
      throw new PackError("UnsupportedZip", "encrypted ZIP entries are not supported");
    }

    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd + extraLength + commentLength > zipBytes.length) {
      throw new PackError("InvalidZip", "ZIP entry metadata is out of range");
    }

    const name = decodeUtf8(zipBytes.subarray(nameStart, nameEnd), "ZIP entry name");
    const isSymlink = (versionMadeBy >> 8) === 3 && ((externalAttributes >>> 16) & 0xf000) === 0xa000;

    if (isSymlink) {
      throw new PackError("UnsafeZipEntry", `pack.zip contains symlink ${name}`);
    }
    if (name.endsWith("/")) {
      throw new PackError("UnsafeZipEntry", `pack.zip entries must be flat files, found directory ${name}`);
    }
    validateEntryName(name);
    if (seenNames.has(name)) {
      throw new PackError("DuplicateZipEntry", `pack.zip contains duplicate entry ${name}`);
    }
    seenNames.add(name);
    if (method !== 0 && method !== 8) {
      throw new PackError("UnsupportedZip", `ZIP compression method ${method} is not supported`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > PACK_LIMITS.maxTotalUncompressedBytes) {
      throw new PackError(
        "ZipLimitExceeded",
        `pack.zip exceeds the ${PACK_LIMITS.maxTotalUncompressedBytes} byte decompressed limit`,
      );
    }
    entries.push({ name, method, crc32, compressedSize, uncompressedSize, localHeaderOffset });

    offset = nameEnd + extraLength + commentLength;
  }

  if (offset !== centralDirectoryOffset + centralDirectorySize) {
    throw new PackError("InvalidZip", "ZIP central directory size does not match its entries");
  }

  const files = new Map<string, Uint8Array>();
  let actualTotalUncompressed = 0;
  for (const entry of entries) {
    const remainingBudget = PACK_LIMITS.maxTotalUncompressedBytes - actualTotalUncompressed;
    const data = readZipEntryData(zipBytes, view, entry, remainingBudget);
    actualTotalUncompressed += data.length;
    files.set(entry.name, data);
  }
  return files;
}

function findEocd(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= minimum; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === view.byteLength) {
        return offset;
      }
    }
  }
  throw new PackError("InvalidZip", "ZIP end-of-central-directory record was not found");
}

function readZipEntryData(
  zipBytes: Uint8Array,
  view: DataView,
  entry: ZipEntry,
  remainingBudget: number,
): Uint8Array {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > zipBytes.length || view.getUint32(offset, true) !== 0x04034b50) {
    throw new PackError("InvalidZip", `ZIP local header is invalid for ${entry.name}`);
  }

  const localFlags = view.getUint16(offset + 6, true);
  if (localFlags & 0x1) {
    throw new PackError("UnsupportedZip", `encrypted ZIP entry ${entry.name} is not supported`);
  }
  const localMethod = view.getUint16(offset + 8, true);
  if (localMethod !== entry.method) {
    throw new PackError("InvalidZip", `ZIP local and central compression methods differ for ${entry.name}`);
  }

  const localNameLength = view.getUint16(offset + 26, true);
  const localExtraLength = view.getUint16(offset + 28, true);
  const dataStart = offset + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zipBytes.length) {
    throw new PackError("InvalidZip", `ZIP data is out of range for ${entry.name}`);
  }

  const localName = decodeUtf8(
    zipBytes.subarray(offset + 30, offset + 30 + localNameLength),
    "ZIP local entry name",
  );
  if (localName !== entry.name) {
    throw new PackError("InvalidZip", `ZIP local and central names differ for ${entry.name}`);
  }

  const compressed = zipBytes.subarray(dataStart, dataEnd);
  let output: Uint8Array;
  if (entry.method === 0) {
    if (compressed.length !== entry.uncompressedSize) {
      throw new PackError("InvalidZip", `ZIP stored size mismatch for ${entry.name}`);
    }
    if (compressed.length > remainingBudget) {
      throw new PackError(
        "ZipLimitExceeded",
        `pack.zip exceeds the ${PACK_LIMITS.maxTotalUncompressedBytes} byte decompressed limit`,
      );
    }
    output = compressed.slice();
  } else {
    const maxBytes = Math.min(entry.uncompressedSize, remainingBudget);
    output = inflateBounded(compressed, maxBytes, entry.name);
    if (output.length !== entry.uncompressedSize) {
      throw new PackError("InvalidZip", `ZIP inflated size mismatch for ${entry.name}`);
    }
  }

  const actualCrc = crc32Bytes(output);
  if (actualCrc !== entry.crc32) {
    throw new PackError("InvalidZip", `ZIP CRC-32 mismatch for ${entry.name}`);
  }
  return output;
}

function inflateBounded(compressed: Uint8Array, maxBytes: number, entryName: string): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let exceeded = false;
  const inflater = new Inflate((chunk) => {
    total += chunk.length;
    if (total > maxBytes) {
      exceeded = true;
      throw new PackError(
        "ZipLimitExceeded",
        `ZIP entry ${entryName} exceeds declared or maximum decompressed size`,
      );
    }
    chunks.push(chunk.slice());
  });

  try {
    const step = 64 * 1024;
    if (compressed.length === 0) {
      inflater.push(compressed, true);
    } else {
      for (let pos = 0; pos < compressed.length; pos += step) {
        const end = Math.min(pos + step, compressed.length);
        inflater.push(compressed.subarray(pos, end), end === compressed.length);
      }
    }
  } catch (cause) {
    if (cause instanceof PackError) throw cause;
    if (exceeded) {
      throw new PackError(
        "ZipLimitExceeded",
        `ZIP entry ${entryName} exceeds declared or maximum decompressed size`,
      );
    }
    throw new PackError(
      "InvalidZip",
      `ZIP inflate failed for ${entryName}: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }

  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (CRC32_TABLE[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validateEntryName(name: string): void {
  if (name.length === 0 || name.length > PACK_LIMITS.maxNameBytes) {
    throw new PackError("UnsafeZipEntry", "ZIP entry name has an invalid length");
  }
  if (name.includes("\\") || name.includes("\u0000")) {
    throw new PackError("UnsafeZipEntry", `ZIP entry name contains a forbidden character: ${name}`);
  }
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) {
    throw new PackError("UnsafeZipEntry", `ZIP entry name is absolute: ${name}`);
  }
  const segments = name.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new PackError("UnsafeZipEntry", `ZIP entry name is not a clean relative path: ${name}`);
  }
  // pack.zip is flat; nested paths are not part of the format.
  if (segments.length !== 1) {
    throw new PackError("UnsafeZipEntry", `pack.zip entries must be flat, found ${name}`);
  }
}

function decodeUtf8(bytes: Uint8Array, label: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new PackError("InvalidZip", `${label} is not valid UTF-8`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const code: PackErrorCode =
      label === "manifest.json"
        ? "InvalidManifest"
        : label === "private_roots.json"
          ? "InvalidPrivateRoots"
          : label === "receipt.json"
            ? "InvalidReceipt"
            : "InvalidZip";
    throw new PackError(code, `${label} is not valid JSON`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== "string" || field.length === 0) {
    throw new PackError("InvalidManifest", `manifest.${key} must be a non-empty string`);
  }
  return field;
}

function requireBoolean(value: Record<string, unknown>, key: string): boolean {
  const field = value[key];
  if (typeof field !== "boolean") {
    throw new PackError("InvalidManifest", `manifest.${key} must be a boolean`);
  }
  return field;
}

function requireSafeInteger(
  value: Record<string, unknown>,
  key: string,
  minimum: number,
): number {
  const field = value[key];
  if (typeof field !== "number" || !Number.isSafeInteger(field) || field < minimum) {
    throw new PackError(
      "InvalidManifest",
      `manifest.${key} must be a safe integer greater than or equal to ${minimum}`,
    );
  }
  return field;
}

function requireRoot(value: Record<string, unknown>, key: string): string {
  const field = requireString(value, key);
  try {
    hexToBytes32(field);
  } catch {
    throw new PackError("InvalidManifest", `manifest.${key} must be a 0x-prefixed 32-byte hex string`);
  }
  return field.toLowerCase();
}

export function createPackManifest(input: Omit<PackManifest, "schema">): PackManifest {
  return { schema: "dkg-verify-pack/v1", ...input };
}

export interface CreatePackInput {
  manifest: Omit<PackManifest, "schema" | "payload_sha256"> & {
    schema?: "dkg-verify-pack/v1";
    payload_sha256?: string;
  };
  publicNq: string;
  privateRoots?: readonly string[];
  receipt?: unknown;
  readme?: string;
}

/**
 * Build a `pack.zip` from an unsigned manifest, a public payload, and optional
 * private roots. The payload SHA-256 is computed from the raw UTF-8 bytes.
 */
export function createPackZip(input: CreatePackInput): Uint8Array {
  const publicBytes = new TextEncoder().encode(input.publicNq);
  const payloadSha256 = bytesToHex(sha256(publicBytes));
  if (
    input.manifest.payload_sha256 &&
    input.manifest.payload_sha256.toLowerCase() !== payloadSha256
  ) {
    throw new PackError(
      "PayloadHashMismatch",
      `manifest payload_sha256 ${input.manifest.payload_sha256} does not match public.nq ${payloadSha256}`,
    );
  }

  const manifest: PackManifest = {
    schema: "dkg-verify-pack/v1",
    ...input.manifest,
    payload_sha256: payloadSha256,
  };
  parseManifest(JSON.stringify(manifest));

  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(`${JSON.stringify(manifest, null, 2)}\n`),
    "public.nq": publicBytes,
  };

  if (input.privateRoots && input.privateRoots.length > 0) {
    if (input.privateRoots.length > PACK_LIMITS.maxPrivateRoots) {
      throw new PackError("InvalidPrivateRoots", "too many private roots");
    }
    for (const root of input.privateRoots) {
      try {
        hexToBytes32(root);
      } catch {
        throw new PackError(
          "InvalidPrivateRoots",
          `private root ${root} must be a 0x-prefixed 32-byte hex string`,
        );
      }
    }
    files["private_roots.json"] = strToU8(`${JSON.stringify(input.privateRoots, null, 2)}\n`);
  }

  if (input.receipt !== undefined) {
    files["receipt.json"] = strToU8(`${JSON.stringify(input.receipt, null, 2)}\n`);
  }
  if (input.readme !== undefined) {
    files["README.txt"] = strToU8(input.readme);
  }

  let totalBytes = 0;
  for (const data of Object.values(files)) {
    totalBytes += data.length;
  }
  if (totalBytes > PACK_LIMITS.maxTotalUncompressedBytes) {
    throw new PackError(
      "ZipLimitExceeded",
      `pack.zip exceeds the ${PACK_LIMITS.maxTotalUncompressedBytes} byte decompressed limit`,
    );
  }

  return zipSync(files);
}
