// The island proof the phone keeps as the sections of the card proof flow (../card-proof.ts) go, and one of the part's own.
import { OWN } from "../parts.ts";
import { today } from "./backend.ts";
import { app, say, weeksAfter } from "./copy.ts";
import { useButton } from "./faces.ts";
import { storedDay } from "./kept.ts";
import { recorded } from "./proof.ts";
import { check, emulator } from "./run.ts";
import { field, press, waitNode, waitText, wholeScreen } from "./screen.ts";
import { CARD_IMAGE, CARD_PAGE, countsOfDone, pinsHanded, server } from "./server.ts";
import { atHome, getToSign, pinAndTap, recordsSent } from "./steps.ts";

/** Every short ID a screen showed. */
export const shortIds: string[] = [];
/** The island proof the phone keeps: its account and the day it was made, by the back end's clock. */
export const island = { shortId: "", account: "", day: today };
export const HANDLE = { alice: "@alice", bob: "@bob" };
/** The island proof the phone keeps from now on. */
export function keeps(shortId: string, account: string): void {
  if (!shortIds.includes(shortId)) shortIds.push(shortId);
  Object.assign(island, { shortId, account });
}

/**
 * An island proof of the part's own, the shortest way: its sections begin with one that a part before them made in the flow of one phone.
 * What its screens say is read in firstProof; here, that it was recorded, that the phone keeps it, and that the reminder is on.
 */
export async function ownProof(account: "alice" | "bob"): Promise<void> {
  console.log(`\nan island proof of this part's own: @${account}`);
  const o = { tapsBefore: server.taps, taps: 2, handed: pinsHanded + 1, recordsBefore: recordsSent(), doneBefore: countsOfDone() };
  server.toAsk = { proof: OWN.name, lines: [CARD_PAGE, CARD_IMAGE] };
  await atHome("the home screen");
  await getToSign(account);
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = (await wholeScreen()).map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  await check(shortId !== "", `the confirmation shows how the card's short ID begins: ${shortId}`);
  await emulator.tap(await field("declare"));
  await recorded({ name: OWN.name, does: "get", account, newImage: true }, o);
  await emulator.tap(await useButton());
  await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 20_000);
  await press(say("common.done"));
  await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000);
  // 開啟提醒 of the home screen's question opens the screen of the interval and the time, with the same words at its end.
  await press(app("reminder.turn_on"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, from the home screen's question");
  await press(app("reminder.turn_on"));
  await atHome("the home screen, the reminder on", 10_000);
  await check(await storedDay() === weeksAfter(today, 12), `開啟提醒 of the home screen's question, and of the screen it opens: the reminder is 12 weeks on: ${await storedDay()}`);
  keeps(shortId, `@${account}`);
}
