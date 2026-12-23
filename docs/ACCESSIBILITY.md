# Accessibility (WCAG 2.2 AA)

Updated 2026-12-23 (French, the Token Hub and the community page added to the automated scan).

## What is checked automatically

`tests/e2e/a11y.spec.ts` injects axe-core 4.14 (pinned dev dependency) and runs the WCAG 2.0, 2.1 and 2.2 A/AA rule sets on 57 pages: 38 public and signed-out pages in all seven languages (site, market, launchpad, curves, sale verification, trade, copy trading, limit and DCA, scanners, token creator, simulator, trust, governance, analytics) and 19 signed-in pages with a fresh test account (overview, portfolio, Transaction Center, Creator Studio, settings, profile, notifications, support, receipts, referrals, developer, watchlists, vaults, tokens, my launches, locks, trade history, plus Persian and Arabic versions). The test fails on any **serious** or **critical** violation, with reduced motion on. It runs in every e2e run. On signed-in pages the scan waits for the notification badge, because its text is part of what the name check compares.

| Run | Result |
|---|---|
| First scan, 21 pages × desktop 1280 px and phone 375 px (2026-12-16) | 4 rule failures: `label-content-name-mismatch` (language and network buttons, every page), `target-size` (doc links on `/roadmap`), `aria-hidden-focus` (duplicate ticker row on `/app/market`), `scrollable-region-focusable` (simulator tables) |
| After the fixes below (2026-12-16, `npx playwright test`) | 21 of 21 pages: 0 serious or critical violations. Full e2e suite: 219 passed |
| Scan widened to 54 pages, signed-in pages included (2026-12-18) | 20 pages failed before fixes: `label-content-name-mismatch` (profile and notifications buttons, every signed-in page), `aria-progressbar-name`, `nested-interactive` and `target-size` (sale cards on `/app/launchpad/verify`), `scrollable-region-focusable` (market table on `/app`, seen once) |
| After the 2026-12-18 fixes | 54 of 54 pages: 0 serious or critical violations |
| French, `/ozran` and `/community` added (2026-12-23) | 57 of 57 pages: 0 serious or critical violations |

## Fixes in this pass

| Problem | WCAG | Fix |
|---|---|---|
| Language button had the name "Language" while showing "EN"; network button had "Network" while showing "Devnet" | 2.5.3 Label in Name | The visible text is now part of the name ("Language: EN", "Network: Devnet") through screen-reader-only text |
| Documentation links on the roadmap were 16 px high | 2.5.8 Target Size (Minimum) | Links are at least 24 px high |
| The repeated half of the market ticker was hidden from screen readers but its links could still be focused | 4.1.2 / 2.4.3 | The copy is now `inert`, so it cannot be focused |
| Wide simulator tables scrolled sideways but could not be reached by keyboard | 2.1.1 Keyboard | Each scroll area takes focus and shows a focus ring |
| Roadmap status shown by colour | 1.4.1 Use of Color | Every status has its own icon and text as well as colour |

## Fixes on 2026-12-18

| Problem | WCAG | Fix |
|---|---|---|
| Profile button showed the account initials but was named only "Profile" | 2.5.3 Label in Name | The name starts with the visible initials ("6C · Profile") |
| Notifications button showed an unread count but was named only "Notifications" | 2.5.3 / 1.3.1 | The name carries the count ("Notifications, 3 unread"), translated; the visual badge is hidden from screen readers. Badge and name use the same text in the same digits (Persian "۳" in both, not "3" in one), and the badge shows the real count up to 99, then "99+", in both. The first version of this fix still failed in Persian and above 9: found by the WebKit CI run, reproduced in Chromium, regression test "the notification bell's name contains the count its badge shows" |
| Sale cards were buttons that contained the address copy button | 4.1.2 Name, Role, Value | The card is a container with a full-size button behind its content; the copy button sits beside it. The card button has a name ("Open sale …") and `aria-pressed` |
| Sale progress bars had no name | 4.1.2 | Every `Progress` takes a `label`; the sale cards use "Raised" |
| Copy and explorer icon buttons were 22 px | 2.5.8 Target Size (Minimum) | 24 px boxes (the 44 px touch area was already there) |
| Market and P&L tables scrolled sideways without keyboard access | 2.1.1 Keyboard | The scroll areas take focus, are named regions and show a focus ring |
| Wallet scanner explorer links were labelled in English only; the holdings table had no caption | 1.3.1 / 3.1.2 | Translated label; caption and column scopes added |
| Spanish, Russian and Chinese still showed some English words (wallet, holders, swap, whitelist, soft cap, cookies, email, logo, slot) | 3.1.2 Language of Parts | Translated. What stays in English on purpose: brand and product names (Phantom, Jupiter, Squads, Raydium, Solana), network names (Devnet, Mainnet) and units |

## Already in place

- `:focus-visible` outline on all controls (global style in `globals.css`).
- Reduced motion: the motion library follows the user's setting and `prefers-reduced-motion`; the ticker becomes a scroll row.
- Right-to-left layouts for Persian and Arabic with logical CSS properties; checked for horizontal overflow at 360 px in e2e tests.
- `lang` and `dir` on `<html>` per locale.

## Not verified (honest limits)

- **No manual screen-reader testing** (VoiceOver, TalkBack, NVDA) has been done. Automated rules cover only part of WCAG.
- **No testing on real iOS or Android devices.** Phone checks run in Chromium with a phone viewport (emulation), plus Firefox and WebKit desktop engines in CI.
- The Admin Center is not in the axe scan (it needs an admin role); it is covered by functional e2e and database tests.
- Pages are scanned in their empty state for a new account; pages full of data can show issues the scan does not see (the market table finding above appeared only when data had loaded).
- Charts present numbers in tables or text next to them, but chart canvases themselves have not been reviewed with assistive technology.
