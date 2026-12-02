import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  ConflictingStateIndexError,
  PackError,
  RpcClient,
  UalError,
  createPackZip,
  digestCandidates,
  exitCodeForStatus,
  findDigestLiterals,
  normalizeRoot,
  parseNQuads,
  parseUal,
  readOnChainState,
  readPack,
  resolveOnChainKaId,
  sha256Hex,
  verify,
  verifyChainAndContract,
} from "@opendkg/evidence-core";
import type {
  UalCandidate,
  UalIdentity,
  VerdictV1,
  VerifyOptions,
} from "@opendkg/evidence-core";

const VERSION = "0.1.0";
const COMMANDS = ["inspect-ual", "verify-ual", "verify-pack", "fingerprint", "pack"] as const;
type Command = (typeof COMMANDS)[number];

const HELP = `dkg-verify/${VERSION}

Usage:
  dkg-verify <command> [options]

Commands:
  inspect-ual <ual>   Parse a UAL and optionally inspect its on-chain state
  verify-ual <ual>    Verify a payload against on-chain state or an expected root
  verify-pack <pack>  Verify a pack.zip offline or against on-chain state
  fingerprint <ual>   Hash a local file and search its digest in a verified KA
  pack create <out>   Build a pack.zip from a UAL, payload, and expected root

Options:
  -h, --help          Display help
  -v, --version       Display version
`;

const COMMAND_HELP: Record<Command, string> = {
  "inspect-ual": `Usage: dkg-verify inspect-ual <ual> [--rpc URL] [--json]

Parse a UAL. With --rpc, read the pinned DKGKnowledgeAssets contract and list
its root history.

Options:
  --rpc <url>   EVM JSON-RPC endpoint
  --json        Print machine-readable JSON
`,
  "verify-ual": `Usage: dkg-verify verify-ual <ual> --payload <file> (--rpc <url> | --expected-root <hex>) [options]

Verify a public N-Quads payload against live on-chain state or a caller-supplied
Merkle root.

Options:
  --payload <file>        Public N-Quads payload (required)
  --rpc <url>             EVM JSON-RPC endpoint
  --expected-root <hex>   Offline 32-byte expected Merkle root
  --private-roots <file>  JSON array of private 32-byte sub-roots
  --state-index <n>       Historical root index (default: latest)
  --json                  Print machine-readable JSON
`,
  "verify-pack": `Usage: dkg-verify verify-pack <pack.zip> [--rpc <url>] [--state-index <n>] [--json]

Verify pack.zip offline by default, or against live on-chain state with --rpc.

Options:
  --rpc <url>        EVM JSON-RPC endpoint for a live check
  --state-index <n>  Historical root index (must match manifest.state_index)
  --json             Print machine-readable JSON
`,
  pack: `Usage: dkg-verify pack create <out.zip> --ual <ual> --payload <public.nq> (--rpc <url> | --expected-root <hex>) [options]

Build a pack.zip from a public payload and a verified or caller-supplied root.
The manifest is unsigned; offline verification is an internal consistency check.

Options:
  --ual <ual>               Knowledge Asset UAL (required)
  --payload <file>          Public N-Quads payload (required)
  --rpc <url>               Read the root and leaf count from chain
  --expected-root <hex>     Offline root
  --expected-leaf-count <n> Leaf count for an offline pack
  --private-roots <file>    JSON array of private 32-byte sub-roots
  --has-private             Declare private content
  --state-index <n>         Root index (default: latest for RPC, 0 for offline)
  --created-at <iso>        Override manifest created_at
  --json                    Print machine-readable JSON
`,
  fingerprint: `Usage: dkg-verify fingerprint <ual> --file <file> --payload <public.nq> (--rpc <url> | --expected-root <hex>) [options]

Hash a local file with SHA-256, verify the KA, and search the verified KA's
object literals for the digest in hex, base64, base64url, sha256:, or SRI form.
This never claims that the file is authentic.

Options:
  --file <file>           File to fingerprint (required)
  --payload <file>        Public N-Quads payload (required)
  --rpc <url>             EVM JSON-RPC endpoint
  --expected-root <hex>   Offline expected root
  --private-roots <file>  JSON array of private 32-byte sub-roots
  --state-index <n>       Historical root index (default: latest)
  --json                  Print machine-readable JSON
`,
};

