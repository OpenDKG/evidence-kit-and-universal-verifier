import { keccak_256 } from "@noble/hashes/sha3.js";
import type { ChainConfig, OnChainRoot, OnChainState, UalCandidate, UalIdentity } from "./types.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const MAX_HISTORY_ENTRIES = 10_000;

export class RpcError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RpcError";
    this.code = code;
  }
}

export class ChainMismatchError extends RpcError {
  constructor(expected: number, actual: number) {
    super(
      "ChainMismatch",
      `RPC reports chain id ${actual}, but the pinned UAL chain requires ${expected}`,
    );
  }
}

export class UnsupportedContractVersionError extends RpcError {
  readonly version: string;

  constructor(version: string) {
    super(
      "UnsupportedContractVersion",
      `DKGKnowledgeAssets version ${version} is not a supported 10.1.x release`,
    );
    this.version = version;
  }
}

export class NotFoundOnChainError extends RpcError {
  readonly contractVersion: string | null;

  constructor(kaId: bigint, contractVersion: string | null = null) {
    super("NotFoundOnChain", `No Merkle root is stored for KA id ${kaId.toString()}`);
    this.contractVersion = contractVersion;
  }
}

export class AmbiguousUalError extends RpcError {
  readonly contractVersion: string | null;

  constructor(ual: string, contractVersion: string | null = null) {
    super(
      "AmbiguousUal",
      `UAL ${ual} addresses the legacy storage contract and matches both a legacy and a rootless KA; refusing to guess`,
    );
    this.contractVersion = contractVersion;
  }
}

export interface RpcClientOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface MerkleRootRecord {
  publisher: string;
  root: string;
  timestamp: bigint;
}

export class RpcClient {
  readonly url: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private nextId = 1;

