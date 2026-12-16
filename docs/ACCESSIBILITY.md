# Accessibility (WCAG 2.2 AA)

Updated 2026-12-16 (mission phases 7 and 14).

## What is checked automatically

`tests/e2e/a11y.spec.ts` injects axe-core 4.14 (pinned dev dependency) and runs the WCAG 2.0, 2.1 and 2.2 A/AA rule sets on 21 pages: the public site in English, Persian and Arabic and the signed-out app pages (market, launchpad, curves, trade, token creator, simulator). The test fails on any **serious** or **critical** violation, with reduced motion on. It runs in every e2e run.

| Run | Result |
|---|---|
| First scan, 21 pages × desktop 1280 px and phone 375 px (2026-12-16) | 4 rule failures: `label-content-name-mismatch` (language and network buttons, every page), `target-size` (doc links on `/roadmap`), `aria-hidden-focus` (duplicate ticker row on `/app/market`), `scrollable-region-focusable` (simulator tables) |
| After the fixes below (2026-12-16, `npx playwright test`) | 21 of 21 pages: 0 serious or critical violations. Full e2e suite: 219 passed |

## Fixes in this pass

| Problem | WCAG | Fix |
|---|---|---|
| Language button had the name "Language" while showing "EN"; network button had "Network" while showing "Devnet" | 2.5.3 Label in Name | The visible text is now part of the name ("Language: EN", "Network: Devnet") through screen-reader-only text |
| Documentation links on the roadmap were 16 px high | 2.5.8 Target Size (Minimum) | Links are at least 24 px high |
| The repeated half of the market ticker was hidden from screen readers but its links could still be focused | 4.1.2 / 2.4.3 | The copy is now `inert`, so it cannot be focused |
| Wide simulator tables scrolled sideways but could not be reached by keyboard | 2.1.1 Keyboard | Each scroll area takes focus and shows a focus ring |
| Roadmap status shown by colour | 1.4.1 Use of Color | Every status has its own icon and text as well as colour |

## Already in place

- `:focus-visible` outline on all controls (global style in `globals.css`).
- Reduced motion: the motion library follows the user's setting and `prefers-reduced-motion`; the ticker becomes a scroll row.
- Right-to-left layouts for Persian and Arabic with logical CSS properties; checked for horizontal overflow at 360 px in e2e tests.
- `lang` and `dir` on `<html>` per locale.

## Not verified (honest limits)

- **No manual screen-reader testing** (VoiceOver, TalkBack, NVDA) has been done. Automated rules cover only part of WCAG.
- **No testing on real iOS or Android devices.** Phone checks run in Chromium with a phone viewport (emulation), plus Firefox and WebKit desktop engines in CI.
- Signed-in pages (account, developer, admin) are covered by functional e2e tests but not by the axe scan yet. Next step: add a signed-in context to `a11y.spec.ts`.
- Charts present numbers in tables or text next to them, but chart canvases themselves have not been reviewed with assistive technology.