interface CliValues {
  help?: boolean;
  version?: boolean;
  json?: boolean;
  rpc?: string;
  ual?: string;
  payload?: string;
  file?: string;
  "expected-root"?: string;
  "expected-leaf-count"?: string;
  "private-roots"?: string;
  "state-index"?: string;
  "has-private"?: boolean;
  "created-at"?: string;
}

async function main(): Promise<void> {
  let parsed: { values: CliValues; positionals: string[] };
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        json: { type: "boolean" },
        rpc: { type: "string" },
        ual: { type: "string" },
        payload: { type: "string" },
        file: { type: "string" },
        "expected-root": { type: "string" },
        "expected-leaf-count": { type: "string" },
        "private-roots": { type: "string" },
        "state-index": { type: "string" },
        "has-private": { type: "boolean" },
        "created-at": { type: "string" },
      },
      allowPositionals: true,
      strict: true,
    }) as { values: CliValues; positionals: string[] };
  } catch (error) {
    failUsage(error instanceof Error ? error.message : String(error));
  }

  const { values, positionals } = parsed;
  if (values.version) {
    console.log(VERSION);
    return;
  }

  const command = positionals[0];
  if (!command) {
    console.log(HELP);
    return;
  }
  if (!isCommand(command)) failUsage(`unknown command: ${command}`);
  if (values.help) {
    console.log(COMMAND_HELP[command]);
    return;
  }

  const target = positionals[1];
  if (!target) failUsage(`${command} requires a target`);

  if (command === "inspect-ual") {
    await inspectUal(target, values);
    return;
  }
  if (command === "verify-ual") {
    await verifyUal(target, values);
    return;
  }
  if (command === "fingerprint") {
    await fingerprint(target, values);
    return;
  }
  if (command === "pack") {
    if (target !== "create") failUsage(`unknown pack command: ${target}`);
    const output = positionals[2];
    if (!output) failUsage("pack create requires an output path");
    await packCreate(output, values);
    return;
  }
  await verifyPack(target, values);
}

function isCommand(value: string): value is Command {
  return (COMMANDS as readonly string[]).includes(value);
}

async function inspectUal(ual: string, values: CliValues): Promise<void> {
  const identity = parseUal(ual);
  if (!values.rpc) {
    const output = inspectOutput(identity, null, null);
    printJsonOrHuman(output, values.json, () => printInspect(identity, null, null));
    return;
  }

  const client = new RpcClient(values.rpc);
  const verified = await verifyChainAndContract(client, identity.chain);
  const candidate = await resolveOnChainKaId(client, identity, verified);
  const state = await readOnChainState(client, identity.chain, candidate.kaId, { verified });
  const output = inspectOutput(identity, state, candidate);
  printJsonOrHuman(output, values.json, () => printInspect(identity, state, candidate));
}

async function verifyUal(ual: string, values: CliValues): Promise<void> {
  if (!values.payload) failUsage("verify-ual requires --payload <file>");
  if (!values.rpc && !values["expected-root"]) {
    failUsage("verify-ual requires --rpc <url> or --expected-root <hex>");
  }
  if (values.rpc && values["expected-root"]) {
    failUsage("choose either --rpc or --expected-root, not both");
  }
  const expectedRoot = values["expected-root"] ? parseExpectedRoot(values["expected-root"]) : undefined;

  const publicNq = await readText(values.payload);
  const privateRoots = values["private-roots"]
    ? await readPrivateRoots(values["private-roots"])
    : undefined;
  const stateIndex = values["state-index"] !== undefined
    ? parseStateIndex(values["state-index"])
    : undefined;

  const verifyOptions: VerifyOptions = {
    ual,
    publicNq,
    payloadSource: "file",
    payloadPath: values.payload,
    ...(values.rpc ? { rpcUrl: values.rpc } : {}),
    ...(expectedRoot ? { expectedRoot } : {}),
    ...(privateRoots ? { privateRoots } : {}),
    ...(stateIndex !== undefined ? { stateIndex } : {}),
  };

  const verdict = await verify(verifyOptions);
  printVerdict(verdict, values.json);
  process.exitCode = exitCodeForStatus(verdict.status);
}

