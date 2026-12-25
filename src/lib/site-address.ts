/**
 * Addresses the site had before APP_URL. They still open the same site (docs/DOMAIN.md): metadata links of tokens made
 * there are stored on chain, and apps installed on a phone from there keep opening it.
 */
export const FORMER_SITE_HOSTS: readonly string[] = ["ozran.nova-eb45ca.workers.dev"];

/**
 * The address named in the sign-in message. It must be the one the visitor sees, or the wallet warns about it. Only the
 * site's own addresses are ever named; any other request host gets the configured one.
 */
export function signInHost(requestHost: string, appUrl: string): string {
  return FORMER_SITE_HOSTS.includes(requestHost) ? requestHost : new URL(appUrl).host;
}
