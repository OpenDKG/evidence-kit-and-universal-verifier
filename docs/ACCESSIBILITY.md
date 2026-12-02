# Accessibility notes

## Automated

`pnpm smoke:a11y` injects axe-core into the demo and `<verify-proof>` pages and
runs the WCAG 2 A/AA rules. Both pages report **0 serious/critical violations**.

## Manual checks performed

- **Skip link**: the first Tab focuses **Skip to content**; it links to
  `<main id="main" tabindex="-1">`.
- **Focus visible**: buttons, links, inputs, selects, and tab controls have a
  visible focus ring.
- **Tabs**: the tablist uses roving tabindex. Only the selected tab is in the
  Tab order; ArrowLeft/ArrowRight/Home/End move focus and select a tab.
- **Keyboard activation**: the drop zone responds to Enter/Space; all actions
  are native buttons.
- **Labels**: every input is wrapped in a label; file inputs have visible
  labels; errors and results use `role="status"` / `aria-live`.
- **Mobile**: at 390 px there is no horizontal overflow.
- **Motion**: no essential information depends on animation.
- **Color**: primary, muted, success, warning, and error text were checked by
  eye and by axe-core contrast rules.

## Not done

- A full screen-reader session (NVDA or VoiceOver).
- Browser zoom at 200% and Windows High Contrast mode.
- A formal WCAG audit by a third party.

These remain release-quality follow-ups, not blockers for the alpha.