async function verifyPack(packPath: string, values: CliValues): Promise<void> {
  const bytes = new Uint8Array(await readFile(packPath));
  const pack = readPack(bytes);
  const stateIndex = values["state-index"] !== undefined
    ? parseStateIndex(values["state-index"])
    : undefined;

  if (stateIndex !== undefined && stateIndex !== pack.manifest.state_index) {
    failUsage(
      `--state-index ${stateIndex} conflicts with manifest.state_index ${pack.manifest.state_index}`,
    );
  }

  const verdict = await verify({
    ual: pack.manifest.ual,
    publicNq: pack.publicNq,
    privateRoots: pack.privateRoots,
    manifest: pack.manifest,
    payloadHashOk: pack.payloadHashOk,
    payloadSource: "pack",
    payloadPath: "public.nq",
    hasPrivate: pack.manifest.has_private,
    ...(pack.manifest.ka_id ? { kaId: pack.manifest.ka_id } : {}),
    ...(values.rpc ? { rpcUrl: values.rpc } : {}),
    ...(stateIndex !== undefined ? { stateIndex } : {}),
  });

  printVerdict(verdict, values.json);
  process.exitCode = exitCodeForStatus(verdict.status);
}

async function packCreate(output: string, values: CliValues): Promise<void> {
  if (!values.ual) failUsage("pack create requires --ual <ual>");
  if (!values.payload) failUsage("pack create requires --payload <file>");
  if (!values.rpc && !values["expected-root"]) {
    failUsage("pack create requires --rpc <url> or --expected-root <hex>");
  }
  if (values.rpc && values["expected-root"]) {
    failUsage("choose either --rpc or --expected-root, not both");
  }

  const identity = parseUal(values.ual);
  const publicNq = await readText(values.payload);
  const privateRoots = values["private-roots"]
    ? await readPrivateRoots(values["private-roots"])
    : [];
  const requestedStateIndex = values["state-index"] !== undefined
    ? parseStateIndex(values["state-index"])
    : undefined;

  let stateIndex: number;
  let expectedRoot: string;
  let expectedLeafCount: number;
  let kaId: string | undefined;

  if (values.rpc) {
    const client = new RpcClient(values.rpc);
    const verified = await verifyChainAndContract(client, identity.chain);
    const candidate = await resolveOnChainKaId(client, identity, verified);
    const state = await readOnChainState(client, identity.chain, candidate.kaId, {
      verified,
      onlyAuthorForIndex: requestedStateIndex ?? "latest",
    });
    stateIndex = requestedStateIndex ?? state.roots.length - 1;
    const selected = state.roots[stateIndex];
    if (!selected) {
      failUsage(`state-index ${stateIndex} does not exist; the KA has ${state.roots.length} root(s)`);
    }
    expectedRoot = selected.root;
    if (selected.leafCount !== null) {
      expectedLeafCount = selected.leafCount;
    } else if (values["expected-leaf-count"] !== undefined) {
      expectedLeafCount = parseLeafCount(values["expected-leaf-count"]);
    } else {
      failUsage(
        "historical state has no on-chain leaf count; provide --expected-leaf-count",
      );
    }
    kaId = candidate.kaId.toString();
  } else {
    expectedRoot = parseExpectedRoot(values["expected-root"] as string);
    if (values["expected-leaf-count"] === undefined) {
      failUsage("offline pack creation requires --expected-leaf-count <n>");
    }
    expectedLeafCount = parseLeafCount(values["expected-leaf-count"]);
    stateIndex = requestedStateIndex ?? 0;
  }

  const hasPrivate = values["has-private"] === true || privateRoots.length > 0;
  const manifest = {
    ual: values.ual,
    chain: identity.chainId,
    state_index: stateIndex,
    expected_root: expectedRoot,
    expected_leaf_count: expectedLeafCount,
    has_private: hasPrivate,
    created_at: values["created-at"] ?? new Date().toISOString(),
    tool_version: VERSION,
    ...(kaId ? { ka_id: kaId } : {}),
  };

  const zip = createPackZip({
    manifest,
    publicNq,
    privateRoots,
    readme: [
      "Evidence Kit & Universal Verifier pack",
      "",
      `UAL: ${identity.ual}`,
      `State index: ${stateIndex}`,
      `Expected root: ${expectedRoot}`,
      `Expected leaf count: ${expectedLeafCount}`,
      "",
      "manifest.json is unsigned. Offline verification is an internal",
      "consistency check and is NOT proof of on-chain anchoring.",
      "",
    ].join("\n"),
  });

  await writeFile(output, zip);

  const result = {
    schema: "dkg-verify/pack-create/v1",
    path: output,
    bytes: zip.byteLength,
    sha256: sha256Hex(zip),
    payload_sha256: sha256Hex(new TextEncoder().encode(publicNq)),
    manifest,
  };

  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Pack:          ${output}`);
    console.log(`Bytes:         ${result.bytes}`);
    console.log(`Pack SHA-256:  ${result.sha256}`);
    console.log(`Payload SHA:   ${result.payload_sha256}`);
    console.log(`UAL:           ${manifest.ual}`);
    console.log(`State index:   ${manifest.state_index}`);
    console.log(`Root:          ${manifest.expected_root}`);
    console.log(`Leaf count:    ${manifest.expected_leaf_count}`);
    console.log(`Private:       ${manifest.has_private ? "declared" : "none"}`);
  }
}

function parseLeafCount(value: string): number {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    failUsage("--expected-leaf-count must be a non-negative integer");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) failUsage("--expected-leaf-count is too large");
  return parsed;
}

async function fingerprint(ual: string, values: CliValues): Promise<void> {
  if (!values.file) failUsage("fingerprint requires --file <file>");
  if (!values.payload) failUsage("fingerprint requires --payload <file>");
  if (!values.rpc && !values["expected-root"]) {
    failUsage("fingerprint requires --rpc <url> or --expected-root <hex>");
  }
  if (values.rpc && values["expected-root"]) {
    failUsage("choose either --rpc or --expected-root, not both");
  }
  const expectedRoot = values["expected-root"] ? parseExpectedRoot(values["expected-root"]) : undefined;

  const fileBytes = new Uint8Array(await readFile(values.file));
  const digest = sha256Hex(fileBytes);
  const publicNq = await readText(values.payload);
  const privateRoots = values["private-roots"]
    ? await readPrivateRoots(values["private-roots"])
    : undefined;
  const stateIndex = values["state-index"] !== undefined
    ? parseStateIndex(values["state-index"])
    : undefined;

  const verdict = await verify({
    ual,
    publicNq,
    payloadSource: "file",
    payloadPath: values.payload,
    ...(values.rpc ? { rpcUrl: values.rpc } : {}),
    ...(expectedRoot ? { expectedRoot } : {}),
    ...(privateRoots ? { privateRoots } : {}),
    ...(stateIndex !== undefined ? { stateIndex } : {}),
  });

  const searched = verdict.status === "verified_on_chain"
    || verdict.status === "local_root_match_offline";
  const search = searched
    ? findDigestLiterals(parseNQuads(publicNq), digest)
    : { digest_hex: digest.replace(/^0x/, ""), candidates: digestCandidates(digest), matches: [] };
  const matches = searched ? search.matches : [];
  const warnings = [...verdict.warnings];

  if (!searched) {
    warnings.push("KA was not verified; the fingerprint was not searched.");
  } else if (verdict.status === "local_root_match_offline") {
    warnings.push(
      "Fingerprint was searched in an offline-verified payload, not an on-chain KA.",
    );
  }

  if (searched && matches.length === 0) {
    warnings.push("Fingerprint literal was not found in the verified KA payload.");
  } else if (searched && matches.length > 0) {
    warnings.push(
      "Fingerprint literal found in the verified KA payload. This does not prove the file is authentic.",
    );
  }

  const output = {
    schema: "dkg-verify/fingerprint/v1",
    ual,
    file: values.file,
    sha256: digest,
    candidates: search.candidates.map((candidate) => candidate.value),
    searched,
    matches,
    warnings,
    verification: verdict,
  };

  if (values.json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`File:       ${values.file}`);
    console.log(`SHA-256:    ${digest}`);
    console.log(`KA status:  ${verdict.status}`);
    console.log(`Searched:   ${searched ? "yes" : "no"}`);
    if (matches.length === 0) {
      console.log("Matches:    none");
    } else {
      console.log(`Matches:    ${matches.length}`);
      for (const match of matches) {
        console.log(`  ${match.format}: ${match.subject} ${match.predicate} ${match.object}`);
      }
    }
    for (const warning of warnings) console.log(`Warning:    ${warning}`);
  }

  process.exitCode = searched && matches.length > 0 ? 0 : 1;
}

function failUsage(message: string): never {
  console.error(`Usage error: ${message}`);
  process.exit(2);
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    failUsage(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function readPrivateRoots(path: string): Promise<string[]> {
  const text = await readText(path);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    failUsage(`${path} is not valid JSON`);
  }
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    failUsage(`${path} must be a JSON array of 0x-prefixed 32-byte hex strings`);
  }
  return value as string[];
}

function parseExpectedRoot(value: string): string {
  try {
    return normalizeRoot(value);
  } catch (error) {
    failUsage(`--expected-root is invalid: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseStateIndex(value: string): number {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) failUsage("--state-index must be a non-negative integer");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) failUsage("--state-index is too large");
  return parsed;
}

