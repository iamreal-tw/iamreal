// The section newCard of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { secondCard } from "../tools/backend.ts";
import { app, say, weeksAfter } from "../tools/copy.ts";
import { firstFace } from "../tools/faces.ts";
import { hangStep } from "../tools/hang.ts";
import { HANDLE, island, keeps } from "../tools/island.ts";
import { KEPT_PREFS, storedDay } from "../tools/kept.ts";
import { recorded } from "../tools/proof.ts";
import { check, emulator } from "../tools/run.ts";
import { field, hideKeyboard, press, shot, shows, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_IMAGE, CARD_PAGE, countsOfDone, pinsHanded, server } from "../tools/server.ts";
import { pressInSettings } from "../tools/settings.ts";
import { BEFORE, CONFIRM, THREADS, anyStep, atHome, firstTap, homeSaysDone, pinAndTap, recordsSent, startFromHome, step } from "../tools/steps.ts";

/**
 * 我換了新的自然人憑證 of the settings (#1017): what it means, then a first island proof of the new card, the account typed as the old one has it. The phone
 * keeps the new one once it is done. Then an update with the old card, which has the same account: nothing is sent. Returns the new card's short ID.
 */
async function newCard(account: string, date: string): Promise<string> {
  console.log("\n我換了新的自然人憑證: a first island proof of the new card, with the account of the old one");
  const username = account.slice(1);
  await pressInSettings(account, app("settings.new_card"));
  await waitNode((n) => n.id === "new-card", "換了新的自然人憑證", 10_000);
  await shot("new-card");
  {
    const s = await wholeScreen();
    const platform = { platform: THREADS };
    await shows(s, "換了新的自然人憑證", [say("app_new_card.title"), say("app_new_card.intro"), say("app_new_card.same_account", platform), say("app_new_card.link", platform), say("app_new_card.old_stays"), say("app_new_card.renewed"), say("app_new_card.button"), say("common.cancel")]);
    await check(!anyStep(s), "換了新的自然人憑證: no step");
  }
  const [sent, tapsBefore, doneBefore, handed] = [recordsSent(), server.taps, countsOfDone(), pinsHanded];
  server.toAsk = { proof: "new-card", lines: [CARD_PAGE, CARD_IMAGE] };
  await emulator.tap(await field("new-card"));
  await firstTap(secondCard);
  await waitNode((n) => n.id === "card-name", "the name of the new card", 60_000);
  await press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  await check((await field("account-threads")).text === username, `the new card: ${account} is in the field, to be changed or not`);
  await hideKeyboard();
  await press(say("common.next"));
  await pinAndTap(secondCard);
  await waitText(say("app_sign.confirm_title"), "the confirmation of the new card's island proof", 120_000);
  const s = await wholeScreen();
  await shows(s, "the confirmation of the new card's island proof", [CONFIRM, say("app_sign.button_publish_proof")]);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = s.map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  await emulator.tap(await field("declare"));
  await recorded({ name: "new-card", does: "get", account: username, newImage: true }, { tapsBefore, taps: 2, handed: handed + 1, recordsBefore: sent, doneBefore });
  await firstFace({ name: "new-card" });
  await hangStep({ name: "new-card", at: step(6), shortId, account, replaces: true });
  await press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  await homeSaysDone(app("home.finished_got"), "the new card");
  await check((await emulator.shell(`cat ${KEPT_PREFS}`)).includes(`>${shortId}<`), "the phone keeps the new card's island proof");
  await check(await storedDay() === weeksAfter(date, 12), `the reminder is of the new card's island proof: ${await storedDay()}`);

  // The old card, which has the same account: not the island proof the screen said, so nothing is sent.
  const before = recordsSent();
  await startFromHome();
  await pinAndTap();
  await waitNode((n) => n.id === "another-accounts", "the accounts of the old card", 120_000);
  await shot("another-card-accounts");
  await shows(await wholeScreen(), "the accounts of the old card,", [say("accounts.title_single", { platform: THREADS }), say("app_new_card.another_accounts"), say("accounts.declared_now"), account, say("accounts.refresh"), say("common.cancel")]);
  await check(recordsSent() === before, "an update with another card that has the same account: nothing was sent");
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  const prefsAfterCancel = await emulator.shell(`cat ${KEPT_PREFS}`);
  await check(recordsSent() === before && prefsAfterCancel.includes(`>${shortId}<`), "取消: nothing was sent, and the phone still keeps the new card's island proof");
  return shortId;
}

/** The new card, which the phone keeps from now on. */
export async function anotherShortId(): Promise<void> {
  const before = island.shortId;
  const second = await newCard(HANDLE.bob, island.day);
  await check(second !== "" && second !== before, `the new card has a short ID of its own: ${second}`);
  keeps(second, HANDLE.bob);
}
