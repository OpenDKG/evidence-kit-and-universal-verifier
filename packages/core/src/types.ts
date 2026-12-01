/** A single RDF quad. IRIs are stored without angle brackets; literals keep their N-Triples lexical form. */
export interface Quad {
  subject: string;
  predicate: string;
  object: string;
  graph: string;
}

export type VerificationMode = "on_chain" | "offline_pack" | "offline_expected_root";

export type VerdictStatus =
  | "verified_on_chain"
  | "pack_consistent_offline"
  | "local_root_match_offline"
  | "content_mismatch"
  | "private_content_unavailable"
  | "not_found_on_chain"
  | "data_unavailable"
  | "unsupported_version"
  | "invalid_ual";

export interface CheckResult {
  ok: boolean | null;
  detail?: string;
}

export interface VerdictChecks {
  ual_parse: CheckResult;
  contract_version: CheckResult;
  payload_hash: CheckResult;
  leaf_count: CheckResult;
  merkle_root: CheckResult;
  on_chain_root: CheckResult;
}

export interface PayloadInfo {
  source: "pack" | "file" | "url";
  path: string;
  triple_count: number;
  blank_nodes_skolemized: number;
}

export interface VerdictV1 {
  schema: "dkg-verify/v1";
  status: VerdictStatus;
  verification_mode: VerificationMode;
  ual: string;
  chain: string;
  ka_id: string | null;
  ka_number: string | null;
  state_index: number | null;
  is_latest: boolean | null;
  expected_root: string | null;
  computed_root: string | null;
  expected_leaf_count: number | null;
  computed_leaf_count: number | null;
  leaf_count_comparable: boolean;
  publisher: string | null;
  author: string | null;
  author_attested: boolean;
  timestamp: string | null;
  contract_version: string | null;
  rpc_url: string | null;
  payload: PayloadInfo;
  checks: VerdictChecks;
  warnings: string[];
}

export interface ChainConfig {
  /** UAL chain id, for example `base:8453`. */
  chainId: string;
  /** Numeric EVM chain id, for example `8453`. */
  evmChainId: number;
  name: string;
  dkgKnowledgeAssets: string;
  knowledgeAssetsLifecycle: string;
  /** Lowercase addresses that identify the legacy sequential storage contract. */
  legacyStorageAddresses: ReadonlySet<string>;
  defaultRpcUrl: string;
  explorerUrl: string;
}

export type ChainConfigMap = Readonly<Record<string, ChainConfig>>;

export interface UalCandidate {
  mode: "legacy" | "rootless";
  kaId: bigint;
  kaNumber: bigint | null;
}

export interface UalIdentity {
  ual: string;
  chainId: string;
  locator: string;
  mode: "legacy" | "rootless";
  kaId: bigint;
  kaNumber: bigint | null;
  /** True when a storage-contract locator could denote both a legacy and a rootless KA. */
  legacyAmbiguous: boolean;
  candidates: readonly UalCandidate[];
  chain: ChainConfig;
}

export interface PackManifest {
  schema: "dkg-verify-pack/v1";
  ual: string;
  chain: string;
  state_index: number;
  expected_root: string;
  expected_leaf_count: number;
  has_private: boolean;
  payload_sha256: string;
  created_at: string;
  tool_version: string;
  /** Optional extension used only to disambiguate a legacy-storage UAL. */
  ka_id?: string;
}

export interface PackContents {
  manifest: PackManifest;
  publicNq: string;
  privateRoots: string[];
  receipt: unknown | null;
  readme: string | null;
  payloadHashOk: boolean;
  payloadSha256: string;
}

export interface OnChainRoot {
  index: number;
  root: string;
  publisher: string;
  author: string | null;
  timestamp: string | null;
  leafCount: number | null;
}

export interface OnChainState {
  chainId: string;
  evmChainId: number;
  contractVersion: string;
  roots: OnChainRoot[];
  latestLeafCount: number;
  rpcUrl: string;
}

export interface VerifyOptions {
  ual: string;
  publicNq: string;
  privateRoots?: readonly string[];
  expectedRoot?: string;
  expectedLeafCount?: number;
  stateIndex?: number;
  rpcUrl?: string;
  chains?: ChainConfigMap;
  payloadSource?: PayloadInfo["source"];
  payloadPath?: string;
  manifest?: PackManifest;
  payloadHashOk?: boolean;
  hasPrivate?: boolean;
  /** Optional override used only for offline legacy-storage disambiguation. */
  kaId?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface ParsedPayload {
  quads: Quad[];
  tripleCount: number;
  blankNodes: number;
}
