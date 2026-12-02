import {
  AmbiguousUalError,
  ChainMismatchError,
  NotFoundOnChainError,
  RpcClient,
  RpcError,
  UnsupportedContractVersionError,
  readOnChainState,
  resolveOnChainKaId,
  verifyChainAndContract,
} from "./rpc.js";
import { computeRoots, normalizeRoot, rootsEqual } from "./dkg/hash.js";
import { skolemizeKnowledgeAssetParts, SkolemizationError } from "./dkg/skolemize.js";
import { countBlankNodes, parseNQuads, NQuadsParseError } from "./parse.js";
import { parseUal, UalError } from "./ual.js";
import type {
  CheckResult,
  OnChainState,
  PackManifest,
  PayloadInfo,
  UalIdentity,
  VerdictChecks,
  VerdictStatus,
  VerdictV1,
  VerificationMode,
  VerifyOptions,
} from "./types.js";

export class ConflictingStateIndexError extends Error {
  readonly code = "ConflictingStateIndex";

  constructor(left: number, right: number) {
    super(`Conflicting state_index values: ${left} and ${right}`);
    this.name = "ConflictingStateIndexError";
  }
}

const SKIPPED_OFFLINE: CheckResult = { ok: null, detail: "skipped_offline" };

export async function verify(options: VerifyOptions): Promise<VerdictV1> {
  const payloadSource = options.payloadSource ?? "file";
  const payloadPath = options.payloadPath ?? "public.nq";
  const mode = inferMode(options);
  const warnings: string[] = [];

  let identity: UalIdentity;
  try {
    identity = parseUal(options.ual, options.chains);
  } catch (error) {
    const detail = error instanceof UalError ? error.code : error instanceof Error ? error.message : String(error);
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "invalid_ual",
      chain: "",
      kaId: null,
      kaNumber: null,
      checks: checksWith({ ual_parse: { ok: false, detail } }),
      warnings: [error instanceof Error ? error.message : String(error)],
    });
  }

  const chain = identity.chain;
  let resolvedKaNumber = identity.kaNumber;

  const manifestStateIndex = options.manifest?.state_index;
  if (
    options.stateIndex !== undefined &&
    manifestStateIndex !== undefined &&
    options.stateIndex !== manifestStateIndex
  ) {
    throw new ConflictingStateIndexError(options.stateIndex, manifestStateIndex);
  }

  if (options.manifest && options.manifest.chain !== identity.chainId) {
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "content_mismatch",
      chain: identity.chainId,
      kaId: identity.kaId.toString(),
      kaNumber: resolvedKaNumber?.toString() ?? null,
      checks: checksWith({
        ual_parse: { ok: true },
        payload_hash: payloadHashCheck(options),
        ...offlineChecks(mode),
      }),
      warnings: [
        `Manifest chain (${options.manifest.chain}) does not match UAL chain (${identity.chainId}).`,
      ],
    });
  }

  if (identity.legacyAmbiguous) {
    warnings.push(
      "UAL locator is a pinned legacy storage address; both legacy and rootless interpretations exist.",
    );
  }

  let parsed;
  try {
    parsed = parseNQuads(options.publicNq);
  } catch (error) {
    const detail = error instanceof NQuadsParseError ? error.message : String(error);
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "data_unavailable",
      chain: identity.chainId,
      kaId: identity.kaId.toString(),
      kaNumber: resolvedKaNumber?.toString() ?? null,
      checks: checksWith({
        ual_parse: { ok: true },
        ...offlineChecks(mode),
      }),
      warnings: [`Payload could not be parsed: ${detail}`],
    });
  }

  const blankNodes = countBlankNodes(parsed);

  let publicQuads;
  try {
    const skolemized = await skolemizeKnowledgeAssetParts(parsed, [], {
      allowCanonicalSkolemTerms: true,
    });
    publicQuads = skolemized.publicQuads;
  } catch (error) {
    const detail = error instanceof SkolemizationError ? `${error.code}: ${error.message}` : String(error);
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "data_unavailable",
      chain: identity.chainId,
      kaId: identity.kaId.toString(),
      kaNumber: resolvedKaNumber?.toString() ?? null,
      checks: checksWith({
        ual_parse: { ok: true },
        ...offlineChecks(mode),
      }),
      warnings: [`Payload skolemization failed: ${detail}`],
      payload: {
        source: payloadSource,
        path: payloadPath,
        triple_count: parsed.length,
        blank_nodes_skolemized: blankNodes,
      },
    });
  }

  const privateRoots = options.privateRoots ?? [];
  let computed;
  try {
    computed = computeRoots(publicQuads, privateRoots);
  } catch (error) {
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "data_unavailable",
      chain: identity.chainId,
      kaId: identity.kaId.toString(),
      kaNumber: resolvedKaNumber?.toString() ?? null,
      checks: checksWith({
        ual_parse: { ok: true },
        ...offlineChecks(mode),
      }),
      warnings: [`Root computation failed: ${error instanceof Error ? error.message : String(error)}`],
      payload: {
        source: payloadSource,
        path: payloadPath,
        triple_count: parsed.length,
        blank_nodes_skolemized: blankNodes,
      },
    });
  }

  const hasPrivate = options.hasPrivate ?? options.manifest?.has_private ?? false;
  const payloadInfo: PayloadInfo = {
    source: payloadSource,
    path: payloadPath,
    triple_count: parsed.length,
    blank_nodes_skolemized: blankNodes,
  };

  let state: OnChainState | null = null;
  let resolvedKaId: bigint;
  if (options.kaId) {
    try {
      resolvedKaId = parseKaIdOverride(options.kaId);
    } catch (error) {
      return makeVerdict({
        mode,
        options,
        payloadSource,
        payloadPath,
        status: "invalid_ual",
        chain: identity.chainId,
        kaId: null,
        kaNumber: resolvedKaNumber?.toString() ?? null,
        checks: checksWith({
          ual_parse: { ok: false, detail: "InvalidKaIdOverride" },
          ...offlineChecks(mode),
        }),
        warnings: [...warnings, error instanceof Error ? error.message : String(error)],
        payload: payloadInfo,
      });
    }
    const matchingCandidate = identity.candidates.find((c) => c.kaId === resolvedKaId);
    if (matchingCandidate) {
      resolvedKaNumber = matchingCandidate.kaNumber;
    }
  } else {
    resolvedKaId = identity.kaId;
  }
  let stateIndex: number | null = null;
  let isLatest: boolean | null = null;
  let expectedRoot: string;
  let expectedLeafCount: number | null = null;
  let publisher: string | null = null;
  let author: string | null = null;
  let timestamp: string | null = null;
  let contractVersion: string | null = null;
  let rpcUrl: string | null = null;
  let checks: VerdictChecks;

  if (options.rpcUrl) {
    const client = new RpcClient(options.rpcUrl, {
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });

    const targetAuthorIndex = options.stateIndex ?? manifestStateIndex ?? "latest";
    try {
      const verified = await verifyChainAndContract(client, chain);
      if (!options.kaId) {
        const candidate = await resolveOnChainKaId(client, identity, verified);
        resolvedKaId = candidate.kaId;
        resolvedKaNumber = candidate.kaNumber;
      }
      state = await readOnChainState(client, chain, resolvedKaId, {
        verified,
        onlyAuthorForIndex: targetAuthorIndex,
      });
    } catch (error) {
      const mapped = mapOnChainError(error, identity);
      return makeVerdict({
        mode: "on_chain",
        options,
        payloadSource,
        payloadPath,
        status: mapped.status,
        chain: identity.chainId,
        kaId: resolvedKaId.toString(),
        kaNumber: resolvedKaNumber?.toString() ?? null,
        checks: checksWith({
          ual_parse: { ok: true },
          contract_version: mapped.contractVersion,
          on_chain_root: mapped.onChainRoot,
          payload_hash: payloadHashCheck(options),
        }),
        warnings: [...warnings, mapped.detail],
        payload: payloadInfo,
        contractVersion: mapped.resolvedContractVersion,
        rpcUrl: options.rpcUrl,
      });
    }

    contractVersion = state.contractVersion;
    rpcUrl = state.rpcUrl;

    const requestedIndex = options.stateIndex ?? manifestStateIndex ?? state.roots.length - 1;
    if (requestedIndex < 0 || requestedIndex >= state.roots.length) {
      return makeVerdict({
        mode: "on_chain",
        options,
        payloadSource,
        payloadPath,
        status: "not_found_on_chain",
        chain: identity.chainId,
        kaId: resolvedKaId.toString(),
        kaNumber: resolvedKaNumber?.toString() ?? null,
        stateIndex: requestedIndex,
        isLatest: false,
        checks: checksWith({
          ual_parse: { ok: true },
          contract_version: { ok: true },
          payload_hash: payloadHashCheck(options),
          on_chain_root: { ok: false, detail: "state_index_out_of_range" },
        }),
        warnings: [
          ...warnings,
          `Contract has ${state.roots.length} root(s) for this KA; state_index ${requestedIndex} does not exist.`,
        ],
        payload: payloadInfo,
        contractVersion,
        rpcUrl,
      });
    }

    stateIndex = requestedIndex;
    isLatest = stateIndex === state.roots.length - 1;
    const selected = state.roots[stateIndex] as OnChainState["roots"][number];
    expectedRoot = normalizeRoot(selected.root);
    publisher = selected.publisher;
    author = selected.author;
    timestamp = selected.timestamp;
    expectedLeafCount = isLatest
      ? selected.leafCount
      : options.manifest && options.manifest.state_index === stateIndex
        ? options.manifest.expected_leaf_count
        : null;

    checks = checksWith({
      ual_parse: { ok: true },
      contract_version: { ok: true },
      payload_hash: payloadHashCheck(options),
      leaf_count: { ok: null, detail: "pending" },
      merkle_root: { ok: null, detail: "pending" },
      on_chain_root: { ok: true },
    });
    warnings.push(`Root reported by ${state.rpcUrl}.`);
    warnings.push(
      "On-chain verification reads current contract state; privileged setMerkleRoots/popMerkleRoot calls can rewrite history.",
    );
    warnings.push("A public RPC learns the queried KA id.");
  } else if (options.expectedRoot) {
    const manifestStateIndex = options.manifest?.state_index;
    if (
      options.stateIndex !== undefined &&
      manifestStateIndex !== undefined &&
      options.stateIndex !== manifestStateIndex
    ) {
      throw new ConflictingStateIndexError(options.stateIndex, manifestStateIndex);
    }

    expectedRoot = safeNormalizeRoot(options.expectedRoot);
    stateIndex = options.stateIndex ?? null;
    isLatest = null;
    expectedLeafCount = options.expectedLeafCount ?? null;
    checks = checksWith({
      ual_parse: { ok: true },
      ...offlineChecks("offline_expected_root"),
      payload_hash: payloadHashCheck(options),
      leaf_count: { ok: null, detail: "pending" },
      merkle_root: { ok: null, detail: "pending" },
    });
    warnings.push(
      "Offline verification is an internal consistency check against a caller-supplied root; it is not proof of on-chain anchoring.",
    );
  } else if (options.manifest) {
    const manifest = options.manifest;
    if (options.stateIndex !== undefined && options.stateIndex !== manifest.state_index) {
      throw new ConflictingStateIndexError(options.stateIndex, manifest.state_index);
    }

    expectedRoot = safeNormalizeRoot(manifest.expected_root);
    stateIndex = manifest.state_index;
    isLatest = null;
    expectedLeafCount = manifest.expected_leaf_count;
    checks = checksWith({
      ual_parse: { ok: true },
      ...offlineChecks("offline_pack"),
      payload_hash: payloadHashCheck(options),
      leaf_count: { ok: null, detail: "pending" },
      merkle_root: { ok: null, detail: "pending" },
    });
    warnings.push(
      "Offline verification is an internal consistency check; manifest.json is unsigned and is not proof of on-chain anchoring.",
    );
  } else {
    return makeVerdict({
      mode,
      options,
      payloadSource,
      payloadPath,
      status: "data_unavailable",
      chain: identity.chainId,
      kaId: identity.kaId.toString(),
      kaNumber: resolvedKaNumber?.toString() ?? null,
      checks: checksWith({
        ual_parse: { ok: true },
        ...offlineChecks(mode),
      }),
      warnings: [
        ...warnings,
        "No verification source was supplied. Provide an RPC URL, an expected root, or an offline pack manifest.",
      ],
      payload: payloadInfo,
    });
  }

  const privateRootsSupplied = privateRoots.length > 0;
  const rootMatches = privateRootsSupplied
    ? rootsEqual(computed.computedRoot, expectedRoot)
    : rootsEqual(computed.publicOnlyRoot, expectedRoot);

  const leafCountComparable = expectedLeafCount !== null;
  const leafCountMatches = expectedLeafCount === null
    ? null
    : computed.leafCount === expectedLeafCount;

  const leafCheck: CheckResult = leafCountComparable
    ? {
        ok: leafCountMatches,
        ...(leafCountMatches ? {} : {
          detail: `expected ${expectedLeafCount}, computed ${computed.leafCount}`,
        }),
      }
    : {
        ok: null,
        detail: options.rpcUrl
          ? "not_stored_on_chain_for_historical_state"
          : "not_provided",
      };

  const merkleCheck: CheckResult = {
    ok: rootMatches,
    ...(rootMatches ? {} : {
      detail: privateRootsSupplied
        ? "private roots did not reproduce the expected root"
        : "public-only root did not reproduce the expected root",
    }),
  };

  checks = {
    ...checks,
    leaf_count: leafCheck,
    merkle_root: merkleCheck,
  };

  if (privateRootsSupplied && rootMatches) {
    warnings.push("Private roots match the commitment; private content was not inspected.");
  }
  if (privateRootsSupplied && !rootMatches) {
    warnings.push("Private roots were supplied but did not reproduce the expected root.");
  }
  if (!privateRootsSupplied && rootMatches && hasPrivate) {
    warnings.push(
      "Manifest declared has_private: true, but the payload matches the public-only sentinel root.",
    );
  }
  if (!privateRootsSupplied && !rootMatches && hasPrivate) {
    warnings.push(
      "The public-only root did not match and has_private is true; supply private_roots.json to verify the private commitment.",
    );
  }
  if (!privateRootsSupplied && !rootMatches && !hasPrivate) {
    warnings.push(
      "Root mismatch. If this KA has private content, supply private_roots.json; otherwise the payload does not match.",
    );
  }

  let status: VerdictStatus;
  if (rootMatches && (leafCountMatches === null || leafCountMatches)) {
    status = verifiedStatusFor(mode);
  } else if (!privateRootsSupplied && !rootMatches && hasPrivate) {
    status = "private_content_unavailable";
  } else {
    status = "content_mismatch";
  }

  if (options.manifest && options.payloadHashOk === false) {
    status = "content_mismatch";
    warnings.push("public.nq does not match the manifest payload_sha256.");
  }

  if (status === "pack_consistent_offline" || status === "local_root_match_offline") {
    checks.on_chain_root = SKIPPED_OFFLINE;
    checks.contract_version = SKIPPED_OFFLINE;
  }

  return makeVerdict({
    mode,
    options,
    payloadSource,
    payloadPath,
    status,
    chain: identity.chainId,
    kaId: resolvedKaId.toString(),
    kaNumber: resolvedKaNumber?.toString() ?? null,
    stateIndex,
    isLatest,
    expectedRoot,
    computedRoot: privateRootsSupplied ? computed.computedRoot : computed.publicOnlyRoot,
    expectedLeafCount,
    computedLeafCount: computed.leafCount,
    leafCountComparable,
    publisher,
    author,
    timestamp,
    contractVersion,
    rpcUrl,
    checks,
    warnings,
    payload: payloadInfo,
  });
}

