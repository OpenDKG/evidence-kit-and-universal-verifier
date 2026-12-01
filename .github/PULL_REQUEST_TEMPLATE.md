## What changed

<!-- Short summary. -->

## Protocol evidence

<!-- For any protocol-visible change: file + line + pinned commit in
docs/PROTOCOL_NOTES.md, and the golden vector or fixture that proves it. -->

- [ ] No protocol rule was reimplemented outside the pinned upstream package.
- [ ] A golden vector or real fixture covers the change.
- [ ] Offline paths still never return `verified_on_chain`.

## Checks

- [ ] `pnpm build`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm phase0:spike`
- [ ] If network is available: `pnpm verify:live`

## Trust boundary

<!-- Did this change any claim the product makes, any warning, or any display
rule? Link docs/TRUST_MODEL.md if it did. -->
