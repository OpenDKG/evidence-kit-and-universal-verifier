import { canonicalBlankNodeIdMap } from "@origintrail-official/dkg-core/dist/crypto/canonicalize.js";
import { assertSafeIri, assertSafeRdfTerm } from "@origintrail-official/dkg-core/dist/sparql-safe.js";
import type { Quad } from "../types.js";

/**
 * Verifier-side port of the full-partition RDFC-1.0 blank-node mapping from
 * OriginTrail/dkg v10.1.3, packages/publisher/src/ka-skolemization.ts
 * (commit 4e3c028abd64dc752a7b2c5dc1d214481d8a375f).
 *
 * The consensus-critical parts — RDFC-1.0 canonical ids, safe IRI/term checks,
 * and the reserved namespace rules — are imported from the pinned package.
 */

export const KNOWLEDGE_ASSET_SKOLEM_PREFIX = "urn:dkg:ka-skolem:";
export const KNOWLEDGE_ASSET_PRIVATE_SKOLEM_PREFIX = `${KNOWLEDGE_ASSET_SKOLEM_PREFIX}private:`;

const CANONICAL_KA_SKOLEM_RE = /^urn:dkg:ka-skolem:(?:private:)?c14n[0-9]+$/;

export class SkolemizationError extends Error {
  readonly code: "MixedSkolemAndBlankNodes" | "ReservedSkolemNamespace" | "RdfcMappingFailed";

  constructor(
    code: "MixedSkolemAndBlankNodes" | "ReservedSkolemNamespace" | "RdfcMappingFailed",
    message: string,
  ) {
    super(message);
    this.name = "SkolemizationError";
    this.code = code;
  }
}

export interface SkolemizeOptions {
  /**
   * Verifier exports from DKG nodes usually contain canonical skolem IRIs and
   * no blank nodes. Accept those terms, but still fail closed on a mix of
   * canonical skolem IRIs and fresh blank nodes.
   */
  allowCanonicalSkolemTerms?: boolean;
}

export interface SkolemizedParts {
  publicQuads: Quad[];
  privateQuads: Quad[];
}

export async function skolemizeKnowledgeAssetParts(
  publicQuads: readonly Quad[],
  privateQuads: readonly Quad[],
  options: SkolemizeOptions = {},
): Promise<SkolemizedParts> {
  const allowCanonical = options.allowCanonicalSkolemTerms === true;
  const publicScan = scanPartition(publicQuads, allowCanonical);
  const privateScan = scanPartition(privateQuads, allowCanonical);

  if (
    (publicScan.blankNodes.size > 0 || privateScan.blankNodes.size > 0) &&
    (publicScan.sawCanonicalSkolemTerm || privateScan.sawCanonicalSkolemTerm)
  ) {
    throw new SkolemizationError(
      "MixedSkolemAndBlankNodes",
      "Knowledge Asset input mixes canonical skolem IRIs with blank nodes; " +
        "a payload must be either fully canonical or fully unlabelled",
    );
  }

  const mapping = new Map<string, string>();
  await assignCanonicalSkolemIds(
    publicQuads,
    publicScan.blankNodes,
    KNOWLEDGE_ASSET_SKOLEM_PREFIX,
    mapping,
  );

  const privateOnlyBlankNodes = new Set(
    [...privateScan.blankNodes].filter((blankNode) => !mapping.has(blankNode)),
  );
  if (privateOnlyBlankNodes.size > 0) {
    const grounded = privateQuads.map((quad) => substituteMappedTerms(quad, mapping));
    await assignCanonicalSkolemIds(
      grounded,
      privateOnlyBlankNodes,
      KNOWLEDGE_ASSET_PRIVATE_SKOLEM_PREFIX,
      mapping,
    );
  }

  return {
    publicQuads: normalizePartition(publicQuads, mapping),
    privateQuads: normalizePartition(privateQuads, mapping),
  };
}

interface PartitionScan {
  blankNodes: Set<string>;
  sawCanonicalSkolemTerm: boolean;
}

