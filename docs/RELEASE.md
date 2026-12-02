# Release checklist

> **Current decision:** publishing is deferred. This repository is a
> demo/source preview. Do not publish npm packages until the OpenDKG npm scope
> is confirmed and a release is explicitly approved.

## Before tagging

- [ ] `pnpm install --frozen-lockfile`
- [ ] `pnpm build`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm pack:check`
- [ ] `pnpm phase0:spike`
- [ ] `pnpm verify:live` (network)
- [ ] `pnpm smoke:firefox` (network + running demo + Playwright Firefox)
- [ ] `pnpm smoke:a11y` (running demo + Playwright Firefox)
- [ ] `pnpm smoke:c2pa` (running demo + Playwright Firefox)
- [ ] `git diff --exit-code -- packages/core/test/vectors`
- [ ] Confirm the `@opendkg` npm scope belongs to the organization.

## Version

This repository starts at `0.1.0`. Until the API is stable, use a pre-release
tag such as `v0.1.0-alpha.1`.

## Publish order

1. `@opendkg/evidence-core`
2. `@opendkg/verify-proof`
3. `@opendkg/evidence-cli`

The CLI depends on the core package by version at publish time; the Web
Component bundles its own copy of the core.

## After publishing

- [ ] Create the GitHub release from `CHANGELOG.md`.
- [ ] Deploy the demo using `docs/DEPLOY.md`.
- [ ] Verify the published package tarballs install in a clean directory.
- [ ] Re-run the live checks against the published CLI.

## Trust boundary

Do not describe a release as proof of factual truth, publisher honesty, or
historical immutability. The verifier proves a payload-to-commitment match at a
selected state index.
