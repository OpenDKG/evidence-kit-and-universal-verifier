import { canonicalBlankNodeIdMap } from "@origintrail-official/dkg-core/dist/crypto/canonicalize.js";
import {
  V10MerkleTree,
  computeRoots,
  hashTripleV10,
  structuredKARootV10,
} from "../src/dkg/hash.js";
import { skolemizeKnowledgeAssetParts } from "../src/dkg/skolemize.js";
import { parseNQuads } from "../src/parse.js";
import { readPack } from "../src/pack.js";

/**
 * Phase 0 browser bundling spike.
 *
 * This file intentionally imports the consensus-critical surface plus the pack
 * reader so the spike measures the same code a `<verify-proof>` component would
 * ship. It is not part of the published package.
 */
export {
  V10MerkleTree,
  canonicalBlankNodeIdMap,
  computeRoots,
  hashTripleV10,
  parseNQuads,
  readPack,
  skolemizeKnowledgeAssetParts,
  structuredKARootV10,
};
