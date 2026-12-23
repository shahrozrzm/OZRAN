const IN_APP = /^\/(app|auth)(?=[/?#]|$)/;

/** Pages under /app/launchpad that are not one project. tests/unit/link-intent.test.ts compares this with src/app. */
const LAUNCHPAD_PAGES = "creators|curves|liquidity|locks|mine|new|unlocks|verify";
/** Pages of one token, project, vault or receipt: the server renders them for each request. */
const ONE_RECORD = new RegExp(`^/app/(market|receipts|tokens|trust|vaults|launchpad/curves(?!/new([/?#]|$))|launchpad/creators|launchpad(?!/(${LAUNCHPAD_PAGES})([/?#]|$)))/[^/?#]+`);

/**
 * True when a link should wait for the visitor's interest instead of preloading as soon as it is on the screen:
 * - from a public page into the app, whose code (wallet, trading) is most of the site's JavaScript;
 * - to the page of one record: a list of 50 tokens would otherwise ask the server for 50 pages nobody opened.
 */
export function waitsForIntent(href: string, from: string): boolean {
  return ONE_RECORD.test(href) || (IN_APP.test(href) && !IN_APP.test(from));
}
