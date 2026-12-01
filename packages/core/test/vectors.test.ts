import { describe, expect, it } from "vitest";
import { computeRoots, hashTripleV10, tripleContentV10 } from "../src/dkg/hash.js";
import { skolemizeKnowledgeAssetParts } from "../src/dkg/skolemize.js";
import { parseNQuads } from "../src/parse.js";
import { toNQuads, vectors } from "./helpers/vectors.js";

describe("pinned DKG V10 golden vectors", () => {
  it("records the exact pinned upstream", () => {
    expect(vectors.pinned.tag).toBe("v10.1.3");
    expect(vectors.pinned.commit).toBe("4e3c028abd64dc752a7b2c5dc1d214481d8a375f");
    expect(vectors.pinned.package).toBe("@origintrail-official/dkg-core@10.1.3");
  });

  describe("leaf normalization", () => {
    for (const leaf of vectors.leaves) {
      it(leaf.name, () => {
        const object = leaf.object.startsWith('"') ? leaf.object : `<${leaf.object}>`;
        const parsed = parseNQuads(
          `<${leaf.subject}> <${leaf.predicate}> ${object} .\n`,
        );
        expect(parsed).toHaveLength(1);
        const quad = parsed[0]!;
        expect(quad.subject).toBe(leaf.subject);
        expect(quad.predicate).toBe(leaf.predicate);
        expect(quad.object).toBe(leaf.object);

        expect(new TextDecoder().decode(
          tripleContentV10(quad.subject, quad.predicate, quad.object),
        )).toBe(leaf.content);
        expect(
          `0x${Array.from(hashTripleV10(quad.subject, quad.predicate, quad.object))
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("")}`,
        ).toBe(leaf.leaf);
      });
    }
  });

  describe("structured roots", () => {
    for (const vector of vectors.roots) {
      it(vector.name, async () => {
        const parsed = parseNQuads(vector.nquads);
        const skolemized = await skolemizeKnowledgeAssetParts(parsed, [], {
          allowCanonicalSkolemTerms: true,
        });
        const computed = computeRoots(skolemized.publicQuads, vector.privateRoots);

        expect(computed.computedRoot).toBe(vector.expected.computedRoot);
        expect(computed.publicRoot).toBe(vector.expected.publicRoot);
        expect(computed.publicOnlyRoot).toBe(vector.expected.publicOnlyRoot);
        expect(computed.privateDataHash).toBe(vector.expected.privateDataHash);
        expect(computed.leafCount).toBe(vector.expected.leafCount);
      });
    }
  });

  describe("full-partition skolemization", () => {
    for (const vector of vectors.skolemization) {
      it(vector.name, async () => {
        const publicQuads = parseNQuads(vector.publicNquads);
        const privateQuads = parseNQuads(vector.privateNquads);
        const result = await skolemizeKnowledgeAssetParts(publicQuads, privateQuads, {
          allowCanonicalSkolemTerms: true,
        });

        expect(toNQuads(result.publicQuads)).toBe(vector.expectedPublicNquads);
        expect(toNQuads(result.privateQuads)).toBe(vector.expectedPrivateNquads);
        expect(computeRoots(result.publicQuads).computedRoot).toBe(vector.publicRoot);
        if (vector.privateRoot !== null) {
          expect(computeRoots(result.privateQuads).publicRoot).toBe(vector.privateRoot);
        }
      });
    }
  });

  describe("order and duplicate invariants", () => {
    for (const invariant of vectors.invariants) {
      it(invariant.name, async () => {
        for (const variant of invariant.variants) {
          const parsed = parseNQuads(variant.nquads);
          const skolemized = await skolemizeKnowledgeAssetParts(parsed, [], {
            allowCanonicalSkolemTerms: true,
          });
          expect(computeRoots(skolemized.publicQuads).computedRoot).toBe(
            invariant.expectedRoot,
          );
        }
      });
    }
  });

  describe("tamper detection", () => {
    it("breaks the root when one literal character changes", async () => {
      const base = vectors.roots.find((vector) => vector.name === "public-only");
      expect(base).toBeDefined();
      expect(base?.nquads).toContain("Alice");
      const tampered = base?.nquads.replace("Alice", "Alicf") ?? "";
      const parsed = parseNQuads(tampered);
      const skolemized = await skolemizeKnowledgeAssetParts(parsed, [], {
        allowCanonicalSkolemTerms: true,
      });
      expect(computeRoots(skolemized.publicQuads).computedRoot).not.toBe(
        base?.expected.computedRoot,
      );
    });

    it("has at least 20 tamper variants", () => {
      const total = vectors.tamper.reduce((sum, group) => sum + group.variants.length, 0);
      expect(total).toBeGreaterThanOrEqual(20);
    });

    for (const tamper of vectors.tamper) {
      it(tamper.name, async () => {
        for (const variant of tamper.variants) {
          const parsed = parseNQuads(variant.nquads);
          const skolemized = await skolemizeKnowledgeAssetParts(parsed, [], {
            allowCanonicalSkolemTerms: true,
          });
          const privateRoots = variant.privateRoots ?? tamper.basePrivateRoots ?? [];
          const computed = computeRoots(skolemized.publicQuads, privateRoots);
          expect(computed.computedRoot).not.toBe(tamper.expectedRoot);
        }
      });
    }
  });
});