interface InspectOutput {
  schema: "dkg-verify/inspect-ual/v1";
  ual: string;
  chain: string;
  chain_name: string;
  evm_chain_id: number;
  mode: "legacy" | "rootless";
  locator: string;
  ka_id: string;
  ka_number: string | null;
  legacy_ambiguous: boolean;
  candidates: Array<{ mode: "legacy" | "rootless"; ka_id: string; ka_number: string | null }>;
  contract: {
    dkg_knowledge_assets: string;
    expected_version: "10.1.x";
  };
  rpc: null | {
    url: string;
    contract_version: string;
    roots: Array<{
      index: number;
      root: string;
      publisher: string;
      author: string | null;
      timestamp: string | null;
      leaf_count: number | null;
    }>;
    latest_leaf_count: number;
  };
}

function inspectOutput(
  identity: UalIdentity,
  state: Awaited<ReturnType<typeof readOnChainState>> | null,
  resolved: UalCandidate | null,
): InspectOutput {
  const activeMode = resolved?.mode ?? identity.mode;
  const activeKaId = resolved?.kaId ?? identity.kaId;
  const activeKaNumber = resolved ? resolved.kaNumber : identity.kaNumber;
  return {
    schema: "dkg-verify/inspect-ual/v1",
    ual: identity.ual,
    chain: identity.chainId,
    chain_name: identity.chain.name,
    evm_chain_id: identity.chain.evmChainId,
    mode: activeMode,
    locator: identity.locator,
    ka_id: activeKaId.toString(),
    ka_number: activeKaNumber?.toString() ?? null,
    legacy_ambiguous: identity.legacyAmbiguous,
    candidates: identity.candidates.map((candidate) => ({
      mode: candidate.mode,
      ka_id: candidate.kaId.toString(),
      ka_number: candidate.kaNumber?.toString() ?? null,
    })),
    contract: {
      dkg_knowledge_assets: identity.chain.dkgKnowledgeAssets,
      expected_version: "10.1.x",
    },
    rpc: state
      ? {
          url: state.rpcUrl,
          contract_version: state.contractVersion,
          roots: state.roots.map((root) => ({
            index: root.index,
            root: root.root,
            publisher: root.publisher,
            author: root.author,
            timestamp: root.timestamp,
            leaf_count: root.leafCount,
          })),
          latest_leaf_count: state.latestLeafCount,
        }
      : null,
  };
}

