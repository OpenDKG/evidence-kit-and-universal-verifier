import { sha256 } from "@noble/hashes/sha2.js";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { bytesToHex } from "../src/dkg/hash.js";
import { PackError, createPackZip, readPack } from "../src/pack.js";
import { vectors } from "./helpers/vectors.js";

const publicVector = vectors.roots.find((vector) => vector.name === "public-only")!;
const publicBytes = strToU8(publicVector.nquads);

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schema: "dkg-verify-pack/v1",
    ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
    chain: "base:84532",
    state_index: 0,
    expected_root: publicVector.expected.computedRoot,
    expected_leaf_count: publicVector.expected.leafCount,
    has_private: false,
    payload_sha256: bytesToHex(sha256(publicBytes)),
    created_at: "2026-12-01T00:00:00Z",
    tool_version: "0.1.0",
    ...overrides,
  };
}

function buildPack(extra: Record<string, Uint8Array> = {}, manifestOverrides: Record<string, unknown> = {}) {
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest(manifestOverrides))),
    "public.nq": publicBytes,
    ...extra,
  });
}

function patchCentralName(zip: Uint8Array, from: string, to: string): Uint8Array {
  if (from.length !== to.length) throw new Error("patchCentralName requires equal lengths");
  const copy = zip.slice();
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const eocd = findEocd(view);
  let offset = view.getUint32(eocd + 16, true);
  const total = view.getUint16(eocd + 10, true);
  for (let i = 0; i < total; i++) {
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = new TextDecoder().decode(copy.subarray(offset + 46, offset + 46 + nameLength));
    if (name === from) {
      copy.set(strToU8(to), offset + 46);
      return copy;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`entry ${from} not found`);
}

function patchCentralField(
  zip: Uint8Array,
  name: string,
  field: "versionMadeBy" | "externalAttributes" | "uncompressedSize" | "compressedSize" | "flags",
  value: number,
): Uint8Array {
  const copy = zip.slice();
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const eocd = findEocd(view);
  let offset = view.getUint32(eocd + 16, true);
  const total = view.getUint16(eocd + 10, true);
  for (let i = 0; i < total; i++) {
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const entryName = new TextDecoder().decode(copy.subarray(offset + 46, offset + 46 + nameLength));
    if (entryName === name) {
      if (field === "versionMadeBy") view.setUint16(offset + 4, value, true);
      if (field === "externalAttributes") view.setUint32(offset + 38, value >>> 0, true);
      if (field === "uncompressedSize") view.setUint32(offset + 24, value >>> 0, true);
      if (field === "compressedSize") view.setUint32(offset + 20, value >>> 0, true);
      if (field === "flags") view.setUint16(offset + 8, value, true);
      return copy;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`entry ${name} not found`);
}

function findEocd(view: DataView): number {
  for (let offset = view.byteLength - 22; offset >= 0; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset;
  }
  throw new Error("EOCD not found");
}

describe("readPack", () => {
  it("reads a valid pack and verifies payload_sha256", () => {
    const pack = readPack(buildPack());
    expect(pack.manifest.schema).toBe("dkg-verify-pack/v1");
    expect(pack.manifest.expected_root).toBe(publicVector.expected.computedRoot);
    expect(pack.publicNq).toBe(publicVector.nquads);
    expect(pack.privateRoots).toEqual([]);
    expect(pack.payloadHashOk).toBe(true);
  });

  it("round-trips a pack written by createPackZip", () => {
    const zip = createPackZip({
      manifest: {
        ual: "did:dkg:base:84532/0x1111111111111111111111111111111111111111/1",
        chain: "base:84532",
        state_index: 0,
        expected_root: publicVector.expected.computedRoot,
        expected_leaf_count: publicVector.expected.leafCount,
        has_private: false,
        created_at: "2026-12-01T00:00:00Z",
        tool_version: "0.1.0",
      },
      publicNq: publicVector.nquads,
      readme: "Offline consistency only.\n",
    });
    const pack = readPack(zip);
    expect(pack.publicNq).toBe(publicVector.nquads);
    expect(pack.payloadHashOk).toBe(true);
    expect(pack.readme).toContain("Offline consistency");
  });

  it("reads private roots", () => {
    const pack = readPack(buildPack({
      "private_roots.json": strToU8(JSON.stringify([publicVector.expected.computedRoot])),
    }));
    expect(pack.privateRoots).toEqual([publicVector.expected.computedRoot]);
  });

  it("rejects a payload hash mismatch", () => {
    expect(() => readPack(buildPack({}, {
      payload_sha256: `0x${"00".repeat(32)}`,
    }))).toThrowError(PackError);
  });

  it("rejects unexpected entries", () => {
    expect(() => readPack(buildPack({ "evil.txt": strToU8("x") }))).toThrowError(/unexpected entry/);
  });

  it("rejects a missing manifest", () => {
    expect(() => readPack(zipSync({ "public.nq": publicBytes }))).toThrowError(/missing required entry/);
  });

  it("rejects path traversal", () => {
    expect(() => readPack(zipSync({
      "../evil.txt": strToU8("x"),
      "manifest.json": strToU8(JSON.stringify(manifest())),
      "public.nq": publicBytes,
    }))).toThrowError(/clean relative path/);
  });

  it("rejects absolute paths", () => {
    expect(() => readPack(zipSync({
      "/evil.txt": strToU8("x"),
      "manifest.json": strToU8(JSON.stringify(manifest())),
      "public.nq": publicBytes,
    }))).toThrowError(/absolute/);
  });

  it("rejects duplicate names", () => {
    const pack = buildPack({ "aa.txt": strToU8("a"), "bb.txt": strToU8("b") });
    const patched = patchCentralName(pack, "bb.txt", "aa.txt");
    expect(() => readPack(patched)).toThrowError(/duplicate entry/);
  });

  it("rejects symlinks", () => {
    const pack = buildPack({ "aa.txt": strToU8("a") });
    const patched = patchCentralField(pack, "aa.txt", "versionMadeBy", 3 << 8);
    const linked = patchCentralField(patched, "aa.txt", "externalAttributes", 0xa000 << 16);
    expect(() => readPack(linked)).toThrowError(/symlink/);
  });

  it("rejects an oversized declared entry", () => {
    const pack = buildPack({ "aa.txt": strToU8("a") });
    const oversized = patchCentralField(pack, "aa.txt", "uncompressedSize", 30 * 1024 * 1024);
    expect(() => readPack(oversized)).toThrowError(/decompressed limit/);
  });

  it("rejects an actual compressed bomb", () => {
    const big = "a".repeat(2 * 1024 * 1024);
    const pack = buildPack({ "aa.txt": strToU8(big) });
    const bomb = patchCentralField(pack, "aa.txt", "uncompressedSize", 1024);
    expect(() => readPack(bomb)).toThrowError(PackError);
  });

  it("rejects too many entries", () => {
    const extra = Object.fromEntries(
      Array.from({ length: 19 }, (_, index) => [`x${index}.txt`, strToU8("x")]),
    );
    const pack = buildPack(extra);
    expect(() => readPack(pack)).toThrowError(/entries/);
  });

  it("rejects encrypted entries", () => {
    const pack = buildPack({ "aa.txt": strToU8("a") });
    const encrypted = patchCentralField(pack, "aa.txt", "flags", 1);
    expect(() => readPack(encrypted)).toThrowError(/encrypted/);
  });

  it("rejects ZIP64 entries", () => {
    const pack = buildPack({ "aa.txt": strToU8("a") });
    const zip64 = patchCentralField(pack, "aa.txt", "compressedSize", 0xffffffff);
    expect(() => readPack(zip64)).toThrowError(/ZIP64/);
  });
});
