import { describe, expect, it } from "vitest";
import { MAX_KA_NUMBER, UalError, parseUal } from "../src/ual.js";

const AUTHOR = "0x1111111111111111111111111111111111111111";
const STORAGE = "0x2b2e1bcb7c52a1587264e01f6b53782d791e6fa0";

describe("parseUal", () => {
  it("parses a rootless UAL and packs the author into kaId", () => {
    const identity = parseUal(`did:dkg:base:84532/${AUTHOR}/7`);
    expect(identity.mode).toBe("rootless");
    expect(identity.chainId).toBe("base:84532");
    expect(identity.locator).toBe(AUTHOR);
    expect(identity.kaNumber).toBe(7n);
    expect(identity.kaId).toBe((BigInt(AUTHOR) << 96n) | 7n);
    expect(identity.legacyAmbiguous).toBe(false);
    expect(identity.candidates).toHaveLength(1);
  });

  it("marks a storage-contract locator with a nonzero number as ambiguous", () => {
    const identity = parseUal(`did:dkg:base:84532/${STORAGE}/7`);
    expect(identity.mode).toBe("legacy");
    expect(identity.kaId).toBe(7n);
    expect(identity.legacyAmbiguous).toBe(true);
    expect(identity.candidates).toHaveLength(2);
    expect(identity.candidates[0]).toEqual({ mode: "legacy", kaId: 7n, kaNumber: null });
    expect(identity.candidates[1]?.mode).toBe("rootless");
    expect(identity.candidates[1]?.kaId).toBe((BigInt(STORAGE) << 96n) | 7n);
  });

  it("treats number zero on a storage locator as rootless", () => {
    const identity = parseUal(`did:dkg:base:84532/${STORAGE}/0`);
    expect(identity.mode).toBe("rootless");
    expect(identity.kaNumber).toBe(0n);
    expect(identity.legacyAmbiguous).toBe(false);
  });

  it("rejects the zero address as a rootless author", () => {
    expect(() => parseUal("did:dkg:base:84532/0x0000000000000000000000000000000000000000/1"))
      .toThrowError(UalError);
  });

  it("rejects unsupported chains", () => {
    expect(() => parseUal(`did:dkg:unknown:1/${AUTHOR}/1`)).toThrowError(/Unsupported UAL chain/);
  });

  it("rejects leading-zero aliases", () => {
    expect(() => parseUal(`did:dkg:base:84532/${AUTHOR}/01`)).toThrowError(UalError);
    try {
      parseUal(`did:dkg:base:84532/${AUTHOR}/01`);
    } catch (error) {
      expect((error as UalError).code).toBe("InvalidUalFormat");
    }
  });

  it("rejects a rootless number above the uint96 field", () => {
    expect(() => parseUal(`did:dkg:base:84532/${AUTHOR}/${MAX_KA_NUMBER + 1n}`))
      .toThrowError(/uint96/);
  });

  it("allows a uint256 legacy id on a storage locator", () => {
    const identity = parseUal(`did:dkg:base:84532/${STORAGE}/${(1n << 200n).toString()}`);
    expect(identity.mode).toBe("legacy");
    expect(identity.legacyAmbiguous).toBe(false);
    expect(identity.kaId).toBe(1n << 200n);
  });

  it("rejects a rootless number above uint256", () => {
    expect(() => parseUal(`did:dkg:base:84532/${AUTHOR}/${1n << 256n}`))
      .toThrowError(/uint256/);
  });
});
