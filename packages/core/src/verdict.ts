import type { VerdictStatus } from "./types.js";

export const VERDICT_SCHEMA = "dkg-verify/v1" as const;

export const VERDICT_STATUSES: readonly VerdictStatus[] = Object.freeze([
  "verified_on_chain",
  "pack_consistent_offline",
  "local_root_match_offline",
  "content_mismatch",
  "private_content_unavailable",
  "not_found_on_chain",
  "data_unavailable",
  "unsupported_version",
  "invalid_ual",
]);

export function isVerifiedStatus(status: VerdictStatus): boolean {
  return (
    status === "verified_on_chain" ||
    status === "pack_consistent_offline" ||
    status === "local_root_match_offline"
  );
}

export function isGreenStatus(status: VerdictStatus): boolean {
  return status === "verified_on_chain";
}

export function exitCodeForStatus(status: VerdictStatus): 0 | 1 | 2 {
  return isVerifiedStatus(status) ? 0 : 1;
}

export type VerdictTone = "green" | "blue" | "red" | "amber" | "grey";

export function verdictTone(status: VerdictStatus): VerdictTone {
  switch (status) {
    case "verified_on_chain":
      return "green";
    case "pack_consistent_offline":
    case "local_root_match_offline":
      return "blue";
    case "content_mismatch":
    case "not_found_on_chain":
    case "invalid_ual":
      return "red";
    case "private_content_unavailable":
      return "amber";
    case "data_unavailable":
    case "unsupported_version":
      return "grey";
  }
}

export function verdictLabel(status: VerdictStatus): string {
  switch (status) {
    case "verified_on_chain":
      return "Verified against on-chain state";
    case "pack_consistent_offline":
      return "Consistent with the offline pack";
    case "local_root_match_offline":
      return "Matches the caller-supplied root";
    case "content_mismatch":
      return "Content does not match";
    case "private_content_unavailable":
      return "Private content is unavailable";
    case "not_found_on_chain":
      return "Not found on chain";
    case "data_unavailable":
      return "Required data is unavailable";
    case "unsupported_version":
      return "Unsupported contract or pack version";
    case "invalid_ual":
      return "Invalid UAL";
  }
}
