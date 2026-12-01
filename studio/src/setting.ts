// The settings of the studio (wrangler.jsonc, "vars"): `STUDIO`, its domain,
// the site's and the address its mails are sent from, and the three daily limits of
// codes. None is a secret. What the Worker answers reads them (index.ts),
// and so does the check of a deploy build (scripts/deploy-build-checks.ts);
// nothing here reads the environment.

/** The setting `STUDIO`, as wrangler.jsonc writes it. */
export interface StudioSetting {
  /** The studio's domain, e.g. `test-studio.iamreal.tw`: the only host the Worker answers on. */
  readonly host: string;
  /** The domain of the site this studio belongs to, e.g. `test.iamreal.tw`: where the pages link to the privacy statement. */
  readonly site: string;
  /** The address the mails are sent from: the one the binding MAIL allows. */
  readonly mail_from: string;
}

/** A host's name: lowercase labels, nothing else (no port, no path). One label is enough: the browser's test opens the test build at `localhost` (web/test/worker-studio.ts). Which domain a deployed studio is on the check of a deploy build holds (scripts/deploy-build-checks.ts, STUDIOS). */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
/** An address as the setting writes one: lowercase, a name, an @ and a domain of two labels or more. */
const ADDRESS = /^[a-z0-9]([a-z0-9._+-]*[a-z0-9])?@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** What is wrong with the setting's form, or null: `host`, `site` and `mail_from` and no other, each in its form. Which domain and address they are the check of a deploy build's to say. */
export function studioSettingProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "STUDIO is not an object";
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "host,mail_from,site") return "STUDIO is not an object of host, site and mail_from";
  if (typeof v.host !== "string" || !HOST.test(v.host)) return "STUDIO.host is not a domain name";
  if (typeof v.site !== "string" || !HOST.test(v.site)) return "STUDIO.site is not a domain name";
  if (typeof v.mail_from !== "string" || !ADDRESS.test(v.mail_from)) return "STUDIO.mail_from is not an address";
  return null;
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

/** The three limits as the environment sets them: each plain digits, 0 to 100,000; null if one is anything else. */
export function codeLimitsOf(vars: Readonly<Record<string, unknown>>): CodeLimits | null {
  const read = (name: string): number | null => {
    const set = vars[name];
    return typeof set === "string" && /^(0|[1-9][0-9]{0,5})$/.test(set) && Number(set) <= MOST ? Number(set) : null;
  };
  const perEmail = read(CODE_LIMIT_SETTINGS.perEmail);
  const perNetwork = read(CODE_LIMIT_SETTINGS.perNetwork);
  const all = read(CODE_LIMIT_SETTINGS.all);
  return perEmail === null || perNetwork === null || all === null ? null : { perEmail, perNetwork, all };
}