  constructor(url: string, options: RpcClientOptions = {}) {
    const fetchImpl = options.fetch
      ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
    if (typeof fetchImpl !== "function") {
      throw new RpcError("FetchUnavailable", "No fetch implementation is available");
    }
    this.url = url;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async request(method: string, params: unknown[]): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    let body: unknown;
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: this.nextId++, method, params }),
          signal: controller.signal,
        });
      } catch (cause) {
        throw new RpcError(
          "RpcNetworkError",
          `RPC request failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          { cause },
        );
      }

      if (!response.ok) {
        throw new RpcError("RpcHttpError", `RPC returned HTTP ${response.status}`);
      }

      try {
        body = await response.json();
      } catch (cause) {
        if (controller.signal.aborted) {
          throw new RpcError("RpcNetworkError", "RPC response body timed out", { cause });
        }
        throw new RpcError("RpcInvalidJson", "RPC returned invalid JSON", { cause });
      }
    } finally {
      clearTimeout(timeout);
    }

    if (!body || typeof body !== "object") {
      throw new RpcError("RpcInvalidResponse", "RPC returned an invalid JSON-RPC envelope");
    }

    const envelope = body as {
      result?: unknown;
      error?: { code?: number; message?: string; data?: unknown };
    };

    if (envelope.error) {
      throw new RpcError(
        "RpcCallError",
        `RPC error ${envelope.error.code ?? "unknown"}: ${envelope.error.message ?? "unknown error"}`,
      );
    }
    if (!("result" in envelope)) {
      throw new RpcError("RpcInvalidResponse", "RPC response has neither result nor error");
    }
    return envelope.result;
  }

  async ethChainId(): Promise<number> {
    const result = await this.request("eth_chainId", []);
    if (typeof result !== "string" || !/^0x[0-9a-fA-F]+$/.test(result)) {
      throw new RpcError("RpcInvalidResponse", "eth_chainId returned a non-hex quantity");
    }
    return Number(BigInt(result));
  }

  async ethCall(to: string, data: string): Promise<string> {
    const result = await this.request("eth_call", [{ to, data }, "latest"]);
    if (typeof result !== "string" || !/^0x[0-9a-fA-F]*$/.test(result)) {
      throw new RpcError("RpcInvalidResponse", "eth_call returned a non-hex result");
    }
    return result;
  }

  async getVersion(contract: string): Promise<string> {
    return decodeString(await this.ethCall(contract, SELECTORS.version));
  }

  async getMerkleLeafCount(contract: string, kaId: bigint): Promise<number> {
    const result = await this.ethCall(contract, SELECTORS.getMerkleLeafCount + encodeWord(kaId));
    return Number(decodeUint(result, 0));
  }

  async getMerkleRoots(contract: string, kaId: bigint): Promise<MerkleRootRecord[]> {
    const result = await this.ethCall(contract, SELECTORS.getMerkleRoots + encodeWord(kaId));
    return decodeMerkleRootArray(result);
  }

  async getMerkleRootAuthorByIndex(contract: string, kaId: bigint, index: number): Promise<string> {
    const result = await this.ethCall(
      contract,
      SELECTORS.getMerkleRootAuthorByIndex + encodeWord(kaId) + encodeWord(BigInt(index)),
    );
    return decodeAddress(result, 0);
  }
}

function selector(signature: string): string {
  return `0x${bytesToHex(keccak_256(new TextEncoder().encode(signature))).slice(0, 8)}`;
}

const SELECTORS = Object.freeze({
  version: selector("version()"),
  getMerkleLeafCount: selector("getMerkleLeafCount(uint256)"),
  getMerkleRoots: selector("getMerkleRoots(uint256)"),
  getMerkleRootAuthorByIndex: selector("getMerkleRootAuthorByIndex(uint256,uint256)"),
});

export const RPC_SELECTORS = SELECTORS;
export const RPC_SELECTOR_SIGNATURES = Object.freeze({
  version: "version()",
  getMerkleLeafCount: "getMerkleLeafCount(uint256)",
  getMerkleRoots: "getMerkleRoots(uint256)",
  getMerkleRootAuthorByIndex: "getMerkleRootAuthorByIndex(uint256,uint256)",
});

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

const MAX_UINT256 = (1n << 256n) - 1n;

export function encodeWord(value: bigint): string {
  if (value < 0n || value > MAX_UINT256) {
    throw new RangeError("ABI uint256 value is out of range");
  }
  return value.toString(16).padStart(64, "0");
}

function strip0x(value: string): string {
  return value.startsWith("0x") || value.startsWith("0X") ? value.slice(2) : value;
}

function word(data: string, index: number): string {
  const start = index * 64;
  const value = data.slice(start, start + 64);
  if (value.length !== 64) throw new RpcError("RpcInvalidResponse", "ABI data is truncated");
  return value;
}

function decodeUint(hex: string, index: number): bigint {
  return BigInt(`0x${word(strip0x(hex), index)}`);
}

function decodeAddress(hex: string, index: number): string {
  const value = word(strip0x(hex), index);
  return `0x${value.slice(24)}`.toLowerCase();
}

function decodeString(hex: string): string {
  const data = strip0x(hex);
  const offset = Number(BigInt(`0x${word(data, 0)}`)) * 2;
  if (!Number.isSafeInteger(offset) || offset + 64 > data.length) {
    throw new RpcError("RpcInvalidResponse", "ABI string offset is out of range");
  }
  const length = Number(BigInt(`0x${data.slice(offset, offset + 64)}`)) * 2;
  if (!Number.isSafeInteger(length) || offset + 64 + length > data.length) {
    throw new RpcError("RpcInvalidResponse", "ABI string length is out of range");
  }
  const bytes = new Uint8Array(length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(data.slice(offset + 64 + i * 2, offset + 64 + i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}

function decodeMerkleRootArray(hex: string): MerkleRootRecord[] {
  const data = strip0x(hex);
  const offsetBytes = Number(BigInt(`0x${word(data, 0)}`));
  if (!Number.isSafeInteger(offsetBytes)) {
    throw new RpcError("RpcInvalidResponse", "ABI array offset is out of range");
  }
  const offset = offsetBytes * 2;
  if (offset + 64 > data.length) {
    throw new RpcError("RpcInvalidResponse", "ABI array offset exceeds the payload");
  }
  const length = Number(BigInt(`0x${data.slice(offset, offset + 64)}`));
  if (!Number.isSafeInteger(length) || length < 0 || length > MAX_HISTORY_ENTRIES) {
    throw new RpcError("RpcInvalidResponse", "ABI array length is invalid or unreasonable");
  }
  if (offset + 64 + length * 192 > data.length) {
    throw new RpcError("RpcInvalidResponse", "ABI array is truncated");
  }

  const roots: MerkleRootRecord[] = [];
  for (let i = 0; i < length; i++) {
    const base = offset + 64 + i * 192;
    const publisher = `0x${data.slice(base + 24, base + 64)}`.toLowerCase();
    const root = `0x${data.slice(base + 64, base + 128)}`.toLowerCase();
    const timestamp = BigInt(`0x${data.slice(base + 128, base + 192)}`);
    roots.push({ publisher, root, timestamp });
  }
  return roots;
}

function timestampToIso(timestamp: bigint): string | null {
  if (timestamp === 0n) return null;
  const millis = Number(timestamp) * 1000;
  if (!Number.isFinite(millis) || millis < 0 || millis > 8_640_000_000_000_000) return null;
  return new Date(millis).toISOString();
}

export interface VerifiedChainContract {
  evmChainId: number;
  contractVersion: string;
}

export interface ReadOnChainStateOptions {
  verified?: VerifiedChainContract;
  /**
   * When set, only fetch `getMerkleRootAuthorByIndex` for this index (or `"latest"`),
   * avoiding N+1 RPC calls for long histories during single-state verification.
   */
  onlyAuthorForIndex?: number | "latest";
}

export async function verifyChainAndContract(
  client: RpcClient,
  chain: ChainConfig,
): Promise<VerifiedChainContract> {
  const actualChainId = await client.ethChainId();
  if (actualChainId !== chain.evmChainId) {
    throw new ChainMismatchError(chain.evmChainId, actualChainId);
  }

  const contractVersion = await client.getVersion(chain.dkgKnowledgeAssets);
  if (!/^10\.1\.\d+$/.test(contractVersion)) {
    throw new UnsupportedContractVersionError(contractVersion);
  }

  return { evmChainId: actualChainId, contractVersion };
}

export async function readOnChainState(
  client: RpcClient,
  chain: ChainConfig,
  kaId: bigint,
  options: ReadOnChainStateOptions = {},
): Promise<OnChainState> {
  const { evmChainId: actualChainId, contractVersion } =
    options.verified ?? (await verifyChainAndContract(client, chain));

  const records = await client.getMerkleRoots(chain.dkgKnowledgeAssets, kaId);
  if (records.length === 0) {
    throw new NotFoundOnChainError(kaId, contractVersion);
  }

  const latestLeafCount = await client.getMerkleLeafCount(chain.dkgKnowledgeAssets, kaId);
  const targetAuthorIndex =
    options.onlyAuthorForIndex === "latest"
      ? records.length - 1
      : typeof options.onlyAuthorForIndex === "number"
        ? options.onlyAuthorForIndex
        : null;

  const authors: (string | null)[] = new Array(records.length).fill(null);
  if (targetAuthorIndex !== null) {
    if (targetAuthorIndex >= 0 && targetAuthorIndex < records.length) {
      const authorAddress = await client.getMerkleRootAuthorByIndex(
        chain.dkgKnowledgeAssets,
        kaId,
        targetAuthorIndex,
      );
      authors[targetAuthorIndex] = authorAddress === ZERO_ADDRESS ? null : authorAddress;
    }
  } else {
    const batchSize = 8;
    for (let start = 0; start < records.length; start += batchSize) {
      const end = Math.min(start + batchSize, records.length);
      const batch = await Promise.all(
        Array.from({ length: end - start }, (_, offset) =>
          client.getMerkleRootAuthorByIndex(chain.dkgKnowledgeAssets, kaId, start + offset),
        ),
      );
      for (let offset = 0; offset < batch.length; offset++) {
        const addr = batch[offset] as string;
        authors[start + offset] = addr === ZERO_ADDRESS ? null : addr;
      }
    }
  }

  const roots: OnChainRoot[] = records.map((record, index) => ({
    index,
    root: record.root,
    publisher: record.publisher,
    author: authors[index] ?? null,
    timestamp: timestampToIso(record.timestamp),
    leafCount: index === records.length - 1 ? latestLeafCount : null,
  }));

  return {
    chainId: chain.chainId,
    evmChainId: actualChainId,
    contractVersion,
    roots,
    latestLeafCount,
    rpcUrl: client.url,
  };
}

/**
 * Resolve the one on-chain KA id denoted by a UAL.
 *
 * For a storage-contract locator, the UAL can denote a legacy id and a packed
 * rootless id. Probe both and fail closed if both have roots.
 */
export async function resolveOnChainKaId(
  client: RpcClient,
  identity: UalIdentity,
  verified?: VerifiedChainContract,
): Promise<UalCandidate> {
  if (!identity.legacyAmbiguous || identity.candidates.length === 1) {
    return identity.candidates[0] as UalCandidate;
  }

  const checked = verified ?? (await verifyChainAndContract(client, identity.chain));

  const matches: UalCandidate[] = [];
  for (const candidate of identity.candidates) {
    const records = await client.getMerkleRoots(identity.chain.dkgKnowledgeAssets, candidate.kaId);
    if (records.length > 0) matches.push(candidate);
  }

  if (matches.length === 0) {
    throw new NotFoundOnChainError(identity.kaId, checked.contractVersion);
  }
  if (matches.length > 1) {
    throw new AmbiguousUalError(identity.ual, checked.contractVersion);
  }
  return matches[0] as UalCandidate;
}
