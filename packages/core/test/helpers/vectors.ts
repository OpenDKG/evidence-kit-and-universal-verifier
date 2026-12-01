import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Quad } from "../../src/types.js";

const here = dirname(fileURLToPath(import.meta.url));

export interface VectorLeaf {
  name: string;
  subject: string;
  predicate: string;
  object: string;
  content: string;
  leaf: string;
}

export interface VectorRoot {
  name: string;
  nquads: string;
  privateRoots: string[];
  expected: {
    computedRoot: string;
    publicRoot: string;
    publicOnlyRoot: string;
    privateDataHash: string;
    leafCount: number;
  };
}

export interface VectorSkolemization {
  name: string;
  publicNquads: string;
  privateNquads: string;
  expectedPublicNquads: string;
  expectedPrivateNquads: string;
  publicRoot: string;
  privateRoot: string | null;
}

export interface VectorInvariant {
  name: string;
  baseNquads: string;
  variants: Array<{ name: string; nquads: string }>;
  expectedRoot: string;
}

export interface VectorTamper {
  name: string;
  baseNquads: string;
  basePrivateRoots?: string[];
  variants: Array<{ name: string; nquads: string; privateRoots?: string[] }>;
  expectedRoot: string;
}

export interface Vectors {
  pinned: {
    repository: string;
    tag: string;
    commit: string;
    package: string;
  };
  leaves: VectorLeaf[];
  roots: VectorRoot[];
  skolemization: VectorSkolemization[];
  invariants: VectorInvariant[];
  tamper: VectorTamper[];
}

export const vectors = JSON.parse(
  readFileSync(resolve(here, "../vectors/dkg-v10.json"), "utf8"),
) as Vectors;

export function toNQuads(quads: readonly Quad[]): string {
  if (quads.length === 0) return "";
  return `${quads
    .map((quad) => {
      const subject = wrap(quad.subject);
      const predicate = wrap(quad.predicate);
      const object = quad.object.startsWith('"') ? quad.object : wrap(quad.object);
      const graph = quad.graph ? ` ${wrap(quad.graph)}` : "";
      return `${subject} ${predicate} ${object}${graph} .`;
    })
    .join("\n")}\n`;
}

function wrap(term: string): string {
  if (term.startsWith("_:") || term.startsWith("<")) return term;
  return `<${term}>`;
}
