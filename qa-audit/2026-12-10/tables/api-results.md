| ID | Area | Action | Expected | Actual | Status |
|---|---|---|---|---|---|
| AUTH-01 | auth | wallet challenge + valid signature | 200 and session cookie | 200 cookie=set | PASS |
| AUTH-02 | auth | session cookie attributes | HttpOnly; SameSite=Lax/Strict; Secure in production | ozran_session=uh4_Nz…; Path=/; Expires=Sat, 09 Jan 2027 04:01:05 GMT; Max-Age=2592000; HttpOnly; SameSite=lax | PASS |
| AUTH-03 | auth | replay the same signed challenge | rejected (4xx) | 400 | PASS |
| AUTH-04 | auth | signature over a different message | 401/400 | 400 | PASS |
| AUTH-05 | auth | signature by another key for this address | 401/400 | 400 | PASS |
| AUTH-06 | auth | challenge for an invalid address | 400 | 400 | PASS |
| AUTH-07 | auth | GET /api/auth/session with cookie | 200, user present, no token hash or secrets | 200 keys=user,method | PASS |
| AUTH-08 | auth | GET /api/me without cookie | 401 | 401 | PASS |
| AUTH-09 | auth | GET /api/me with a forged cookie | 401 | 401 | PASS |
| AUTH-10 | auth | reuse cookie after logout | 401 (session revoked server-side) | 401 | PASS |
| AUTH-11 | auth | GET /api/auth/google (start OAuth) | redirect to Google if configured, otherwise a clear error | 307 http://localhost:3000/auth?error=google_not_configured | INFO |
| AUTH-12 | auth | Google callback with forged state | rejected / redirected with error, no session | 307 set-cookie=yes loc=http://localhost:3000/auth?error=oauth_state | PASS |
| UNAUTH-001 | access | GET /api/admin/audit without session | 401 | 401 | PASS |
| UNAUTH-002 | access | PATCH /api/admin/errors/[id] without session | 401 | 401 | PASS |
| UNAUTH-003 | access | GET /api/admin/errors without session | 401 | 401 | PASS |
| UNAUTH-004 | access | GET /api/admin/fees/history without session | 401 | 401 | PASS |
| UNAUTH-005 | access | GET /api/admin/fees without session | 401 | 401 | PASS |
| UNAUTH-006 | access | PUT /api/admin/fees without session | 401 | 401 | PASS |
| UNAUTH-007 | access | GET /api/admin/overview without session | 401 | 401 | PASS |
| UNAUTH-008 | access | POST /api/admin/projects/[id]/review without session | 401 | 401 | PASS |
| UNAUTH-009 | access | GET /api/admin/projects without session | 401 | 401 | PASS |
| UNAUTH-010 | access | GET /api/admin/reports without session | 401 | 401 | PASS |
| UNAUTH-011 | access | GET /api/admin/revenue without session | 401 | 401 | PASS |
| UNAUTH-012 | access | PATCH /api/admin/roles/[id] without session | 401 | 401 | PASS |
| UNAUTH-013 | access | DELETE /api/admin/roles/[id] without session | 401 | 401 | PASS |
| UNAUTH-014 | access | GET /api/admin/roles without session | 401 | 401 | PASS |
| UNAUTH-015 | access | POST /api/admin/roles without session | 401 | 401 | PASS |
| UNAUTH-016 | access | GET /api/admin/users/[id] without session | 401 | 401 | PASS |
| UNAUTH-017 | access | PATCH /api/admin/users/[id] without session | 401 | 400 | FAIL |
| UNAUTH-018 | access | GET /api/admin/users without session | 401 | 401 | PASS |
| UNAUTH-019 | access | GET /api/analytics/me without session | 401 | 401 | PASS |
| UNAUTH-020 | access | GET /api/copy-trade/automation without session | 401 | 401 | PASS |
| UNAUTH-021 | access | POST /api/copy-trade/automation without session | 401 | 401 | PASS |
| UNAUTH-022 | access | DELETE /api/copy-trade/automation without session | 401 | 401 | PASS |
| UNAUTH-023 | access | PATCH /api/copy-trade/follows/[id] without session | 401 | 401 | PASS |
| UNAUTH-024 | access | DELETE /api/copy-trade/follows/[id] without session | 401 | 401 | PASS |
| UNAUTH-025 | access | GET /api/copy-trade/follows without session | 401 | 401 | PASS |
| UNAUTH-026 | access | POST /api/copy-trade/follows without session | 401 | 401 | PASS |
| UNAUTH-027 | access | GET /api/copy-trade/leader without session | 401 | 401 | PASS |
| UNAUTH-028 | access | GET /api/copy-trade/signals without session | 401 | 401 | PASS |
| UNAUTH-029 | access | GET /api/fees/receipts/[id] without session | 401 | 401 | PASS |
| UNAUTH-030 | access | GET /api/fees/receipts without session | 401 | 401 | PASS |
| UNAUTH-031 | access | GET /api/me/activity without session | 401 | 401 | PASS |
| UNAUTH-032 | access | GET /api/me/login-history without session | 401 | 401 | PASS |
| UNAUTH-033 | access | PATCH /api/me/profile without session | 401 | 401 | PASS |
| UNAUTH-034 | access | GET /api/me without session | 401 | 401 | PASS |
| UNAUTH-035 | access | DELETE /api/me without session | 401 | 401 | PASS |
| UNAUTH-036 | access | DELETE /api/me/sessions/[id] without session | 401 | 401 | PASS |
| UNAUTH-037 | access | GET /api/me/sessions without session | 401 | 401 | PASS |
| UNAUTH-038 | access | DELETE /api/me/sessions without session | 401 | 401 | PASS |
| UNAUTH-039 | access | GET /api/me/settings without session | 401 | 401 | PASS |
| UNAUTH-040 | access | PATCH /api/me/settings without session | 401 | 401 | PASS |
| UNAUTH-041 | access | GET /api/me/summary without session | 401 | 401 | PASS |
| UNAUTH-042 | access | PATCH /api/me/wallets/[id] without session | 401 | 401 | PASS |
| UNAUTH-043 | access | DELETE /api/me/wallets/[id] without session | 401 | 401 | PASS |
| UNAUTH-044 | access | GET /api/notifications without session | 401 | 401 | PASS |
| UNAUTH-045 | access | PATCH /api/notifications without session | 401 | 401 | PASS |
| UNAUTH-046 | access | GET /api/portfolio without session | 401 | 401 | PASS |
| UNAUTH-047 | access | DELETE /api/price-alerts/[id] without session | 401 | 401 | PASS |
| UNAUTH-048 | access | GET /api/price-alerts without session | 401 | 401 | PASS |
| UNAUTH-049 | access | POST /api/price-alerts without session | 401 | 401 | PASS |
| UNAUTH-050 | access | GET /api/projects/mine without session | 401 | 401 | PASS |
| UNAUTH-051 | access | GET /api/projects without session | 401 | 200 | FAIL |
| UNAUTH-052 | access | POST /api/projects without session | 401 | 401 | PASS |
| UNAUTH-053 | access | GET /api/push/latest without session | 401 | 401 | PASS |
| UNAUTH-054 | access | POST /api/push/subscriptions without session | 401 | 401 | PASS |
| UNAUTH-055 | access | DELETE /api/push/subscriptions without session | 401 | 401 | PASS |
| UNAUTH-056 | access | GET /api/push/subscriptions without session | 401 | 401 | PASS |
| UNAUTH-057 | access | POST /api/push/test without session | 401 | 401 | PASS |
| UNAUTH-058 | access | POST /api/tokens/[id]/actions without session | 401 | 401 | PASS |
| UNAUTH-059 | access | PATCH /api/tokens/[id]/metadata without session | 401 | 401 | PASS |
| UNAUTH-060 | access | GET /api/tokens/[id] without session | 401 | 401 | PASS |
| UNAUTH-061 | access | GET /api/tokens/[id]/state without session | 401 | 401 | PASS |
| UNAUTH-062 | access | GET /api/tokens/creations/[id] without session | 401 | 401 | PASS |
| UNAUTH-063 | access | POST /api/tokens/creations/[id]/submit without session | 401 | 401 | PASS |
| UNAUTH-064 | access | POST /api/tokens/prepare without session | 401 | 401 | PASS |
| UNAUTH-065 | access | GET /api/tokens without session | 401 | 401 | PASS |
| UNAUTH-066 | access | GET /api/trade/history without session | 401 | 401 | PASS |
| UNAUTH-067 | access | POST /api/trade/record without session | 401 | 401 | PASS |
| UNAUTH-068 | access | POST /api/uploads without session | 401 | 401 | PASS |
| UNAUTH-069 | access | POST /api/vaults/[id]/proposals without session | 401 | 401 | PASS |
| UNAUTH-070 | access | GET /api/vaults/[id] without session | 401 | 401 | PASS |
| UNAUTH-071 | access | POST /api/vaults/build without session | 401 | 401 | PASS |
| UNAUTH-072 | access | GET /api/vaults without session | 401 | 401 | PASS |
| UNAUTH-073 | access | POST /api/vaults without session | 401 | 401 | PASS |
| UNAUTH-074 | access | PATCH /api/watched-wallets/[id] without session | 401 | 401 | PASS |
| UNAUTH-075 | access | DELETE /api/watched-wallets/[id] without session | 401 | 401 | PASS |
| UNAUTH-076 | access | GET /api/watched-wallets without session | 401 | 401 | PASS |
| UNAUTH-077 | access | POST /api/watched-wallets without session | 401 | 401 | PASS |
| UNAUTH-078 | access | POST /api/watchlists/[id]/items without session | 401 | 401 | PASS |
| UNAUTH-079 | access | DELETE /api/watchlists/[id]/items without session | 401 | 401 | PASS |
| UNAUTH-080 | access | DELETE /api/watchlists/[id] without session | 401 | 401 | PASS |
| UNAUTH-081 | access | GET /api/watchlists without session | 401 | 401 | PASS |
| UNAUTH-082 | access | POST /api/watchlists without session | 401 | 401 | PASS |
| ADMINZ-001 | authorization | GET /api/admin/audit as an ordinary user | 403 | 403 | PASS |
| ADMINZ-002 | authorization | PATCH /api/admin/errors/[id] as an ordinary user | 403 | 403 | PASS |
| ADMINZ-003 | authorization | GET /api/admin/errors as an ordinary user | 403 | 403 | PASS |
| ADMINZ-004 | authorization | GET /api/admin/fees/history as an ordinary user | 403 | 403 | PASS |
| ADMINZ-005 | authorization | GET /api/admin/fees as an ordinary user | 403 | 403 | PASS |
| ADMINZ-006 | authorization | PUT /api/admin/fees as an ordinary user | 403 | 403 | PASS |
| ADMINZ-007 | authorization | GET /api/admin/overview as an ordinary user | 403 | 403 | PASS |
| ADMINZ-008 | authorization | POST /api/admin/projects/[id]/review as an ordinary user | 403 | 403 | PASS |
| ADMINZ-009 | authorization | GET /api/admin/projects as an ordinary user | 403 | 403 | PASS |
| ADMINZ-010 | authorization | GET /api/admin/reports as an ordinary user | 403 | 403 | PASS |
| ADMINZ-011 | authorization | GET /api/admin/revenue as an ordinary user | 403 | 403 | PASS |
| ADMINZ-012 | authorization | PATCH /api/admin/roles/[id] as an ordinary user | 403 | 403 | PASS |
| ADMINZ-013 | authorization | DELETE /api/admin/roles/[id] as an ordinary user | 403 | 403 | PASS |
| ADMINZ-014 | authorization | GET /api/admin/roles as an ordinary user | 403 | 403 | PASS |
| ADMINZ-015 | authorization | POST /api/admin/roles as an ordinary user | 403 | 403 | PASS |
| ADMINZ-016 | authorization | GET /api/admin/users/[id] as an ordinary user | 403 | 403 | PASS |
| ADMINZ-017 | authorization | PATCH /api/admin/users/[id] as an ordinary user | 403 | 400 | FAIL |
| ADMINZ-018 | authorization | GET /api/admin/users as an ordinary user | 403 | 403 | PASS |
| CSRF-01 | csrf | PATCH profile with a foreign Origin | 403 | 403 | PASS |
| CSRF-02 | csrf | PATCH profile, no Origin, Sec-Fetch-Site: cross-site | 403 | 403 | PASS |
| CSRF-03 | csrf | PATCH profile with cookie, no Origin, no Sec-Fetch-Site (non-browser client) | documented: allowed (browsers always send one of the two on cross-site POST) | 200 | INFO |
| VAL-01 | validation | malformed JSON body | 400 with a clear message | 400 {"ok":false,"error":{"code":"BAD_REQUEST","message":"Body must be valid JSON"}} | PASS |
| VAL-02 | validation | displayName of 500 chars (limit 64) | 400 | 400 | PASS |
| VAL-03 | validation | username with markup | 400 | 400 | PASS |
| XSS-01 | xss | store <img onerror> in displayName | rejected, or stored as text and never rendered as HTML (checked in browser separately) | 200 stored="<img src=x onerror=alert(1)>" | INFO |
| VAL-04 | validation | avatarUrl = javascript: URL | 400 | 400 | PASS |
| ERR-01 | error hygiene | GET a missing token as owner-less user | 404 JSON, no stack trace | 404 {"ok":false,"error":{"code":"NOT_FOUND","message":"Token not found"}} | PASS |
| IDOR-00 | idor | A creates a watchlist | 201/200 | 201 id=yes | PASS |
| IDOR-01 | idor | B deletes A's watchlist | 403/404, list survives | 404 | PASS |
| IDOR-02 | idor | B adds an item to A's watchlist | 403/404 | 404 | PASS |
| IDOR-03 | idor | A's watchlist still present | present | present | PASS |
| IDOR-04 | idor | A creates a price alert | 2xx | 200 | PASS |
| IDOR-05 | idor | B deletes A's price alert | 403/404 | 404 | PASS |
| IDOR-06 | idor | B renames A's watched wallet | 403/404 | 404 | PASS |
| IDOR-07 | idor | A follows a leader (devnet) | 2xx | 201  | PASS |
| IDOR-08 | idor | B deletes A's follow | 403/404 | 404 | PASS |
| IDOR-09 | idor | A creates a draft project | 2xx | 201  | PASS |
| IDOR-10 | idor | B reads A's DRAFT project | 403/404 (drafts are private) | 404 | PASS |
| IDOR-11 | idor | B edits A's project | 403/404 | 403 | PASS |
| IDOR-12 | idor | B deletes A's project | 403/404 | 403 | PASS |
| IDOR-13 | idor | B submits A's project for review | 403/404 | 403 | PASS |
| IDOR-14 | idor | anonymous reads A's DRAFT project | 401/403/404 | 404 | PASS |
| VAL-05 | validation | tokenomics that do not total 100% | 400 | 400 | PASS |
| IDOR-15 | idor | B revokes A's session | 403/404 and A still signed in | 404, A=200 | PASS |
| DATA-01 | data exposure | GET /api/me/sessions content | no token or token hash | no token fields | PASS |
| RPC-01 | rpc proxy | requestAirdrop through the proxy | refused (method allow-list) | 403 {"ok":false,"error":{"code":"FORBIDDEN","message":"RPC method not allowed: reque | PASS |
| SSRF-01 | ssrf | RPC proxy with a URL as network | 400/404, no outbound call | 404 | PASS |
| RPC-02 | rpc proxy | getSlot through the proxy (devnet) | 200 with a slot | 200 {"jsonrpc":"2.0","result":531416081,"id":1}
 | PASS |
| CRON-01 | cron | cron endpoints without / with a wrong key | 401/403 | 401, 401 | PASS |
| UPLOAD-01 | uploads | upload an SVG containing <script> | rejected (SVG not accepted) or served with a safe content type | 400 {"ok":false,"error":{"code":"BAD_REQUEST","message":"Only PNG, JPEG, WebP or GIF images are accepted | PASS |
| UPLOAD-02 | uploads | upload a shell script labelled image/png | rejected (content sniffing) | 400 {"ok":false,"error":{"code":"BAD_REQUEST","message":"Only PNG, JPEG, WebP or GIF images are accepted | PASS |
| UPLOAD-03 | uploads | upload 12 MB | 413/400 | 400 | PASS |
| UPLOAD-04 | uploads | upload without session | 401 | 401 | PASS |
| UPLOAD-05 | uploads | path traversal in upload name | 400/404, never file content | 404 no leak | PASS |
| SQLI-01 | injection | search q = ' OR 1=1 -- | 2xx/4xx, no 500, no DB error text | 200 | PASS |
| SQLI-02 | injection | projects search with SQL payload | no 500, no DB error text | 200 | PASS |
| RL-01 | rate limit | 40 challenge requests from one IP | 429 before 40 | first 429 at request 11 | PASS |
| RL-02 | rate limit | 40 error reports from one IP | 429 before 40 | first 429 at 21 | PASS |
| TRADE-01 | trading | POST /api/trade/swap with empty body | 4xx/503 with a clear message (no 500) | 400 {"ok":false,"error":{"code":"VALIDATION_ERROR","message":"Invalid input","details":[{"path":"inputMi | PASS |
| TRADE-02 | trading | GET /api/trade/quote SOL→USDC | 200 from Jupiter or a clear upstream error | 200 {"ok":true,"data":{"quote":{"inputMint":"So11111111111111111111111111111111111111112","inAmount":"10 | INFO |
