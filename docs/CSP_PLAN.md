# CSP hardening plan (finding M-5)

Status: **option A chosen by the owner on 2026-12-10. Steps 1–2 are live:**

- the report endpoint;
- the Report-Only header.

**Observation period:** until about 2026-12-24. Then decide step 4 (enforce, or add a narrow policy).

## Today

- **Policy** (`next.config.ts`):

  ```
  frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self';
  script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'
  ```

  - Scripts can only come from OZRAN's own origin. No third-party scripts, and no `data:` or `blob:` scripts.
  - The site cannot be framed (no clickjacking).
  - Uploaded images are served with `default-src 'none'; sandbox`.
- **The weak point:** `'unsafe-inline'`. If an attacker ever got HTML into a page, an inline `<script>` would run.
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
