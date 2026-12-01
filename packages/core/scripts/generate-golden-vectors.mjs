import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
import { canonicalBlankNodeIdMap } from "@origintrail-official/dkg-core/dist/crypto/canonicalize.js";

const PINNED = {
  repository: "https://github.com/OriginTrail/dkg",
  tag: "v10.1.3",
  commit: "4e3c028abd64dc752a7b2c5dc1d214481d8a375f",
  package: "@origintrail-official/dkg-core@10.1.3",
};

const XSD = "http://www.w3.org/2001/XMLSchema#";
const EX = "http://example.org/";

const quad = (subject, predicate, object, graph = "") => ({ subject, predicate, object, graph });
const iri = (path) => `${EX}${path}`;
const literal = (value, datatype, lang) => {
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  if (lang) return `"${escaped}"@${lang}`;
  if (datatype) return `"${escaped}"^^<${datatype}>`;
  return `"${escaped}"`;
};

const hex = (bytes) => `0x${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
const utf8 = (value) => new TextEncoder().encode(value);

function wrapResource(term) {
  if (term.startsWith("_:")) return term;
  return `<${term.startsWith("<") ? term.slice(1, -1) : term}>`;
}

function normalizeObject(term) {
  if (!term.startsWith('"')) return wrapResource(term);
  const match = term.match(/^("(?:[^"\\]|\\.)*")\^\^(?!<)(.+)$/);
  return match ? `${match[1]}^^<${match[2]}>` : term;
}

function toNQuads(quads) {
  if (quads.length === 0) return "";
  return `${quads
    .map((q) => `${wrapResource(q.subject)} ${wrapResource(q.predicate)} ${normalizeObject(q.object)}${q.graph ? ` ${wrapResource(q.graph)}` : ""} .`)
    .join("\n")}\n`;
}

function computeRoots(quads, privateRoots = []) {
  const leaves = quads.map((q) => hashTripleV10(q.subject, q.predicate, q.object));
  const structured = structuredKARootV10(leaves, privateRoots);
  const publicOnly = structuredKARootV10(leaves, []);
  const publicTree = new V10MerkleTree(leaves);
  const publicRoot = leaves.length > 0 ? publicTree.root : SENTINEL_NO_PUBLIC_V10;
  return {
    computedRoot: hex(structured.root),
    publicRoot: hex(publicRoot),
    publicOnlyRoot: hex(publicOnly.root),
    privateDataHash: hex(structured.privateDataHash),
    leafCount: structured.leafCount,
  };
}

function computePrivateRoot(quads) {
  const leaves = quads.map((q) => hashTripleV10(q.subject, q.predicate, q.object));
  return new V10MerkleTree(leaves).root;
}

async function skolemize(publicQuads, privateQuads) {
  const scan = (quads) => {
    const blankNodes = new Set();
    let sawCanonical = false;
    for (const q of quads) {
      if (q.subject.startsWith("_:")) blankNodes.add(q.subject);
      if (q.object.startsWith("_:")) blankNodes.add(q.object);
      if (/^urn:dkg:ka-skolem:(?:private:)?c14n[0-9]+$/.test(q.subject)) sawCanonical = true;
      if (!q.object.startsWith('"') && /^urn:dkg:ka-skolem:(?:private:)?c14n[0-9]+$/.test(q.object)) {
        sawCanonical = true;
      }
    }
    return { blankNodes, sawCanonical };
  };

  const publicScan = scan(publicQuads);
  const privateScan = scan(privateQuads);
  if ((publicScan.blankNodes.size > 0 || privateScan.blankNodes.size > 0) &&
      (publicScan.sawCanonical || privateScan.sawCanonical)) {
    throw new Error("mixed skolem and blank nodes");
  }

  const mapping = new Map();
  async function assign(quads, blankNodes, prefix) {
    if (blankNodes.size === 0) return;
    const nquads = quads
      .map((q) => `${wrapResource(q.subject)} ${wrapResource(q.predicate)} ${normalizeObject(q.object)} .`)
      .join("\n");
    const ids = await canonicalBlankNodeIdMap(`${nquads}\n`);
    for (const blankNode of blankNodes) {
      const id = ids.get(blankNode.slice(2));
      if (!id) throw new Error(`no canonical id for ${blankNode}`);
      mapping.set(blankNode, `${prefix}${id}`);
    }
  }

  await assign(publicQuads, publicScan.blankNodes, "urn:dkg:ka-skolem:");
  const privateOnly = new Set([...privateScan.blankNodes].filter((b) => !mapping.has(b)));
  if (privateOnly.size > 0) {
    const grounded = privateQuads.map((q) => ({
      ...q,
      subject: mapping.get(q.subject) ?? q.subject,
      object: q.object.startsWith('"') ? q.object : mapping.get(q.object) ?? q.object,
    }));
    await assign(grounded, privateOnly, "urn:dkg:ka-skolem:private:");
  }

  const normalize = (quads) => {
    const byTriple = new Map();
    for (const q of quads) {
      const normalized = {
        subject: mapping.get(q.subject) ?? q.subject,
        predicate: q.predicate,
        object: mapping.get(q.object) ?? normalizeObject(q.object),
        graph: "",
      };
      byTriple.set(JSON.stringify([normalized.subject, normalized.predicate, normalized.object]), normalized);
    }
    return [...byTriple.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, q]) => q);
  };

  return {
    publicQuads: normalize(publicQuads),
    privateQuads: normalize(privateQuads),
  };
}

const leaves = [];
function addLeaf(name, subject, predicate, object) {
  const content = tripleContentV10(subject, predicate, object);
  leaves.push({
    name,
    subject,
    predicate,
    object,
    content: new TextDecoder().decode(content),
    leaf: hex(hashTripleV10(subject, predicate, object)),
  });
}

addLeaf("simple-literal", iri("s"), iri("p"), literal("hello"));
addLeaf("xsd-integer", iri("s"), iri("p"), literal("42", `${XSD}integer`));
addLeaf("xsd-decimal", iri("s"), iri("p"), literal("42.0", `${XSD}decimal`));
addLeaf("xsd-boolean", iri("s"), iri("p"), literal("true", `${XSD}boolean`));
addLeaf("xsd-double", iri("s"), iri("p"), literal("1.5E3", `${XSD}double`));
addLeaf("xsd-dateTime", iri("s"), iri("p"), literal("2026-12-01T00:00:00Z", `${XSD}dateTime`));
addLeaf("xsd-duration", iri("s"), iri("p"), literal("P1DT2H", `${XSD}duration`));
addLeaf("language-tag", iri("s"), iri("p"), literal("hello", undefined, "en-US"));
addLeaf("xsd-string-elided", iri("s"), iri("p"), literal("hello", `${XSD}string`));
addLeaf("ill-typed-integer", iri("s"), iri("p"), literal("not-a-number", `${XSD}integer`));
addLeaf("iri-object", iri("s"), iri("p"), iri("o"));

const roots = [];
function addRoot(name, quads, privateRoots = []) {
  roots.push({
    name,
    nquads: toNQuads(quads),
    privateRoots: privateRoots.map(hex),
    expected: computeRoots(quads, privateRoots),
  });
}

addRoot("single-triple", [quad(iri("s"), iri("p"), literal("hello"))]);
addRoot("single-leaf-odd", [quad(iri("s"), iri("p"), literal("only"))]);
addRoot("empty-public", []);

const odd42 = [];
for (let i = 0; i < 42; i++) {
  odd42.push(quad(iri(`item/${i}`), iri("value"), literal(String(i), `${XSD}integer`)));
}
odd42.push(odd42[0], odd42[1], odd42[2]);
addRoot("odd-42-with-duplicates", odd42);

const publicTriples = [
  quad(iri("alice"), iri("name"), literal("Alice")),
  quad(iri("alice"), iri("age"), literal("34", `${XSD}integer`)),
  quad(iri("alice"), iri("knows"), iri("bob")),
];
addRoot("public-only", publicTriples);

const privateContent = [
  quad(iri("alice"), iri("email"), literal("alice@example.org")),
  quad(iri("alice"), iri("phone"), literal("+1-555-0100")),
];
addRoot("public-plus-private-disclosed", publicTriples, [computePrivateRoot(privateContent)]);
addRoot("public-plus-private-withheld", publicTriples, []);
addRoot("private-only", [], [computePrivateRoot(privateContent)]);

const skolemization = [];

async function addSkolemization(name, publicQuads, privateQuads = []) {
  const result = await skolemize(publicQuads, privateQuads);
  skolemization.push({
    name,
    publicNquads: toNQuads(publicQuads),
    privateNquads: toNQuads(privateQuads),
    expectedPublicNquads: toNQuads(result.publicQuads),
    expectedPrivateNquads: toNQuads(result.privateQuads),
    publicRoot: computeRoots(result.publicQuads).computedRoot,
    privateRoot: privateQuads.length > 0 ? hex(computePrivateRoot(result.privateQuads)) : null,
  });
}

await addSkolemization("blank-nodes-public", [
  quad("_:a", iri("p"), "_:b"),
  quad("_:b", iri("p"), literal("x")),
  quad(iri("s"), iri("p"), "_:a"),
  quad("_:a", iri("q"), iri("o")),
]);

await addSkolemization(
  "blank-nodes-shared-private",
  [
    quad("_:shared", iri("p"), literal("public")),
    quad(iri("s"), iri("p"), "_:shared"),
  ],
  [
    quad("_:shared", iri("p"), literal("private")),
    quad("_:privateOnly", iri("p"), literal("secret")),
  ],
);

const invariantBase = [
  quad(iri("a"), iri("p"), literal("one")),
  quad(iri("b"), iri("p"), literal("two")),
  quad(iri("c"), iri("p"), literal("three")),
  quad(iri("d"), iri("p"), literal("four")),
  quad(iri("e"), iri("p"), literal("five")),
].sort((a, b) => (a.subject < b.subject ? 1 : -1));

const invariants = [
  {
    name: "reorder-duplicate-and-graph",
    baseNquads: toNQuads(invariantBase),
    variants: [
      { name: "original", nquads: toNQuads(invariantBase) },
      { name: "reordered", nquads: toNQuads([...invariantBase].reverse()) },
      { name: "duplicated", nquads: toNQuads([...invariantBase, ...invariantBase, invariantBase[0]]) },
      {
        name: "graph-only",
        nquads: toNQuads(invariantBase.map((q) => ({ ...q, graph: "http://example.org/g" }))),
      },
      {
        name: "different-graph",
        nquads: toNQuads(invariantBase.map((q) => ({ ...q, graph: "http://example.org/other" }))),
      },
    ],
    expectedRoot: computeRoots(invariantBase).computedRoot,
  },
];

const tamperBase = [
  quad(iri("a"), iri("p"), literal("one")),
  quad(iri("b"), iri("p"), literal("two")),
  quad(iri("c"), iri("p"), literal("three")),
  quad(iri("d"), iri("p"), literal("four")),
];
const tamperRoot = computeRoots(tamperBase).computedRoot;

const tamper = [
  {
    name: "edit-literal",
    baseNquads: toNQuads(tamperBase),
    variants: [
      {
        name: "edited",
        nquads: toNQuads([
          tamperBase[0],
          quad(iri("b"), iri("p"), literal("two-tampered")),
          ...tamperBase.slice(2),
        ]),
      },
    ],
    expectedRoot: tamperRoot,
  },
  {
    name: "delete-triple",
    baseNquads: toNQuads(tamperBase),
    variants: [{ name: "deleted", nquads: toNQuads(tamperBase.slice(0, -1)) }],
    expectedRoot: tamperRoot,
  },
  {
    name: "add-triple",
    baseNquads: toNQuads(tamperBase),
    variants: [
      {
        name: "added",
        nquads: toNQuads([...tamperBase, quad(iri("e"), iri("p"), literal("five"))]),
      },
    ],
    expectedRoot: tamperRoot,
  },
  {
    name: "tamper-private-root",
    baseNquads: toNQuads(tamperBase),
    basePrivateRoots: [computePrivateRoot(privateContent)],
    variants: [
      {
        name: "changed-private-root",
        nquads: toNQuads(tamperBase),
        privateRoots: [hex(hashTripleV10(iri("evil"), iri("p"), literal("payload")))],
      },
    ],
    expectedRoot: computeRoots(tamperBase, [computePrivateRoot(privateContent)]).computedRoot,
  },
];

const matrixBase = [
  quad(iri("m0"), iri("p"), literal("zero")),
  quad(iri("m1"), iri("p"), literal("one")),
  quad(iri("m2"), iri("p"), literal("two")),
  quad(iri("m3"), iri("p"), literal("three")),
  quad(iri("m4"), iri("p"), literal("four")),
];
const matrixVariants = [];
for (let i = 0; i < matrixBase.length; i++) {
  matrixVariants.push({
    name: `edit-${i}`,
    nquads: toNQuads(matrixBase.map((entry, index) =>
      index === i ? { ...entry, object: literal(`tampered-${i}`) } : entry)),
  });
}
for (let i = 0; i < matrixBase.length; i++) {
  matrixVariants.push({
    name: `delete-${i}`,
    nquads: toNQuads(matrixBase.filter((_, index) => index !== i)),
  });
}
for (let i = 0; i < matrixBase.length; i++) {
  matrixVariants.push({
    name: `add-${i}`,
    nquads: toNQuads([
      ...matrixBase,
      quad(iri(`extra/${i}`), iri("p"), literal(`extra-${i}`)),
    ]),
  });
}
for (let i = 0; i < matrixBase.length; i++) {
  matrixVariants.push({
    name: `change-object-${i}`,
    nquads: toNQuads(matrixBase.map((entry, index) =>
      index === i ? { ...entry, object: iri(`changed/${i}`) } : entry)),
  });
}

tamper.push({
  name: "tamper-matrix",
  baseNquads: toNQuads(matrixBase),
  variants: matrixVariants,
  expectedRoot: computeRoots(matrixBase).computedRoot,
});

const output = {
  pinned: PINNED,
  leaves,
  roots,
  skolemization,
  invariants,
  tamper,
};

const here = dirname(fileURLToPath(import.meta.url));
const outputPath = resolve(here, "../test/vectors/dkg-v10.json");
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(`Wrote ${outputPath}`);
console.log(`  leaves: ${leaves.length}`);
console.log(`  roots: ${roots.length}`);
console.log(`  skolemization: ${skolemization.length}`);
console.log(`  invariants: ${invariants.length}`);
console.log(`  tamper: ${tamper.length}`);
