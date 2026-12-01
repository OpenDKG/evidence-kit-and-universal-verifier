# Security policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability.

Use GitHub's private vulnerability reporting for
`OpenDKG/evidence-kit-and-universal-verifier`, or contact the maintainers
through the OpenDKG organization.

Please include:

- affected component and version;
- a minimal reproduction;
- expected and actual behavior;
- whether the issue can cause a false `verified_on_chain` verdict.

## Scope

The highest-severity issues are:

- false positives (a tampered payload reported as verified);
- false negatives caused by a valid payload being rejected;
- ZIP path traversal, ZIP bombs, or arbitrary file access;
- unintended network uploads of payload bytes;
- acceptance of a wrong chain, wrong contract, or unsupported contract version;
- incorrect UAL identity resolution;
- any path that returns `verified_on_chain` without a live RPC check.
