import { CHAINS } from "./chains.js";
import type { ChainConfig, ChainConfigMap, UalCandidate, UalIdentity } from "./types.js";

export const MAX_KA_NUMBER = (1n << 96n) - 1n;
export const MAX_UINT256 = (1n << 256n) - 1n;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const UAL_RE =
  /^did:dkg:([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)\/(0x[0-9a-fA-F]{40})\/(0|[1-9][0-9]*)$/;

export type UalErrorCode =
  | "InvalidUalFormat"
  | "UnsupportedChain"
  | "KaIdOverflow"
  | "ZeroAuthor"
  | "KaNumberOutOfRange";

export class UalError extends Error {
  readonly code: UalErrorCode;

  constructor(code: UalErrorCode, message: string) {
    super(message);
    this.name = "UalError";
    this.code = code;
  }
}

/**
 * Parse a DKG V10 UAL.
 *
 * The canonical builder uses:
 *   legacy:   did:dkg:<chain>/<storageAddress>/<kaId>        when kaId >> 96 == 0
 *   rootless: did:dkg:<chain>/<authorAddress>/<kaNumber>     otherwise
 *
 * A locator that is one of the pinned storage addresses is ambiguous for a
 * nonzero number: the same UAL can denote a legacy id or a packed rootless id.
 * We return both candidates and let the caller resolve them against the chain.
 */
export function parseUal(rawUal: string, chains: ChainConfigMap = CHAINS): UalIdentity {
  if (typeof rawUal !== "string" || rawUal.length === 0 || rawUal.length > 512) {
    throw new UalError("InvalidUalFormat", "UAL must be a non-empty string of at most 512 characters");
  }

  const match = UAL_RE.exec(rawUal);
  if (!match) {
    throw new UalError(
      "InvalidUalFormat",
      "UAL must match did:dkg:<chain>/<0x-address>/<canonical-decimal>",
    );
  }

  const [, rawChainId, rawLocator, rawNumber] = match;
  const chainId = rawChainId as string;
  const locator = (rawLocator as string).toLowerCase();
  const number = BigInt(rawNumber as string);

  if (number > MAX_UINT256) {
    throw new UalError("KaIdOverflow", "UAL number exceeds uint256");
  }

  const chain = chains[chainId];
  if (!chain) {
    throw new UalError("UnsupportedChain", `Unsupported UAL chain: ${chainId}`);
  }

  const isLegacyStorage = chain.legacyStorageAddresses.has(locator);

  if (isLegacyStorage && number > 0n) {
    if (number > MAX_KA_NUMBER) {
      const legacy: UalCandidate = { mode: "legacy", kaId: number, kaNumber: null };
      return makeIdentity(rawUal, chain, locator, legacy, false, [legacy]);
    }

    const legacy: UalCandidate = { mode: "legacy", kaId: number, kaNumber: null };
    const rootless: UalCandidate = {
      mode: "rootless",
      kaId: (BigInt(locator) << 96n) | number,
      kaNumber: number,
    };
    return makeIdentity(rawUal, chain, locator, legacy, true, [legacy, rootless]);
  }

  if (locator === ZERO_ADDRESS) {
    throw new UalError("ZeroAuthor", "Rootless UAL author must not be the zero address");
  }

  if (number > MAX_KA_NUMBER) {
    throw new UalError("KaNumberOutOfRange", "Rootless KA number exceeds the uint96 field");
  }

  const rootless: UalCandidate = {
    mode: "rootless",
    kaId: (BigInt(locator) << 96n) | number,
    kaNumber: number,
  };
  return makeIdentity(rawUal, chain, locator, rootless, false, [rootless]);
}

function makeIdentity(
  ual: string,
  chain: ChainConfig,
  locator: string,
  selected: UalCandidate,
  legacyAmbiguous: boolean,
  candidates: UalCandidate[],
): UalIdentity {
  return Object.freeze({
    ual,
    chainId: chain.chainId,
    locator,
    mode: selected.mode,
    kaId: selected.kaId,
    kaNumber: selected.kaNumber,
    legacyAmbiguous,
    candidates: Object.freeze(candidates.map((candidate) => Object.freeze(candidate))),
    chain,
  });
}
