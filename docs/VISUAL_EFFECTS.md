# Quantum style and visual effects

> **2026-12-26, branch `claude/city-home`, not deployed:** the 3D core on the landing hero was replaced by the 3D city; see
> [Home page city](#home-page-city) at the end. What this page says about the core describes the version before it.

Added 2026-12-18 on branch `claude/ui-neon-overhaul`. Not deployed until the owner approves.

## What changed

- **New default style "Quantum"** (`html[data-style="quantum"]`, end of `src/app/globals.css`): deep-space
  glass panels, an iridescent cyan-to-magenta edge on every card, plasma gradient buttons (`.btn-metal`), a
  bright-core button with a neon halo (`.btn-primary`), neon focus glow on fields, a shimmering gradient on
  `.text-metal` headings, a neon scrollbar and route bar. Dark and light variants. The other styles (glass,
  luxury, cyber, minimal) are unchanged and still selectable.
- **Migration**: the old default was glass. On the first visit after this change the boot script
  (`src/lib/prefs-boot.ts`) moves a saved `glass` to `quantum` once (flag `ozran.quantum`); every other saved
  style is kept, and a user who picks glass again keeps it.
- **Moving neon background** (`src/components/fx/neon-field.tsx`): one fixed, full-screen WebGL canvas behind
  every page, with three scenes (aurora ribbons, synthwave grid, particle field). Decorative only:
  `aria-hidden`, no pointer events, not printed, `z-index: -1`.
- **3D core** on the landing hero (`src/components/fx/quantum-core.tsx`): a ray-marched crystal with two
  orbiting rings behind the live market card; it turns toward the pointer.
- **3D tilt**: clickable cards (a link or button that is, or wraps, a `.card`) lean toward the mouse
  (`src/components/providers/fx.tsx`, angles from `tiltFor()` in `src/lib/fx-prefs.ts`; at most 6° / 5°, less
  on big cards, none on cards larger than 720 × 560 px).
- **Settings → Appearance → Visual effects**: background on/off, scene, brightness, speed (0 = still),
  colours (style colours, cyber, aurora, sunset, ice), follow the pointer, 3D tilt, quality (auto, low, high),
  reset. Stored with the other interface preferences in `localStorage["ozran.prefs"]`; never sent to the server.
  All seven locales.
- **Fix found on the way**: in Persian and Arabic the knob of every on/off switch (`Switch` in
  `src/components/ui/misc.tsx`) slid outside its track when switched on (also on the live site). It is now
  positioned from a physical edge; covered by an e2e test.

## Cost and safety rules

| Rule | How |
|---|---|
| No server cost | everything is client-side; both canvases load in their own chunk (`next/dynamic`, `ssr: false`) |
| Small canvas | drawn at 0.4–0.55 of CSS pixels on "auto" (0.33 on low, up to 1.125 on high) and scaled up |
| Frame cap | 30 fps on phones / ≤ 4-core machines, 45 fps on desktops, 24 on low, 60 on high |
| No GPU, no drawing | "auto" refuses software rendering (`failIfMajorPerformanceCaveat` plus a renderer-name check); the CSS backdrop shows instead and Settings explains why. Low or High allow it on purpose |
| Hidden tab | the loop stops while `document.hidden` |
| Animations Off, OS reduced motion, speed 0 | one still frame, no loop |
| Hero core off screen | still frame until it scrolls back |
| GPU context lost | drawing stops; state `lost`; restored contexts restart |
| Readability | inside `/app` the field runs at 62 % of the chosen brightness; quantum panels are 80 % opaque with a 20 px blur; text colours meet WCAG AA on their panels (axe passes) |

The field publishes its state on `<html data-fx-state>` and on the canvas (`data-state`): `running`,
`static`, `software`, `unsupported`, `lost` or `idle`.

## Phones (fix after the owner's report, 2026-12-18)

The owner reported that on a phone the site lagged a little and the animations did not move.

What was measured (emulated Pixel 7, CPU slowed 4x, software WebGL; noisy, directional only):
- Removing the hero core raised scrolling from about 18 to about 26 frames a second with the effects on: the
  ray-marched core was the largest cost.
- Removing the frosted glass (backdrop blur on every card) cut janky scroll frames from about 60 to about 18 with
  the effects off: each blurred panel has to re-blur whenever the moving background under it changes, and while
  the page scrolls.
- The fixed body backdrop (`background-attachment: fixed`, which makes Android Chrome scroll on the main thread),
  the headline shimmer and the rotating ring around the live card each added a little. The hero's hexagon lattice
  made no measurable difference.
- The background itself did move on the emulated phone before the fix (about 39 % of pixels changed in 1.5 s), so a
  still background on a real phone most likely means the device asks for reduced motion, the browser has only
  software WebGL or none, or the phone is too slow. Settings → Appearance → Visual effects says which.

What changed (touch screens only: `(hover: none), (pointer: coarse)`, or `coarse` in readDeviceEnv):
- Panels, bars and menus are solid instead of blurred; surfaces and the top and bottom bars are a little more
  opaque so text stays readable and content scrolling underneath barely shows through.
- The body backdrop scrolls normally; the headline shimmer and the ring animation stop (static colours stay).
- The hero core uses the background's resolution (0.4 of CSS pixels instead of 0.68) and 40 ray-march steps
  instead of 64, and its box is 125 % of the card instead of 175 % (the part past the screen edge still cost GPU
  time).
- Both canvases pause while the page scrolls and carry on where they stopped once it is still.
- A tap moves the background's light and turns the core (pointerdown as well as pointermove).
- On a tall screen the aurora is squeezed sideways so it shows real waves instead of almost flat bands.
- Fix for every device: a forced redraw (an option change, a resize) used to advance the animation clock by 0, so
  anything that forced redraws often could freeze the animation. The clock now keeps running (`frameStep` in
  use-shader.ts).
- New, opt-in: "Keep moving" (`fxForceMotion`, off by default), shown in Settings only on a device that asks for
  reduced motion. When on, the background and the core move anyway; the site's own motion "off" and speed 0 still
  stop them.

Result on the same emulated phone with the effects on (two runs each, live site before vs local build after):
idle 17–18 → about 26 frames a second, janky idle frames 22–25 → 5–6; janky frames during a scroll 126–184 → 92–94.
Without the effects the difference was within the noise. Not measured on a real phone.

## "Keep moving" covers the whole site (2026-12-18, after the owner's second report)

After the phone fixes the owner said scrolling was smooth but the animations were still static. The Settings note on
their phone read "Your device asks for reduced motion…", so the phone's own reduced-motion setting is on. "Keep
moving" then moved only the background and the hero core; every other animation (card rise, scroll reveal, ticker,
glows, number rolls, tilt) still followed the device. The owner asked for the switch to cover all of them.

