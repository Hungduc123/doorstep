import "server-only";

export type SiteProblem = "no-secret" | "no-address" | "other-address";

/**
 * The address of this site. People sign in to exactly this address, so a
 * signature that some other site has collected opens nothing here.
 *
 * It cannot come from the request alone, because whoever sends a request can
 * write any host into it. Only a copy on your own machine works without a setting.
 */
export function siteAddress(host: string | null): URL | null {
  const { APP_URL, VERCEL_PROJECT_PRODUCTION_URL, NODE_ENV } = process.env;
  const set = APP_URL?.trim() || (VERCEL_PROJECT_PRODUCTION_URL && `https://${VERCEL_PROJECT_PRODUCTION_URL}`);
  if (set) return URL.parse(set);
  const isOwnMachine = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? "");
  return host && (isOwnMachine || NODE_ENV === "development") ? URL.parse(`http://${host}`) : null;
}

const MIN_SECRET_LENGTH = 32;

/** Seals the cookie. Everybody can read this one, so it only works while developing. */
const DEVELOPMENT_SECRET = "doorstep-development-secret-not-for-a-public-site";

export function sessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && secret.length >= MIN_SECRET_LENGTH) return secret;
  return process.env.NODE_ENV === "production" ? null : DEVELOPMENT_SECRET;
}

/** Why nobody can sign in here, if that is so. Only whoever runs the site can fix it. */
export function siteProblem(host: string | null): SiteProblem | null {
  if (!sessionSecret()) return "no-secret";
  const site = siteAddress(host);
  if (!site) return "no-address";
  return site.host === host ? null : "other-address";
}
