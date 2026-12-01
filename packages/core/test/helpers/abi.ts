import { keccak_256 } from "@noble/hashes/sha3.js";

export function selector(signature: string): string {
  return `0x${hex(keccak_256(new TextEncoder().encode(signature))).slice(0, 8)}`;
}

export const SELECTORS = {
  version: selector("version()"),
  getMerkleRoots: selector("getMerkleRoots(uint256)"),
  getMerkleLeafCount: selector("getMerkleLeafCount(uint256)"),
  getMerkleRootAuthorByIndex: selector("getMerkleRootAuthorByIndex(uint256,uint256)"),
} as const;

export function encodeUint(value: bigint | number): string {
  return BigInt(value).toString(16).padStart(64, "0");
}

export function encodeAddress(address: string): string {
  return `${"0".repeat(24)}${address.toLowerCase().replace(/^0x/, "")}`;
}

export function encodeBytes32(value: string): string {
  return value.toLowerCase().replace(/^0x/, "").padStart(64, "0");
}

export function encodeString(value: string): string {
  const bytes = new TextEncoder().encode(value);
  const data = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const padded = data.padEnd(Math.ceil(data.length / 64) * 64, "0");
  return `0x${encodeUint(32)}${encodeUint(bytes.length)}${padded}`;
}

export interface MockRoot {
  root: string;
  publisher: string;
  timestamp: number;
  author?: string;
}

export function encodeMerkleRoots(records: readonly MockRoot[]): string {
  const body = records
    .map((record) => `${encodeAddress(record.publisher)}${encodeBytes32(record.root)}${encodeUint(record.timestamp)}`)
    .join("");
  return `0x${encodeUint(32)}${encodeUint(records.length)}${body}`;
}

export function decodeAddressArg(data: string, index = 0): string {
  const body = data.replace(/^0x/, "");
  const start = index * 64;
  return `0x${body.slice(start + 24, start + 64)}`;
}

export function decodeUintArg(data: string, index = 0): bigint {
  const body = data.replace(/^0x/, "");
  const start = index * 64;
  return BigInt(`0x${body.slice(start, start + 64)}`);
}

export interface MockRpcOptions {
  chainId: number;
  version: string;
  roots?: readonly MockRoot[];
  rootsByKaId?: Readonly<Record<string, readonly MockRoot[]>>;
  leafCount?: number;
  authors?: Readonly<Record<string, string>>;
}

export function mockFetch(options: MockRpcOptions): typeof fetch {
  return async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as {
      id: number;
      method: string;
      params: unknown[];
    };

    let result: unknown;

    if (request.method === "eth_chainId") {
      result = `0x${options.chainId.toString(16)}`;
    } else if (request.method === "eth_call") {
      const call = request.params[0] as { to: string; data: string };
      const data = call.data;
      if (data.startsWith(SELECTORS.version)) {
        result = encodeString(options.version);
      } else if (data.startsWith(SELECTORS.getMerkleRoots)) {
        const kaId = decodeUintArg(data.slice(10)).toString();
        const roots = options.rootsByKaId?.[kaId] ?? options.roots ?? [];
        result = encodeMerkleRoots(roots);
      } else if (data.startsWith(SELECTORS.getMerkleLeafCount)) {
        result = `0x${encodeUint(options.leafCount ?? 0)}`;
      } else if (data.startsWith(SELECTORS.getMerkleRootAuthorByIndex)) {
        const kaId = decodeUintArg(data.slice(10)).toString();
        const index = Number(decodeUintArg(data.slice(10 + 64)));
        const author = options.authors?.[`${kaId}:${index}`];
        result = author ? `0x${encodeAddress(author)}` : `0x${encodeAddress("0x0000000000000000000000000000000000000000")}`;
      } else {
        throw new Error(`unexpected eth_call data ${data}`);
      }
    } else {
      throw new Error(`unexpected RPC method ${request.method}`);
    }

    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: request.id, result }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
