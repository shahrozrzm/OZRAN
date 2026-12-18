# Motion system

One easing family, four durations, and only `transform` / `opacity` animate (cheap on phones).
Tokens live in `src/lib/motion.ts` (JS, used by `motion/react`) and as `--motion-*` variables in
`src/app/globals.css` (CSS). Keep the two in step.

| Token | Value | Used for |
|---|---|---|
| `fast` | 0.15 s | press feedback |
| `base` | 0.25 s | page transitions, pops |
| `enter` | 0.42 s | cards rising in |
| `slow` | 0.5 s | sections revealed on scroll |
| ease-out | `cubic-bezier(0.22, 1, 0.36, 1)` | entrances |
| standard | `cubic-bezier(0.2, 0.8, 0.2, 1)` | everything else |

## Pieces

- **Page transitions**: `components/motion/page-transition.tsx` wraps page content in the site
  layout and the app shell. It animates (`.page-enter`, fade + 8 px rise) **only on client-side
  navigation**; the first page a visitor loads is not delayed (no LCP cost). Fill mode is
  `backwards`, so no transform stays on the wrapper (a lingering transform would trap
  `position: fixed` children).
- **Scroll reveal**: add `scroll-reveal` to a list; its children rise in as they enter the viewport.
  Pure CSS scroll-driven animation (`animation-timeline: view()`), inside `@supports`; browsers
  without it simply show the items. Used on the roadmap list and the FAQ.
- **Site-wide scroll reveal** (`components/motion/use-scroll-reveal.ts`, mounted once in `Fx`):
  on every page, cards, card-free `<section>`s and anything marked `data-reveal` that start
  **below the first screen** fade and rise in when scrolled to (staggered 60 ms, at most 240 ms).
  It also handles content that loads later (MutationObserver) and works in Firefox too.
  Safety: only JavaScript adds the hidden state (no JS / crawlers see everything); content already
  on screen is never hidden; items skipped by a fast scroll or a jump are shown at once; sticky and
  fixed elements, cards inside cards, and anything under `[data-no-reveal]` are skipped (the landing
  page's own `Reveal` blocks use it); Off, OS reduced motion and printing force everything visible.
- **Reveal components**: `Reveal` in `ui/live.tsx` and in `landing/sections.tsx` use the tokens.
- **Press feedback on touch** (`@media (hover: none)`): linked cards scale to 0.985 and filter
  chips / toggle buttons to 0.96 while pressed. Mouse devices keep the hover lift.
- **Success pop**: `.success-pop` (used by the copy button's check mark).
- **Visual effects (Quantum style)**: moving WebGL neon background, hero 3D core and 3D card tilt, with their
  own settings; see [VISUAL_EFFECTS.md](VISUAL_EFFECTS.md). All of them follow the Animations setting and OS
  reduced motion (a still frame, no tilt).
- Existing pieces kept: card rise and stagger, dialog sheet/pop, page header, ticker, progress
  bars, number ticks, spotlight, route progress bar.

## Settings and accessibility

| Setting | Behaviour |
|---|---|
| Animations: Full | everything above |
| Animations: Subtle | fades only, no movement (also enforced for `motion/react` via `MotionConfig`) |
| Animations: Off | no animations (`html[data-motion="off"]`, `data-reduce-motion="true"`) |
| OS "reduce motion" | same as Off, even when the setting is Full |

Scroll-driven animations ignore durations, so Off / reduced motion set `animation: none` on them
explicitly.

## Tests

`tests/e2e/motion.spec.ts`: no transition on first load and a transition on client navigation;
the Off setting leaves no running or scroll-driven animations and the last list item is fully
opaque; the site-wide reveal hides only below-the-fold blocks, all of them end visible after
scrolling, and it does nothing when animations are off; OS reduced motion removes the scroll reveal; no horizontal overflow at 360 px in fa/ar.
`tests/e2e/a11y.spec.ts` (axe) runs with reduced motion.

## Limits (honest)

Checked in Chromium locally and in Firefox/WebKit via CI emulation only; not on real phones.
Firefox does not support `animation-timeline` yet, so it shows lists without the scroll reveal.