function inferMode(options: VerifyOptions): VerificationMode {
  if (options.rpcUrl) return "on_chain";
  if (options.expectedRoot) return "offline_expected_root";
  if (options.manifest) return "offline_pack";
  return "offline_expected_root";
}

function verifiedStatusFor(mode: VerificationMode): VerdictStatus {
  if (mode === "on_chain") return "verified_on_chain";
  if (mode === "offline_pack") return "pack_consistent_offline";
  return "local_root_match_offline";
}

function offlineChecks(mode: VerificationMode): Pick<VerdictChecks, "contract_version" | "on_chain_root"> {
  if (mode === "on_chain") {
    return {
      contract_version: { ok: null, detail: "not_evaluated" },
      on_chain_root: { ok: null, detail: "not_evaluated" },
    };
  }
  return { contract_version: SKIPPED_OFFLINE, on_chain_root: SKIPPED_OFFLINE };
}

function checksWith(partial: Partial<VerdictChecks>): VerdictChecks {
  return {
    ual_parse: partial.ual_parse ?? { ok: null, detail: "not_evaluated" },
    contract_version: partial.contract_version ?? { ok: null, detail: "not_evaluated" },
    payload_hash: partial.payload_hash ?? { ok: null, detail: "not_evaluated" },
    leaf_count: partial.leaf_count ?? { ok: null, detail: "not_evaluated" },
    merkle_root: partial.merkle_root ?? { ok: null, detail: "not_evaluated" },
    on_chain_root: partial.on_chain_root ?? { ok: null, detail: "not_evaluated" },
  };
}