- The switch now lifts the device's request for every animation on the site; see "How Keep moving reaches every
  animation" in [MOTION.md](MOTION.md). It stays off by default and is shown only on a device that asks for reduced
  motion, so nobody else sees a change. The site's own Animations "Off" still wins.
- It no longer greys out when the background is off (it is not only about the background any more); it greys out
  when Animations is "Off".
- The Settings note and the switch's hint say "the background and the site's animations" in all seven languages.
- `PreferencesProvider` waits for the saved preferences before it writes `<html>` attributes; before, the first
  render briefly wrote the defaults over the boot script's values (seen in the test below as
  `[null, "on", "off", "off", "on"]` with the wait removed).

Checked by breaking the code on purpose (each made the new browser test fail, then restored): the ticker rule
without the guard, Tailwind's built-in `motion-reduce` variant, and the provider without the wait.

## Tests

- `tests/unit/fx-prefs.test.ts`: preference sanitising, palettes, quality levels, tilt angles, and the real
  boot script (first visit, one-time glass→quantum move, other styles kept, saved switches, corrupted save).
- `tests/e2e/neon-fx.spec.ts`: quantum is the default; the canvas is decorative and never blocks clicks; the
  migration; every Settings control works and persists, reset; Persian labels and digits; switch knobs inside
  the track in RTL and LTR; continuous drawing with animations on, a still frame with animations off or speed 0;
  "auto" refuses a software renderer, and switching to Low turns it on and back to Auto pauses it on the same page
  (this caught a real bug: a canvas keeps the WebGL settings of its first context, so the canvas is now recreated
  when the quality mode changes); 3D tilt on and off.
- Phones (same spec): panels solid, backdrop not fixed, shimmer and ring still on a touch screen while desktops keep
  the glass; the background pauses while a phone scrolls and carries on after (checked by counting WebGL draws; the
  test fails with the pause switched off: 24 draws instead of at most 3); "Keep moving" appears only on a
  reduced-motion device and makes the background move; unit tests for frameStep (the clock keeps running through
  forced redraws), coreSettings and shouldAnimate. Results: unit 721 passed; full e2e 239/239; the spec 52/52 in a
  stress run (4 repeats, 4 workers). Browser matrix on the branch (run 50263612005, commit 24b2ea2): Firefox 211
  passed, 6 skipped (the two phone tests are Chromium-only; Firefox on the runner has no WebGL), 1 flaky that passed
  on retry (`app.spec.ts` project draft: a launchpad tab click, not part of this change); WebKit 236 passed,
  3 skipped (the two phone tests and the old software-renderer test).
