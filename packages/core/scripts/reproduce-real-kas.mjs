/**
 * Phase 0 real-KA reproduction for public LabsTrail papers.
 *
 * LabsTrail publishes each paper as a graph-scoped Target KA with a documented
 * builder (targetKaQuads). This script reads the public paper page, rebuilds the
 * exact triples, computes the V10 structured root, and compares it with the root
 * and leaf count from DKGKnowledgeAssets on Base Sepolia.
 *
 * It also writes compact fixtures under test/fixtures/real/ so the offline test
 * suite can re-check the same real KAs without network access.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RpcClient,
  computeRoots,
  parseNQuads,
  parseUal,
  readOnChainState,
} from "../dist/index.js";

const RPC = "https://sepolia.base.org";
const SCHEMA = "http://schema.org/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const XSD_INTEGER = "http://www.w3.org/2001/XMLSchema#integer";
const VERISCI_NS = "urn:verisci:";

const PAGES = [
  "bafybeiamz67hnb3j6v5ptcgy44bokkfn3ushqgsojlzuv7raajytmvbosy",
  "bafybeia4vtdiq6ihzjvdknt4hncr76lpw7utpiqhex3n3wga4myqcnoine",
  "bafybeid7gheuvducr5qamhspahhewuiclqxdfl3w6ol2y4xq5terofqjju",
  "bafybeieos2nscvngp3daidx44pazc47zyasf3xkf3aacaouy5pjbtbziji",
  "bafybeihngqil5lgg3ea4mkcnahkcowwvehwqosl7krxqygzjsg6runwqsq",
];

const literal = (value) => `"${String(value)
  .replaceAll("\\", "\\\\")
  .replaceAll('"', '\\"')
  .replaceAll("\n", "\\n")
  .replaceAll("\r", "\\r")}"`;
const integer = (value) => `"${value}"^^<${XSD_INTEGER}>`;

function extractRecordField(html, name) {
  const match = html.match(new RegExp(`\\\\"${name}\\\\":\\\\"([^"\\\\]*)\\\\"`));
  return match?.[1];
}

function extractRecordAuthors(html) {
  const match = html.match(/\\"authors\\":\[(.*?)\],\\"abstract\\"/s);
  if (!match) return undefined;
  try {
    return JSON.parse(`[${match[1].replaceAll('\\"', '"')}]`);
  } catch {
    return undefined;
  }
}

function buildTriples(article, cid, submission) {
  const paper = `${VERISCI_NS}paper:${cid}`;
  const triples = [
    [paper, RDF_TYPE, `${SCHEMA}ScholarlyArticle`],
    [paper, `${SCHEMA}name`, literal(article.name)],
    [paper, `${SCHEMA}url`, `ipfs://${cid}`],
  ];
  if (article.abstract) {
    triples.push([paper, `${SCHEMA}abstract`, literal(article.abstract)]);
  }
  const doi = article.identifier?.find((entry) => entry.propertyID === "DOI")?.value;
  if (doi) {
    triples.push([paper, `${SCHEMA}sameAs`, `https://doi.org/${doi}`]);
  }
  const authors = submission.authors ?? article.author?.map((author) => author.name) ?? [];
  authors.forEach((name, index) => {
    const node = `${paper}/author/${index + 1}`;
    triples.push(
      [paper, `${SCHEMA}author`, node],
      [node, `${SCHEMA}name`, literal(name)],
      [node, `${SCHEMA}position`, integer(index + 1)],
    );
  });
  triples.push(
    [paper, `${VERISCI_NS}submitter`, literal(submission.submitter.toLowerCase())],
    [paper, `${VERISCI_NS}signature`, literal(submission.signature)],
    [paper, `${VERISCI_NS}deadline`, integer(submission.deadline)],
  );
  return triples;
}

function toNQuads(triples) {
  return `${triples
    .map(([subject, predicate, object]) => {
      const s = `<${subject}>`;
      const p = `<${predicate}>`;
      const o = object.startsWith('"') ? object : `<${object}>`;
      return `${s} ${p} ${o} .`;
    })
    .join("\n")}\n`;
}

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, "../test/fixtures/real");
mkdirSync(fixtureDir, { recursive: true });

const client = new RpcClient(RPC);
let passed = 0;

for (const cid of PAGES) {
  const pageUrl = `https://labstrail.vercel.app/papers/${cid}`;
  try {
    const html = await (await fetch(pageUrl)).text();
    const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)]
      .map((match) => JSON.parse(match[1]))
      .find((value) => JSON.stringify(value).includes("ScholarlyArticle"));
    if (!ld) throw new Error("no ScholarlyArticle JSON-LD");
    const article = (ld["@graph"] ?? [ld]).find((entry) => entry["@type"] === "ScholarlyArticle");
    if (!article) throw new Error("no ScholarlyArticle entry");

    const ual = article.identifier?.find((entry) => entry.propertyID === "DKG UAL")?.value;
    if (!ual) throw new Error("no DKG UAL");
    const submitter = extractRecordField(html, "submitter");
    const signature = extractRecordField(html, "signature");
    const deadline = extractRecordField(html, "deadline");
    if (!submitter || !signature || !deadline) throw new Error("missing submission fields");
    const authors = extractRecordAuthors(html);

    const identity = parseUal(ual);
    const state = await readOnChainState(client, identity.chain, identity.kaId);
    const latest = state.roots[state.roots.length - 1];
    if (!latest) throw new Error("no on-chain root");

    const triples = buildTriples(article, cid, { authors, submitter, signature, deadline });
    const nquads = toNQuads(triples);
    const parsed = parseNQuads(nquads);
    const computed = computeRoots(parsed);

    const rootMatch = computed.computedRoot === latest.root;
    const leafMatch = computed.leafCount === latest.leafCount;
    console.log(`${ual}`);
    console.log(`  triples ${triples.length}, leaves ${computed.leafCount}/${latest.leafCount}, root ${rootMatch ? "MATCH" : "MISMATCH"}`);

    if (!rootMatch || !leafMatch) {
      console.log(`  computed ${computed.computedRoot}`);
      console.log(`  expected ${latest.root}`);
      continue;
    }

    const fixture = {
      name: `labstrail-ka-${identity.kaNumber ?? identity.kaId.toString()}`,
      source: pageUrl,
      ual,
      chain: identity.chainId,
      ka_id: identity.kaId.toString(),
      state_index: latest.index,
      contract_version: state.contractVersion,
      expected_root: latest.root,
      expected_leaf_count: latest.leafCount,
      publisher: latest.publisher,
      author: latest.author,
      timestamp: latest.timestamp,
      nquads,
    };
    const fileName = resolve(fixtureDir, `${fixture.name}.json`);
    writeFileSync(fileName, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");
    passed += 1;
  } catch (error) {
    console.log(`${cid}: SKIP (${error instanceof Error ? error.message : String(error)})`);
  }
}

console.log(`\n${passed}/${PAGES.length} real KAs reproduced.`);
if (passed < 3) {
  console.error("FAIL: fewer than 3 real KAs reproduced.");
  process.exit(1);
}
console.log("PASS: 3+ real KAs reproduced.");
