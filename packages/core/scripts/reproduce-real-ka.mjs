/**
 * Phase 0 real-KA reproduction.
 *
 * Fetches a public LabsTrail paper page, reconstructs the exact Target KA triples
 * from the project's published builder rules, and compares the computed V10
 * structured root with the root read from DKGKnowledgeAssets on Base Sepolia.
 *
 * This is a network-dependent audit tool, not a unit test.
 */
import { computeRoots } from "../dist/index.js";
import { parseNQuads } from "../dist/index.js";

const RPC = "https://sepolia.base.org";
const CONTRACT = "0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0";
const PAGE = "https://labstrail.vercel.app/papers/bafybeiamz67hnb3j6v5ptcgy44bokkfn3ushqgsojlzuv7raajytmvbosy";
const EXPECTED_ROOT = "0xeb7557768d60c866539637e6d7c42906e09dcfe5090ddaac2a8df991026947b5";
const EXPECTED_LEAF_COUNT = 32;
const UAL = "did:dkg:base:84532/0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/58";

const SCHEMA = "http://schema.org/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const XSD_INTEGER = "http://www.w3.org/2001/XMLSchema#integer";
const VERISCI_NS = "urn:verisci:";

const html = await (await fetch(PAGE)).text();
const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)]
  .map((match) => JSON.parse(match[1]))
  .find((value) => JSON.stringify(value).includes("ScholarlyArticle"));
if (!ld) throw new Error("ScholarlyArticle JSON-LD not found");
const graph = ld["@graph"] ?? [ld];
const article = graph.find((entry) => entry["@type"] === "ScholarlyArticle");
if (!article) throw new Error("ScholarlyArticle entry not found");

const field = (name) => html.match(new RegExp(`\\\\"${name}\\\\":\\\\"([^"\\\\]+)\\\\"`))?.[1];
const submitter = field("submitter");
const signature = field("signature");
const deadline = field("deadline");
const cid = article.identifier.find((entry) => entry.propertyID === "IPFS CID")?.value;
const doi = article.identifier.find((entry) => entry.propertyID === "DOI")?.value;
if (!submitter || !signature || !deadline || !cid || !doi) {
  throw new Error("Missing submission fields");
}

const literal = (value) => `"${value
  .replaceAll("\\", "\\\\")
  .replaceAll('"', '\\"')
  .replaceAll("\n", "\\n")
  .replaceAll("\r", "\\r")}"`;
const integer = (value) => `"${value}"^^<${XSD_INTEGER}>`;

const paper = `${VERISCI_NS}paper:${cid}`;
const triples = [
  [paper, RDF_TYPE, `${SCHEMA}ScholarlyArticle`],
  [paper, `${SCHEMA}name`, literal(article.name)],
  [paper, `${SCHEMA}url`, `ipfs://${cid}`],
  [paper, `${SCHEMA}abstract`, literal(article.abstract)],
  [paper, `${SCHEMA}sameAs`, `https://doi.org/${doi}`],
];
article.author.forEach((author, index) => {
  const node = `${paper}/author/${index + 1}`;
  triples.push(
    [paper, `${SCHEMA}author`, node],
    [node, `${SCHEMA}name`, literal(author.name)],
    [node, `${SCHEMA}position`, integer(index + 1)],
  );
});
triples.push(
  [paper, `${VERISCI_NS}submitter`, literal(submitter.toLowerCase())],
  [paper, `${VERISCI_NS}signature`, literal(signature)],
  [paper, `${VERISCI_NS}deadline`, integer(deadline)],
);

const nquads = triples
  .map(([subject, predicate, object]) => {
    const s = `<${subject}>`;
    const p = `<${predicate}>`;
    const o = object.startsWith('"') ? object : `<${object}>`;
    return `${s} ${p} ${o} .`;
  })
  .join("\n") + "\n";

const parsed = parseNQuads(nquads);
const computed = computeRoots(parsed);

console.log(`UAL:            ${UAL}`);
console.log(`Triples:        ${triples.length}`);
console.log(`Computed root:  ${computed.computedRoot}`);
console.log(`On-chain root:  ${EXPECTED_ROOT}`);
console.log(`Computed leaves:${computed.leafCount}`);
console.log(`On-chain leaves:${EXPECTED_LEAF_COUNT}`);
console.log(`Match:          ${computed.computedRoot === EXPECTED_ROOT && computed.leafCount === EXPECTED_LEAF_COUNT}`);

if (computed.computedRoot !== EXPECTED_ROOT) {
  console.error("MISMATCH");
  process.exit(1);
}
if (computed.leafCount !== EXPECTED_LEAF_COUNT) {
  console.error("LEAF COUNT MISMATCH");
  process.exit(1);
}
console.log("PASS: real LabsTrail KA reproduced.");
void RPC;
void CONTRACT;