function printInspect(
  identity: UalIdentity,
  state: Awaited<ReturnType<typeof readOnChainState>> | null,
  resolved: UalCandidate | null,
): void {
  const activeMode = resolved?.mode ?? identity.mode;
  const activeKaId = resolved?.kaId ?? identity.kaId;
  const activeKaNumber = resolved ? resolved.kaNumber : identity.kaNumber;
  console.log(`UAL:        ${identity.ual}`);
  console.log(`Chain:      ${identity.chain.name} (${identity.chainId}, EVM ${identity.chain.evmChainId})`);
  console.log(`Mode:       ${activeMode}${identity.legacyAmbiguous ? " (ambiguous locator)" : ""}`);
  console.log(`Locator:    ${identity.locator}`);
  console.log(`KA id:      ${activeKaId.toString()}`);
  console.log(`KA number:  ${activeKaNumber?.toString() ?? "n/a (legacy)"}`);
  console.log(`Contract:   ${identity.chain.dkgKnowledgeAssets} (expects 10.1.x)`);
  if (identity.legacyAmbiguous) {
    console.log("Candidates:");
    for (const candidate of identity.candidates) {
      console.log(`  - ${candidate.mode}: ka_id=${candidate.kaId.toString()}`);
    }
  }
  if (!state) {
    console.log("RPC:        not queried (pass --rpc to read on-chain state)");
    return;
  }
  console.log(`RPC:        ${state.rpcUrl}`);
  console.log(`Version:    ${state.contractVersion}`);
  console.log(`Roots:      ${state.roots.length}`);
  for (const root of state.roots) {
    const latest = root.index === state.roots.length - 1 ? " (latest)" : "";
    console.log(`  [${root.index}]${latest} ${root.root}`);
    console.log(`      publisher=${root.publisher} author=${root.author ?? "not attested"} timestamp=${root.timestamp ?? "n/a"}`);
    console.log(`      leaf_count=${root.leafCount ?? "not stored for historical state"}`);
  }
}

