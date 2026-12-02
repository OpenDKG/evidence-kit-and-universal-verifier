# Trust model

## The claim

A verification verdict answers exactly one question:

> Does the supplied payload hash to the commitment that the selected source
> reports for this Knowledge Asset at this state index?

The source is one of:

- the pinned `DKGKnowledgeAssets` contract, read through a caller-selected RPC;
- an unsigned `manifest.json` inside a `pack.zip`;
- a caller-supplied `--expected-root`.

## What each mode proves

| Mode | What is proven | What is not proven |
| :--- | :--- | :--- |
| `verified_on_chain` | Payload + supplied private roots match the live contract root at the selected index, and the contract reports a `10.1.x` version | Factual truth; publisher honesty; that history was never rewritten |
| `pack_consistent_offline` | Payload matches the unsigned manifest inside the pack | Anything on-chain; the manifest can be edited together with the payload |
| `local_root_match_offline` | Payload matches a root the caller already trusts | That the root came from a chain or an honest source |

## Adversaries considered

1. **A tampered payload.** The verifier must return `content_mismatch`.
2. **A malicious pack.** Path traversal, absolute paths, symlinks, duplicate
   names, oversized entries, ZIP bombs, and a mismatched `payload_sha256` must
   all fail closed.
3. **A wrong chain or contract.** `eth_chainId` must match the pinned chain
   config; the contract address comes from the pinned config, never from the
   UAL locator alone.
4. **An unsupported contract.** `DKGKnowledgeAssets.version()` must be
   `10.1.x`.
5. **A dishonest RPC.** The tool cannot detect a lying RPC. The verdict records
   the RPC URL and the warning "root reported by <RPC>". For high-assurance
   audits, use your own node and pin a block number.
6. **A privileged history rewrite.** `setMerkleRoots` and `popMerkleRoot` can
   change stored roots. Current-state reads cannot prove absence of rewrites.
7. **Private-content inference.** The verifier never infers private content from
   a matching leaf count. It either receives private sub-roots or reports
   `private_content_unavailable`.
8. **Payload exfiltration.** The browser app performs zero uploads. Only RPC
   requests containing a `kaId` leave the browser. A public RPC learns which KA
   you queried.
9. **Malicious RDF.** Parsing is bounded; oversized literals, malformed lines,
   mixed skolem/blank-node input, and reserved-namespace abuse fail closed.

## Explicit non-goals

- Indexing or reverse lookup from a file hash to a UAL.
- Proving that a statement was true before it was anchored.
- Proving that a publisher is honest.
- Replacing a DKG node, a block explorer, or a legal audit.
- Default C2PA trust-list decisions (Phase 3 trust-list evaluation is opt-in and off by default).

## Display rules

- Green is reserved for `verified_on_chain`.
- Blue/neutral is used for offline consistency modes.
- Red is used for `content_mismatch`, `not_found_on_chain`, and `invalid_ual`.
- Amber/grey is used for `private_content_unavailable`, `data_unavailable`, and
  `unsupported_version`.
- The phrase "file is authentic" is forbidden. The correct phrase is
  "fingerprint literal found in verified KA" (Phase 3 only).
