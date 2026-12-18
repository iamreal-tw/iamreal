// The settings of the studio (wrangler.jsonc, "vars"): `STUDIO`, its domain,
// the site's, the public data's and the address its mails are sent from, the three daily limits of
// codes, and `REVIEW`, the review pages' (src/review/), which an environment
// has once its Access application is made. None is a secret. What the Worker answers reads them (index.ts),
// and so does the check of a deploy build (scripts/deploy-build-checks.ts);
// nothing here reads the environment.

/** The setting `STUDIO`, as wrangler.jsonc writes it. */
export interface StudioSetting {
  /** The studio's domain, e.g. `test-studio.iamreal.tw`: the only host the Worker answers on. */
  readonly host: string;
  /** The domain of the site this studio belongs to, e.g. `test.iamreal.tw`: where the pages link to the privacy statement. */
  readonly site: string;
  /** The domain of the site's public data, e.g. `test-data.iamreal.tw`: where the picture of a listed face is. The studio links to it and asks it for nothing. */
  readonly data: string;
  /** The address the mails are sent from: the one the binding MAIL allows. */
  readonly mail_from: string;
}

/** A domain name: lowercase labels, nothing else (no port, no path). */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
/** An address as the setting writes one: lowercase, a name, an @ and a domain of two labels or more. */
const ADDRESS = /^[a-z0-9]([a-z0-9._+-]*[a-z0-9])?@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** What is wrong with the setting's form, or null: `host`, `site`, `data` and `mail_from` and no other, each in its form. Which domain and address they are the check of a deploy build's to say. */
export function studioSettingProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "STUDIO is not an object";
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "data,host,mail_from,site") return "STUDIO is not an object of host, site, data and mail_from";
  if (typeof v.host !== "string" || !HOST.test(v.host)) return "STUDIO.host is not a domain name";
  if (typeof v.site !== "string" || !HOST.test(v.site)) return "STUDIO.site is not a domain name";
  if (typeof v.data !== "string" || !HOST.test(v.data)) return "STUDIO.data is not a domain name";
  if (typeof v.mail_from !== "string" || !ADDRESS.test(v.mail_from)) return "STUDIO.mail_from is not an address";
  return null;
}

/** The public card-face page, for the designer and the review result. */
export const facePageAddress = (setting: Pick<StudioSetting, "site">, code: string): string => `https://${setting.site}/faces/${code}`;

/** The public addresses that go with a listed work, in its mail and on its page. */
export function addressesOf(setting: StudioSetting, { code, picture }: { readonly code: string; readonly picture: string }) {
  return {
    site: `https://${setting.site}/`,
    picture: `https://${setting.data}/${picture}`,
    facePage: facePageAddress(setting, code),
  };
}

/** Whether the setting is in its form (`studioSettingProblem`). */
export const isStudioSetting = (value: unknown): value is StudioSetting => studioSettingProblem(value) === null;

/** The most mails of a code a day (Taiwan's): to one email, from one network, by the whole studio. */
export interface CodeLimits {
  readonly perEmail: number;
  readonly perNetwork: number;
  readonly all: number;
}

/** The settings of the three limits, by the field of `CodeLimits` each sets. */
export const CODE_LIMIT_SETTINGS = { perEmail: "CODES_PER_EMAIL_PER_DAY", perNetwork: "CODES_PER_NETWORK_PER_DAY", all: "CODES_PER_DAY" } as const;

/** The most a limit may be set to. */
const MOST = 100_000;
export const dailyLimit = (value: unknown): number | null =>
  typeof value === "string" && /^(0|[1-9][0-9]{0,5})$/.test(value) && Number(value) <= MOST ? Number(value) : null;

/** The three limits as the environment sets them: each plain digits, 0 to 100,000; null if one is anything else. */
export function codeLimitsOf(vars: Readonly<Record<string, unknown>>): CodeLimits | null {
  const read = (name: string) => dailyLimit(vars[name]);
  const perEmail = read(CODE_LIMIT_SETTINGS.perEmail);
  const perNetwork = read(CODE_LIMIT_SETTINGS.perNetwork);
  const all = read(CODE_LIMIT_SETTINGS.all);
  return perEmail === null || perNetwork === null || all === null ? null : { perEmail, perNetwork, all };
}

/**
 * The setting `REVIEW`, as wrangler.jsonc writes it (README.md, "審核頁"):
 * the Access application in front of the review pages, and where the mail
 * of new sign-ups goes. An environment without it has no review pages (every
 * path under /admin/ is 404) and sends no such mail.
 */
export interface ReviewSetting {
  /** The Zero Trust team domain, e.g. `https://steep-sea-44e4.cloudflareaccess.com`: the JWT's `iss`, and where its keys are read from. */
  readonly team_domain: string;
  /** The AUD of the review pages' own Access application, 64 hexadecimal digits: what the JWT's `aud` must hold. Never the back end's admin's (README.md says why). */
  readonly aud: string;
  /** The maintainers' address the mail of new sign-ups is sent to. */
  readonly notify_to: string;
}

/** A team domain: HTTPS, a name of the team's own under cloudflareaccess.com, no path. Only Cloudflare's: it says which keys are trusted. */
const TEAM_DOMAIN = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/;
/** An application's AUD. */
const AUD = /^[0-9a-f]{64}$/;

/** What is wrong with the setting's form, or null: `team_domain`, `aud` and `notify_to` and no other, each in its form. */
export function reviewSettingProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "REVIEW is not an object";
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "aud,notify_to,team_domain") return "REVIEW is not an object of team_domain, aud and notify_to";
  if (typeof v.team_domain !== "string" || !TEAM_DOMAIN.test(v.team_domain)) return "REVIEW.team_domain is not a team domain of Cloudflare Access";
  if (typeof v.aud !== "string" || !AUD.test(v.aud)) return "REVIEW.aud is not an application's AUD";
  if (typeof v.notify_to !== "string" || !ADDRESS.test(v.notify_to)) return "REVIEW.notify_to is not an address";
  return null;
}

/** Whether the setting is in its form (`reviewSettingProblem`). */
export const isReviewSetting = (value: unknown): value is ReviewSetting => reviewSettingProblem(value) === null;