function printVerdict(verdict: VerdictV1, json = false): void {
  if (json) {
    console.log(JSON.stringify(verdict, null, 2));
    return;
  }

  console.log(`Status:     ${verdict.status} (${verdict.verification_mode})`);
  console.log(`UAL:        ${verdict.ual}`);
  console.log(`Chain:      ${verdict.chain}`);
  console.log(`KA id:      ${verdict.ka_id ?? "n/a"}`);
  console.log(`State:      ${verdict.state_index ?? "n/a"}${verdict.is_latest === null ? "" : verdict.is_latest ? " (latest)" : " (historical)"}`);
  console.log(`Root:       ${verdict.computed_root ?? "n/a"}`);
  console.log(`Expected:   ${verdict.expected_root ?? "n/a"}`);
  console.log(
    `Leaf count: ${verdict.computed_leaf_count ?? "n/a"}${verdict.expected_leaf_count === null ? "" : ` / expected ${verdict.expected_leaf_count}`}${verdict.leaf_count_comparable ? "" : " (not comparable)"}`,
  );
  console.log(`Publisher:  ${verdict.publisher ?? "n/a"}`);
  console.log(`Author:     ${verdict.author ?? "Not attested"}`);
  console.log(`Timestamp:  ${verdict.timestamp ?? "n/a"}`);
  console.log(`Contract:   ${verdict.contract_version ?? "n/a"}`);
  console.log(`RPC:        ${verdict.rpc_url ?? "none"}`);
  console.log(`Payload:    ${verdict.payload.triple_count} triples, ${verdict.payload.blank_nodes_skolemized} blank nodes`);
  console.log("Checks:");
  for (const [name, check] of Object.entries(verdict.checks)) {
    console.log(`  ${name}: ${check.ok === null ? "skipped" : check.ok ? "ok" : "FAILED"}${check.detail ? ` (${check.detail})` : ""}`);
  }
  if (verdict.warnings.length > 0) {
    console.log("Warnings:");
    for (const warning of verdict.warnings) console.log(`  - ${warning}`);
  }
}

function printJsonOrHuman(value: unknown, json: boolean | undefined, human: () => void): void {
  if (json) console.log(JSON.stringify(value, null, 2));
  else human();
}

try {
  await main();
} catch (error) {
  if (error instanceof ConflictingStateIndexError) {
    failUsage(error.message);
  }
  if (error instanceof UalError) {
    console.error(`Invalid UAL: ${error.message}`);
    process.exitCode = 1;
  } else if (error instanceof PackError) {
    console.error(`Pack error (${error.code}): ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