function scanPartition(quads: readonly Quad[], allowCanonical: boolean): PartitionScan {
  const blankNodes = new Set<string>();
  let sawCanonicalSkolemTerm = false;

  for (const quad of quads) {
    rejectReservedSkolemTerm(quad.subject, allowCanonical);
    rejectReservedSkolemTerm(quad.predicate, false);
    if (!quad.object.startsWith('"')) rejectReservedSkolemTerm(quad.object, allowCanonical);
    if (quad.graph) rejectReservedSkolemTerm(quad.graph, false);

    if (isBlankNode(quad.subject)) blankNodes.add(quad.subject);
    if (isBlankNode(quad.object)) blankNodes.add(quad.object);

    sawCanonicalSkolemTerm ||= isCanonicalSkolemTerm(quad.subject)
      || (!quad.object.startsWith('"') && isCanonicalSkolemTerm(quad.object));
  }

  return { blankNodes, sawCanonicalSkolemTerm };
}

async function assignCanonicalSkolemIds(
  quads: readonly Quad[],
  blankNodes: ReadonlySet<string>,
  skolemPrefix: string,
  mapping: Map<string, string>,
): Promise<void> {
  if (blankNodes.size === 0) return;

  const nquads = quads.map((quad) => quadToCanonicalizationNQuad(quad)).join("\n");
  const canonicalIds = await canonicalBlankNodeIdMap(`${nquads}\n`);

  for (const blankNode of blankNodes) {
    const canonicalId = canonicalIds.get(blankNode.slice(2));
    if (!canonicalId) {
      throw new SkolemizationError(
        "RdfcMappingFailed",
        `RDFC-1.0 did not assign a canonical identifier to ${blankNode}`,
      );
    }
    mapping.set(blankNode, `${skolemPrefix}${canonicalId}`);
  }
}

function normalizePartition(
  quads: readonly Quad[],
  mapping: ReadonlyMap<string, string>,
): Quad[] {
  const byTriple = new Map<string, Quad>();
  for (const quad of quads) {
    const normalized: Quad = {
      subject: mapping.get(quad.subject) ?? unwrapIri(quad.subject),
      predicate: unwrapIri(quad.predicate),
      object: mapping.get(quad.object) ?? normalizeObject(quad.object),
      graph: "",
    };
    const key = JSON.stringify([normalized.subject, normalized.predicate, normalized.object]);
    byTriple.set(key, normalized);
  }

  return [...byTriple.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([, quad]) => quad);
}

function substituteMappedTerms(quad: Quad, mapping: ReadonlyMap<string, string>): Quad {
  return {
    ...quad,
    subject: mapping.get(quad.subject) ?? quad.subject,
    object: quad.object.startsWith('"')
      ? quad.object
      : mapping.get(quad.object) ?? quad.object,
  };
}

function isCanonicalSkolemTerm(term: string): boolean {
  return CANONICAL_KA_SKOLEM_RE.test(unwrapIri(term));
}

function rejectReservedSkolemTerm(term: string, allowCanonical: boolean): void {
  const bare = unwrapIri(term);
  if (bare.toLowerCase().startsWith(KNOWLEDGE_ASSET_SKOLEM_PREFIX)) {
    if (allowCanonical && CANONICAL_KA_SKOLEM_RE.test(bare)) return;
    throw new SkolemizationError(
      "ReservedSkolemNamespace",
      `RDF term ${term} uses the protocol-reserved KA skolem namespace ${KNOWLEDGE_ASSET_SKOLEM_PREFIX}`,
    );
  }
}

function quadToCanonicalizationNQuad(quad: Quad): string {
  return `${formatResource(quad.subject)} ${formatResource(quad.predicate)} ${formatObject(quad.object)} .`;
}

function formatResource(term: string): string {
  if (isBlankNode(term)) return term;
  const iri = unwrapIri(term);
  assertSafeIri(iri);
  return `<${iri}>`;
}

function formatObject(term: string): string {
  if (term.startsWith('"')) {
    const normalized = normalizeObject(term);
    assertSafeRdfTerm(normalized);
    return normalized;
  }
  return formatResource(term);
}

function normalizeObject(term: string): string {
  if (!term.startsWith('"')) return unwrapIri(term);
  const bareDatatype = term.match(/^("(?:[^"\\]|\\.)*")\^\^(?!<)(.+)$/);
  return bareDatatype
    ? `${bareDatatype[1]}^^<${unwrapIri(bareDatatype[2] as string)}>`
    : term;
}

function unwrapIri(term: string): string {
  return term.startsWith("<") && term.endsWith(">") ? term.slice(1, -1) : term;
}

function isBlankNode(term: string): boolean {
  return term.startsWith("_:");
}