function payloadHashCheck(options: VerifyOptions): CheckResult {
  if (!options.manifest) return { ok: null, detail: "no_manifest" };
  if (options.payloadHashOk === undefined) return { ok: null, detail: "not_checked" };
  return { ok: options.payloadHashOk };
}

function safeNormalizeRoot(value: string): string {
  try {
    return normalizeRoot(value);
  } catch (error) {
    throw new Error(`Invalid expected root: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseKaIdOverride(value: string): bigint {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error("ka_id override must be a canonical decimal string");
  }
  const parsed = BigInt(value);
  if (parsed > (1n << 256n) - 1n) {
    throw new Error("ka_id override exceeds uint256");
  }
  return parsed;
}

function mapOnChainError(
  error: unknown,
  _identity: UalIdentity,
): {
  status: VerdictStatus;
  detail: string;
  contractVersion: CheckResult;
  onChainRoot: CheckResult;
  resolvedContractVersion: string | null;
} {
  if (error instanceof NotFoundOnChainError) {
    return {
      status: "not_found_on_chain",
      detail: error.message,
      contractVersion: error.contractVersion
        ? { ok: true }
        : { ok: null, detail: "not_reached" },
      onChainRoot: { ok: false, detail: "not_found" },
      resolvedContractVersion: error.contractVersion,
    };
  }
  if (error instanceof UnsupportedContractVersionError) {
    return {
      status: "unsupported_version",
      detail: error.message,
      contractVersion: { ok: false, detail: error.version },
      onChainRoot: { ok: null, detail: "skipped_unsupported_version" },
      resolvedContractVersion: error.version,
    };
  }
  if (error instanceof AmbiguousUalError) {
    return {
      status: "invalid_ual",
      detail: error.message,
      contractVersion: error.contractVersion
        ? { ok: true }
        : { ok: null, detail: "not_reached" },
      onChainRoot: { ok: null, detail: "ambiguous_ual" },
      resolvedContractVersion: error.contractVersion,
    };
  }
  if (error instanceof ChainMismatchError) {
    return {
      status: "data_unavailable",
      detail: error.message,
      contractVersion: { ok: null, detail: "not_reached" },
      onChainRoot: { ok: null, detail: "chain_mismatch" },
      resolvedContractVersion: null,
    };
  }
  if (error instanceof RpcError) {
    return {
      status: "data_unavailable",
      detail: error.message,
      contractVersion: { ok: null, detail: "rpc_error" },
      onChainRoot: { ok: null, detail: "rpc_error" },
      resolvedContractVersion: null,
    };
  }
  return {
    status: "data_unavailable",
    detail: `On-chain verification failed: ${error instanceof Error ? error.message : String(error)}`,
    contractVersion: { ok: null, detail: "rpc_error" },
    onChainRoot: { ok: null, detail: "rpc_error" },
    resolvedContractVersion: null,
  };
}

interface MakeVerdictInput {
  mode: VerificationMode;
  options: VerifyOptions;
  payloadSource: PayloadInfo["source"];
  payloadPath: string;
  status: VerdictStatus;
  chain: string;
  kaId: string | null;
  kaNumber: string | null;
  stateIndex?: number | null;
  isLatest?: boolean | null;
  expectedRoot?: string | null;
  computedRoot?: string | null;
  expectedLeafCount?: number | null;
  computedLeafCount?: number | null;
  leafCountComparable?: boolean;
  publisher?: string | null;
  author?: string | null;
  timestamp?: string | null;
  contractVersion?: string | null;
  rpcUrl?: string | null;
  checks: VerdictChecks;
  warnings: string[];
  payload?: PayloadInfo;
}

function makeVerdict(input: MakeVerdictInput): VerdictV1 {
  return {
    schema: "dkg-verify/v1",
    status: input.status,
    verification_mode: input.mode,
    ual: input.options.ual,
    chain: input.chain,
    ka_id: input.kaId,
    ka_number: input.kaNumber,
    state_index: input.stateIndex ?? null,
    is_latest: input.isLatest ?? null,
    expected_root: input.expectedRoot ?? null,
    computed_root: input.computedRoot ?? null,
    expected_leaf_count: input.expectedLeafCount ?? null,
    computed_leaf_count: input.computedLeafCount ?? null,
    leaf_count_comparable: input.leafCountComparable ?? false,
    publisher: input.publisher ?? null,
    author: input.author ?? null,
    author_attested: input.author !== null && input.author !== undefined,
    timestamp: input.timestamp ?? null,
    contract_version: input.contractVersion ?? null,
    rpc_url: input.rpcUrl ?? null,
    payload: input.payload ?? {
      source: input.payloadSource,
      path: input.payloadPath,
      triple_count: 0,
      blank_nodes_skolemized: 0,
    },
    checks: input.checks,
    warnings: input.warnings,
  };
}
