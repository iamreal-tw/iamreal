// The section switchAccount of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { app, cardTold, say } from "../tools/copy.ts";
import { hangStep } from "../tools/hang.ts";
import { HANDLE, island, keeps } from "../tools/island.ts";
import { cardProof } from "../tools/proof.ts";
import { check, waitUntil } from "../tools/run.ts";
import { press, visible } from "../tools/screen.ts";
import { challengesAsked, server } from "../tools/server.ts";
import { pressInSettings } from "../tools/settings.ts";
import { atHome, homeSaysDone, step } from "../tools/steps.ts";

/**
 * 改成別的帳號 of the settings, its four screens, the other account typed before the PIN: @alice gives way to @bob.
 * The first request for this card proof's challenge, the start's (#553), gets no answer: the app asks once more by itself, and the card proof goes on (#404).
 */
export async function switchAccount(): Promise<void> {
  const challengesBefore = challengesAsked;
  server.dropNextChallenge = true;
  const switched = await cardProof({
    what: "改成別的帳號 of the settings: @bob in place of @alice",
    name: "switch",
    thorough: false,
    start: () => pressInSettings(HANDLE.alice, app("settings.switch_account")),
    does: "switch",
    account: "bob",
    current: "alice",
    newImage: true,
    date: island.day,
  });
  await check(!server.dropNextChallenge && challengesAsked - challengesBefore === 2, `step 2: the challenge that got no answer was asked for once more, and the card proof went on (${challengesAsked - challengesBefore} requests)`);
  await hangStep({ name: "switch", at: step(4, 4), shortId: switched, account: HANDLE.bob });
  await press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  const bobs = await waitUntil(async () => (await visible()).some((n) => n.id === "home-card" && cardTold(HANDLE.bob).test(n.description)), 20_000);
  await check(bobs, `the home screen shows the card of ${HANDLE.bob}`);
  await homeSaysDone(app("home.finished_switched", { account: HANDLE.bob }), "改成別的帳號");
  keeps(switched, HANDLE.bob);
}
