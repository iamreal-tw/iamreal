// The setting of the admin (`ADMIN`, wrangler.jsonc; ADR-0041): its domain,
// and the Access team domain and application AUD its JWT is checked against
// (access.ts). None of the three is a secret (README.md, "管理後台").

/** The setting `ADMIN`, as wrangler.jsonc writes it. */
export interface AdminSetting {
  /** The admin's domain, e.g. `test-admin.iamreal.tw`. */
  readonly host: string;
  /** The Zero Trust team domain, e.g. `https://steep-sea-44e4.cloudflareaccess.com`: the JWT's `iss`, and where its keys are read from. */
  readonly team_domain: string;
  /** The Access application's AUD, 64 hexadecimal digits: what the JWT's `aud` must hold. */
  readonly aud: string;
}

/** A domain name: lowercase labels, nothing else (no port, no path). */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
/** A team domain: HTTPS, a name of the team's own under cloudflareaccess.com, no path. Only Cloudflare's: it says which keys are trusted. */
const TEAM_DOMAIN = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/;
/** An application's AUD. */
const AUD = /^[0-9a-f]{64}$/;

/** The setting as it is, or undefined for none (absent, or null). */
export const adminSettingOf = (env: Env): unknown => (env as { ADMIN?: unknown }).ADMIN ?? undefined;

/**
 * Whether a request to `hostname` is for the admin: the setting names that
 * host. Read before the setting's form is checked, so that a setting that
 * is wrong takes down the admin only, never the site.
 */
export function isAdminHost(env: Env, hostname: string): boolean {
  const setting = adminSettingOf(env);
  return typeof setting === "object" && setting !== null && (setting as { host?: unknown }).host === hostname;
}

/** What is wrong with the setting's form, or null: the keys of `AdminSetting` and no other, each in its form. */
export function adminSettingProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "ADMIN is not an object";
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "aud,host,team_domain") return "ADMIN is not an object of host, team_domain and aud";
  if (typeof v.host !== "string" || !HOST.test(v.host)) return "ADMIN.host is not a domain name";
  if (typeof v.team_domain !== "string" || !TEAM_DOMAIN.test(v.team_domain)) return "ADMIN.team_domain is not a team domain of Cloudflare Access";
  if (typeof v.aud !== "string" || !AUD.test(v.aud)) return "ADMIN.aud is not an application's AUD";
  return null;
}
