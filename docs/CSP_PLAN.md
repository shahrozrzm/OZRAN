# CSP hardening plan (finding M-5)

Status: **option A chosen by the owner on 2026-12-10. Steps 1–2 are live:**

- the report endpoint;
- the Report-Only header.

**Observation period:** until about 2026-12-24. Then decide step 4 (enforce, or add a narrow policy).

**State on 2026-12-24:** not enforced, and it should not be yet. Next.js still loads its own files through the sink this
policy blocks, so enforcing it would stop pages from loading. Recommendation: stay report-only. On `claude/next-release`
(not deployed) only Chromium browsers get the report-only header (BUG-027).

## First results (2026-12-10, Chromium, 12 main pages)

**Before the fixes, every page reported many times:**

- `TrustedScriptURL`: Next.js loads code chunks by setting `script.src`.
- `TrustedScript`: Zod's `Function("")` feature probe.

**Fixes:**

- ~~A Trusted Types **default policy** (`TRUSTED_TYPES_BOOT_SCRIPT` in `src/lib/prefs-boot.ts`, first script in `<head>`).~~ Removed, see the correction below.
  - It approves script URLs on OZRAN's own origin only, and rejects every other origin, `data:` and `javascript:`.
  - HTML and script strings get no default conversion, so they stay reported.
- `z.config({ jitless: true })` in the browser. Eval is already forbidden by the CSP, so Zod never used its compiled mode anyway.

**After the fixes:** 0 violations on all 12 pages (local production build), wallet modal included.

**Correction (2026-12-10, later the same day): the default policy was removed.**

- The Firefox job of the browser matrix failed on every run from 7f499d2 (the commit that added the policy) on:
  after signing in through the Phantom app, the page never moved on (`router.replace` did nothing, no page error).
- Evidence, run 48599185194 on a throwaway branch, Firefox only, same test: with the policy it fails; without the
  policy it passes; without the Zod change (policy kept) it still fails. Run 48599930680 logged the browser console:
  no error, no failed request.
- So the policy broke client-side navigation in Firefox for real users. It is removed; Zod stays jitless.
- Instead, the report endpoint drops the one harmless report class the policy existed for
  (`isOwnChunkReport` in `src/lib/server/csp-report.ts`): Trusted Types, sink `HTMLScriptElement src`, a URL on the
  page's own origin under `/_next/static/`, with no query or fragment. Every other report is still recorded.
- Lesson recorded: a change to scripts in `<head>` must wait for the browser matrix, not only the Chromium checks.

A failed chunk load makes React re-render the root layout. That would report `TrustedHTML` for React's own `<script>` creation.

## Today

- **Policy** (`next.config.ts`):

  ```
  frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self';
  script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; script-src-attr 'none'
  ```

  - Scripts can only come from OZRAN's own origin. No third-party scripts, and no `data:` or `blob:` scripts.
  - The site cannot be framed (no clickjacking).
  - Uploaded images are served with `default-src 'none'; sandbox`.
- **The weak point:** `'unsafe-inline'`. If an attacker ever got HTML into a page, an inline `<script>` in the served HTML would run. Since 2026-12-25 (`claude/domain-ozran-ir`) scripts in attributes (`onerror=`), the usual way in through injected HTML, are refused.
- **Why it is there:** Next.js puts its own inline bootstrap scripts into every page. Almost all OZRAN pages are pre-built (static, `generateStaticParams`), so they cannot carry a fresh per-request nonce.
- **How exposed the code is today:**
  - React escapes all user text.
  - The only raw-HTML spots are two fixed constants in `src/app/[locale]/layout.tsx`: the theme boot script and the JSON-LD.
  - The stored-XSS probe on profile, app and settings found 0 executions (`qa-audit/2026-12-10/round4/`).
  - The risk is therefore a **future** bug or a compromised dependency, not a known hole.

## Options

| | A. Trusted Types, report first (recommended) | B. Nonce CSP | C. Keep as is |
|---|---|---|---|
| What it does | Browsers (Chrome/Edge) refuse to turn strings into HTML or script through DOM sinks (`innerHTML`, `eval`, …) unless a named policy allows it. Blocks DOM-based XSS, including injection by a compromised npm package | Removes `'unsafe-inline'`: only scripts carrying the per-request nonce run. Blocks injected inline scripts in every browser | Nothing new |
| Page speed | No change: pages stay static | **Every page renders on each request.** Slower first byte and more Worker CPU. Cost is roughly proportional to traffic (Workers bill CPU time) | — |
| Breakage risk | Wallet adapters or charts might use a blocked sink. That is why it starts as **Report-Only** | Next.js, next-intl and the theme boot script must all receive the nonce. Any miss blanks the page | None |
| Size | Small: a report endpoint, header, 1–2 weeks of observation, then switch to enforce | Medium-large: middleware sets the nonce; layout and pages become dynamic; full browser test pass | — |
| Reversible | Yes (one header) | Yes (revert commit) | — |

## Recommended steps (option A)

1. **Report endpoint.** Add `POST /api/csp-report`:
   - rate-limited and size-capped;
   - stores only the directive, the blocked sink type and the page path;
   - no user data, no full URLs with query strings;
   - visible in Admin → Errors.
2. **Report-Only header.** Add `Content-Security-Policy-Report-Only: require-trusted-types-for 'script'; report-to …`.
   - The current enforced policy stays as it is.
3. **Observe for 1–2 weeks** on Devnet and Mainnet traffic. Use every page yourself, including wallet connect, swap, pool, token creation and admin.
4. **Then, one of two:**
   - **no reports:** move `require-trusted-types-for 'script'` into the enforced policy;
   - **reports from a library:** add a narrow named policy for that library, or stay Report-Only and record why.
5. **Tests:**
   - a unit test for the report endpoint (limits, no storage of query strings);
   - an e2e check that the header is present;
   - the browser matrix (Firefox and WebKit ignore Trusted Types, so they are unaffected).

Option B can follow later if the owner accepts dynamic rendering. Measure first: render time and CPU per page on a preview deploy.

## What the owner decides

- A, B or C.
- For A: whether reports may be stored in the existing error log (recommended), or only counted.
