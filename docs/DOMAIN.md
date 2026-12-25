# The site's address: ozran.ir

State on 2026-12-25: bought by the owner; code prepared on `claude/domain-ozran-ir` (kept apart, so that an urgent fix can be released without it); **not deployed**, and the domain is not attached yet.

The branch holds the live code of 9a93155, the address change, the Telegram message about a failed backup (TG-2) and the corrections UX-1, TEST-3, BUG-034, BUG-042 to BUG-048, S-5, S-6 and a part of M-5 (see the issues register). Checked on 2026-12-25: types, lint, 1027 unit and database tests (1 skipped), 398 browser tests in Chromium; 83 browser tests on a local Worker, before BUG-048. Firefox and the Safari engine with BUG-048: run 51860110406, 354 and 385 passed, one of the Safari engine at the second try (TEST-3); only that test and documents changed after it. Chain reads were not testable on the local Worker: it has no way to the Solana network from there.

## Order (each step only after the one before)

1. **Owner, Cloudflare:** Add a domain, `ozran.ir`, Free plan. Cloudflare gives two nameservers.
2. **Owner, IRNIC (nic.ir) or the seller's panel:** put these two in place of the present nameservers. Guides name between 4 and 72 hours; IRNIC publishes changes a few times a day.
3. **Check:** the domain is "Active" in Cloudflare, and SSL/TLS, Edge Certificates shows an **active** certificate for `ozran.ir`. No certificate after 24 hours: stop here (see Risks).
4. **Owner, Cloudflare:** Workers & Pages, `ozran`, Settings, Domains & Routes, Add, Custom Domain, `ozran.ir`. An existing CNAME on that name blocks this. No deploy is needed: the present release opens there too, except that its sign-in message still names the former address.
5. **Check** that `https://ozran.ir` opens from several countries and from Iran without a VPN.
6. **Owner, Google Cloud console:** APIs & Services, Credentials, the OAuth client of the site, "Authorized redirect URIs": **add** `https://ozran.ir/api/auth/google/callback` and
   keep the present one. Without this, "Continue with Google" fails on the new address (wallets are not affected). If Google refuses the name, tell it before step 7.
7. **Owner approves the deploy**, then the release with the new address goes live. It restarts the seven-day count.
8. After it: one sign-in with Google on each of the two addresses; links in the X and Telegram profiles; the app icon on phones (the old one keeps working, on the old address).

A custom domain added in the dashboard is not in `wrangler.jsonc` on purpose: the deploy token then needs no rights on the domain. `wrangler deploy` only changes custom domains that the file lists (read in the installed version's code; not yet seen in a deploy).

## The former address stays on

`ozran.nova-eb45ca.workers.dev` keeps opening the same site and the same accounts (`workers_dev: true`). Metadata links of tokens made there are on chain, and apps installed from it open it. The sign-in message names the address the visitor is on (`src/lib/site-address.ts`), only ever one of these two. Sessions are per address: on the new one, everybody signs in once.

Two more things follow the address the visitor is on, found on 2026-12-25 while checking what depends on it (`siteOrigin()` in the same file):

- **Sign-in with Google** begins and ends on the same address. Before, Google would have sent visitors of the former address to the new one, where the cookie of the sign-in does not exist.
- **The picture named in a token's file** has the address the file was asked from, so tokens made earlier do not depend on the new name.

And a token that was signed just before the change is recognised after it: the check on the chain accepts the file at each of the site's own addresses (`metadataUris()`).
Before, such a creation would have been recorded as failed although the token exists and the fee was paid.

`www.ozran.ir` does not open the site: it needs a redirect rule in Cloudflare. Not prepared.

## Risks of the .ir ending

| Risk | What is known | What limits it |
|---|---|---|
| Cloudflare may give no certificate | Reports in Cloudflare's community of `.ir` names refused by a certificate company, mostly 2018 to 2023. Cloudflare's present documentation names no such limit. **Not known for 2026** | Step 3 answers it before anything changes |
| The registry can suspend a name, worldwide | Reported in Iranian press; rules on content exist. The registry's own text could not be read from here | The former address stays on |
| Crypto rules in Iran | Secondary sources disagree; no primary source was read. **Not legal advice; the owner should ask a lawyer before Mainnet** | Devnet only, Mainnet off |
| Wallets and services may treat `.ir` names differently | Not tested | Check Phantom on the new address in step 5 |

Metadata links of new tokens will carry `ozran.ir`. If the name is lost, these links stop. For Mainnet tokens, a permanent address for metadata is to be decided first.