- Results on 2026-12-18 (local dev server, Chromium): the new spec 108/108 in two stress runs (6 repeats, 4
  workers); the full e2e suite (desktop + mobile) 235/235; unit 715 passed. An earlier intermittent failure of the
  tilt test was a test race (mouse moved before the page was interactive, so no later pointer event arrived); the
  test now keeps moving until the tilt applies.
- Browser matrix run on this branch (GitHub Actions run 50251877264, manual, no deploy, no secrets), commit
  27fa266: Firefox 211 passed, 3 skipped; WebKit 233 passed, 1 flaky, 1 skipped. Each browser ran 9 more tests
  than the last production run (Firefox 205 → 214, WebKit 226 → 235), so the 9 new tests ran there. The skipped
  ones are all in the new spec (the last production run skipped none). The report could not be downloaded here,
  so which ones were skipped is inferred: on desktop only three tests in the spec can skip. Firefox skipped all
  three: the two drawing tests need WebGL and the software-renderer test needs a software renderer name, so
  headless Firefox on the runner had no WebGL, and the page still worked with the effect unavailable. WebKit
  skipped one, the software-renderer test (its renderer name is not a software one). The flaky test was
  `sale-room.spec.ts` (an existing on-chain sale test, not part of this change); it passed on retry.

## Limits (honest)

- The phone fixes were measured only on an emulated phone with software WebGL. On the owner's phone the still
  animations came from the phone's reduced-motion setting (its Settings note said so); "Keep moving" for the whole
  site was tested only on an emulated reduced-motion device, not yet on that phone.
- "Keep moving" overrides the device's reduced-motion request only when the user turns it on by hand, on each
  browser (it is saved in that browser's storage).
- Drawing was seen only in headless Chromium with a software WebGL renderer (SwiftShader). WebKit ran the
  drawing tests in CI (no pictures); headless Firefox in CI had no WebGL, so the moving background has not been
  seen in Firefox. Not yet seen on a real GPU, a real phone or real Safari; frame cost on a real GPU was not
  measured.
- Screenshots were made with quality "high" so the software renderer would draw; a GPU machine on "auto" uses a
  lower resolution.
- Text that sits directly on the background (not on a panel) can pass over a bright ribbon; brightness is
  adjustable and the field is dimmed inside the app, but this is a judgement, not a measured contrast.
- A development-only React hydration warning appears on the Settings page: the existing scroll reveal adds a
  class to cards before React hydrates them. It shows now because the Appearance tab grew past the first
  screen. It does not change behaviour and is not shown in production builds; not fixed in this change.

## Home page city

`src/components/landing/city/`. Scrolling flies the camera through a small town with one stop per word of the headline: square,
token works, launch site, market at night, vault. The words, texts and links are ordinary page content in the server's HTML.

| File | What |
|---|---|
| `story.ts` | stops, scroll position to story position, sky and text colour, speed keeper. No DOM, unit tested |
| `world.ts` | the town as triangles built in code. The candle towers follow a sine and stand for no market data |
| `renderer.ts` | two small WebGL 2 shaders (shadow map, picture). No 3D library and no downloaded models |
| `engine.ts` | loop, canvas size, pointer, pausing. Loaded with `import()` after the page is usable |
| `light.tsx` | the version without WebGL: one shape per stop in CSS 3D |
| `city-hero.tsx` | text, links, settings, pause button |

Rules:
- Nothing is drawn when it is scrolled away, in a hidden tab, or stopped with the pause button. The neon background is not drawn
  while the city covers it.
- A slow device first gets fewer pixels (down to 0.42 of the normal size), then the light version. No WebGL 2, software rendering on
  "auto", a lost graphics context or a file that does not load also give the light version.
- Animations off, speed 0, or a device that asks for reduced motion without "Keep moving": a still picture that changes from stop to
  stop, without a flight. Effects off or the minimal style: the light version, still.
- On a tall screen the place sits above the text, on a wide one beside it, mirrored in Persian and Arabic.

Checks (2026-12-26, Chromium with software rendering): 12 tests in `tests/unit/city-story.test.ts` and 10 in
`tests/e2e/city.spec.ts`. With the processor slowed 4 times and quality "low": about 43 frames a second at rest, 30 while scrolling.
Browser matrix run 51940014665 on `f95c89c`: Firefox 379 passed, 8 skipped; Safari's engine 412 passed, 13 skipped (its first
attempt did not start, the runner could not download the database image). Without a GPU that machine is slow enough to get the
light version, so tests of the drawn city can be skipped there. **Not tested on a real phone.**

A black band at the bottom of the screen appeared while the city was leaving it: Chromium left out part of the fixed neon canvas
behind the opaque picture. The picture is 0.999 opaque during that time, which avoids it.
