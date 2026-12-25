/**
 * Addresses the site had before APP_URL. They still open the same site (docs/DOMAIN.md): metadata links of tokens made
 * there are stored on chain, and apps installed on a phone from there keep opening it.
 */
export const FORMER_SITE_HOSTS: readonly string[] = ["ozran.nova-eb45ca.workers.dev"];

/**
 * The site's address for this visitor, without a slash at the end: the former one while they are on it, otherwise the
 * configured one. Cookies belong to one address, so a sign-in has to begin and end on the same one. Only the site's own
 * addresses are ever returned, whatever host a request names.
 */
export function siteOrigin(requestHost: string, appUrl: string): string {
  return FORMER_SITE_HOSTS.includes(requestHost) ? `https://${requestHost}` : appUrl.replace(/\/$/, "");
}

/** The address named in the sign-in message. It must be the one the visitor sees, or the wallet warns about it. */
export function signInHost(requestHost: string, appUrl: string): string {
  return new URL(siteOrigin(requestHost, appUrl)).host;
}
