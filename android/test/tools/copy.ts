// The sentences the card proof flow (../card-proof.ts) expects on a screen, read from design/copy/, and its days in words.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./run.ts";

const C = JSON.parse(readFileSync(join(repo, "design", "copy", "card-proof.json"), "utf8")) as Record<string, Record<string, string>>;
export const say = (key: string, values: Record<string, string | number> = {}): string => {
  const [group, item] = key.split(".") as [string, string];
  let s = C[group]?.[item];
  if (s === undefined) throw new Error(`design/copy/card-proof.json has no ${key}`);
  for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

/** The words only the app has (design/copy/app.json). */
const A = JSON.parse(readFileSync(join(repo, "design", "copy", "app.json"), "utf8")) as Record<string, Record<string, string>>;
export const APP_COPY = A as unknown as { splash: { name: string; site: string } };
export const app = (key: string, values: Record<string, string | number> = {}): string => {
  const [group, item] = key.split(".") as [string, string];
  let s = A[group]?.[item];
  if (s === undefined) throw new Error(`design/copy/app.json has no ${key}`);
  for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

/**
 * What a screen reader is told of the card of `account` (done.card_told, #923): the sentence, the card's ordinal and the day
 * it was signed, whichever those two are.
 */
export const cardTold = (account: string): RegExp => {
  const sentence = say("done.card_told", { platform: "Threads", account, ordinal: "\u0000", date: "\u0001" });
  const escaped = sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace("\u0000", "[0-9,]+").replace("\u0001", "[0-9]{4}-[0-9]{2}-[0-9]{2}")}$`);
};

/** The day `weeks` weeks after `date` (YYYY-MM-DD). */
export const weeksAfter = (date: string, weeks: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A day as the app writes it (design/copy/app.md, "日子和時刻"): 2027-02-08（星期一）. */
export const dayText = (date: string): string => app("when.day", { date, weekday: app(`when.${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}`) });
/** The reminder's time unless another is chosen. */
export const NINE = `${app("when.evening")} 9:00`;
