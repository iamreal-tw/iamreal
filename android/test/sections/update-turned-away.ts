// The section updateTurnedAway of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { today } from "../tools/backend.ts";
import { app, weeksAfter } from "../tools/copy.ts";
import { island } from "../tools/island.ts";
import { storedDay } from "../tools/kept.ts";
import { cardProof } from "../tools/proof.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { textsOf, visible } from "../tools/screen.ts";
import { atHome, homeSaysDone } from "../tools/steps.ts";

/** A card proof again, the same day: 更新島民證明 of the home screen, one screen, and the home screen again. */
export async function updateTurnedAway(): Promise<void> {
  await cardProof({
    what: "a card proof again: 更新島民證明; too many people on the way",
    name: "again",
    thorough: false,
    does: "update",
    turnedAway: true,
    shortId: island.shortId,
    account: "alice",
    current: "alice",
    date: today,
  });
  await homeSaysDone(app("home.finished_updated"), "更新島民證明");
  await check(await storedDay() === weeksAfter(today, 12), `the card proof set the reminder again, 12 weeks on: ${await storedDay()}`);
  await emulator.shell(`am force-stop ${APP}; am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the next launch after a successful update");
  await check(!textsOf(await visible()).includes(app("interrupted_proof.title")), "a successful calculation leaves no notice at launch");
}
