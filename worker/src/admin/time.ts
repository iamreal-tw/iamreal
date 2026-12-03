// Times as the admin's pages show them: in Taiwan, where the maintainers
// are, to the minute, and the page says so (#931, "回饋"). The public files,
// the feedback's names, the paths and what the AI reads stay in UTC.
import { formatDay, startOfTaiwanDay, taiwanDay } from "iamreal-protocol/date.ts";

/** The date in Taiwan of a time in milliseconds since the epoch: `2026-11-30`. */
export const taiwanDate = (ms: number): string => formatDay(taiwanDay(ms));

/** A time in UTC, `2026-11-29T18:30:00Z`, as the time in Taiwan: `2026-11-30 02:30`. The page it is on says which zone it is. */
export function taiwanTime(time: string): string {
  const ms = Date.parse(time);
  const sinceMidnight = ms - startOfTaiwanDay(taiwanDay(ms));
  return `${taiwanDate(ms)} ${new Date(sinceMidnight).toISOString().slice(11, 16)}`;
}

/** The same with the zone after it, where nothing else on the page says it. */
export const taiwanTimeWithZone = (time: string): string => `${taiwanTime(time)} 台灣時間`;
