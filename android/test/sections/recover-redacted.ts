// A visible receipt is still on the phone when the server refuses an update.
import { toBackend } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { island } from "../tools/island.ts";
import { KEPT_IMAGE, KEPT_PREFS, keptFiles } from "../tools/kept.ts";
import { typeAccount } from "../tools/proof.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { field, press, shot, toTop, visible, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_IMAGE, CARD_PAGE, failNext, server } from "../tools/server.ts";
import { HOME_GET, HOME_UPDATE, pinAndTap, tap } from "../tools/steps.ts";
import { pull } from "./pull-down.ts";

export async function recoverRedacted(): Promise<void> {
  const shortId = island.shortId;
  // Give the saved card a different ordinal while keeping the tapped card's short ID.
  const original = emulator.shell(`cat ${KEPT_PREFS}`);
  const ordinal = original.match(/name="ordinal">(\d+)</)?.[1];
  if (!ordinal) throw new Error("the saved receipt has no ordinal");
  const otherOrdinal = String(Number(ordinal) + 1);
  async function changeSavedOrdinal(from: string, to: string): Promise<void> {
    emulator.shell(`am force-stop ${APP}`);
    const changed = "/data/local/tmp/retry-receipt.xml";
    emulator.shell(`sed 's/name="ordinal">${from}</name="ordinal">${to}</' ${KEPT_PREFS} > ${changed} && cat ${changed} > ${KEPT_PREFS} && rm ${changed}`);
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await waitNode(n => n.id === "home-card", "the phone shows the saved receipt");
  }
  await changeSavedOrdinal(ordinal, otherOrdinal);
  const receipt = emulator.shell(`cat ${KEPT_PREFS}`);
  check(receipt.includes(`name="ordinal">${otherOrdinal}<`), "the saved and tapped cards have different ordinals");
  const image = emulator.shell(`sha256sum ${KEPT_IMAGE}`);
  for (const twoPlatforms of [true, false]) {
    server.secondVisiblePlatform = twoPlatforms;
    if (twoPlatforms) {
      failNext.set("POST /api/v1/records", { status: 400, code: "account_redacted", requestId: "5d0b7e3a9c2f4e61" });
    } else {
      server.redactBeforeSubmit = shortId;
    }
    press(HOME_UPDATE);
    await pinAndTap();
    if (twoPlatforms) {
      await waitText(say("accounts.refresh"), "both visible accounts can be confirmed", 120_000);
      check(wholeScreen().some(text => text.includes("alice.e")), "the second platform is visible");
      press(say("accounts.refresh"));
      await tap();
      await waitText(say("app_sign.confirm_title"), "confirm both accounts", 120_000);
      // The account-display notice can push the confirmation button below the fold.
      if (!field("declare").enabled) {
        await waitNode(n => n.id === "declare" && n.enabled, "both accounts are ready to declare");
      }
      emulator.tap(field("declare"));
    }
    await waitText(say("stops.account_redacted"), "the update was refused", 120_000);
    if (!twoPlatforms) shot("kept-account-refused");
    server.secondVisiblePlatform = false;
    press(say("accounts.switch"));
    await waitNode(n => n.id === "account-threads", "the replacement field");
    toTop();
    check(!wholeScreen().some(text => text.includes("alice")), "the old name is absent on retry");
    toTop();
    check(!visible().some(n => [n.description, n.text].some(label => label.includes("alice"))), "accessibility does not read the old name");
    check(emulator.shell(`cat ${KEPT_PREFS}`) === receipt, "the refusal preserves the receipt");
    check(keptFiles().includes(KEPT_IMAGE) && emulator.shell(`sha256sum ${KEPT_IMAGE}`) === image, "the refusal preserves the image");
    if (twoPlatforms) {
      typeAccount("bob");
      press(say("common.next"));
      await pinAndTap();
      await waitText(say("app_sign.confirm_title"), "confirm the newly typed replacement", 120_000);
      press(say("common.back"));
      await waitNode(n => n.id === "account-threads", "return to the replacement form");
      toTop();
      check(!wholeScreen().some(text => text.includes("alice")), "the replacement prompt stays nameless after another tap");
      toTop();
      shot("kept-account-refused-back");
    } else shot("kept-account-refused-retry");
    press(say("common.cancel"));
    await waitText(HOME_UPDATE, "the visible receipt on the home screen");
  }
  await changeSavedOrdinal(otherOrdinal, ordinal);
  toTop();
  pull();
  await waitText(say("display_stop.redacted"), "the saved card's own page confirms the redaction");
  press(HOME_UPDATE);
  await waitText(say("accounts.redacted_current"), "the current account is redacted");
  press(say("accounts.switch"));
  await waitNode(n => n.id === "account-threads", "the replacement field after choosing to switch");
  typeAccount("bob");
  press(say("common.next"));
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "one fresh tap confirms the replacement", 120_000);
  const warning = say("confirm.linked_redacted", { account: "@bob" }) + say("confirm.uses_switch", { switches_left: 4 });
  check(wholeScreen().includes(warning), "the confirmation includes the link and remaining switches");
  server.toAsk = { proof: "redacted-switch", lines: [CARD_PAGE, CARD_IMAGE] };
  emulator.tap(field("declare"));
  const next = await waitNode(n => n.id === "faces-use" || n.id === "hang-copy", "the replacement was accepted", 180_000);
  if (next.id === "faces-use") {
    emulator.tap(next);
    await waitNode(n => n.id === "hang-copy", "the link to the replacement account");
  }
  check((await toBackend("PUT", "/__app-test/check-threads", JSON.stringify({shortId, current: "bob", kind: "switch", switches: 1}))).status === 204, "replacement used one switch");
  press(say("common.done"));
  await waitText(HOME_UPDATE, "the new account is kept");
  check((await toBackend("PUT", "/__app-test/redact-threads", shortId)).status === 204, "the replacement was redacted");
  press(HOME_UPDATE);
  await pinAndTap();
  await waitText(say("accounts.redacted_current"), "the current account is redacted", 120_000);
  press(say("confirm.button_withdraw_all"));
  await pinAndTap();
  await waitText(say("app_sign.confirm_title_withdraw"), "confirm withdrawal", 120_000);
  check(wholeScreen().includes(say("accounts.redacted_withdraw_kept", { cannot_delete: say("app_sign.cannot_delete") })), "the original records remain public");
  emulator.tap(field("declare"));
  const withdrawn = await waitNode(n => n.text === HOME_GET || n.text === say("done.recorded"), "withdrawal was accepted", 180_000);
  if (withdrawn.text !== HOME_GET) {
    check(wholeScreen().includes(say("kinds.withdraw")), "the receipt reports withdrawal");
    press(say("common.next"));
    await waitText(HOME_GET, "the withdrawn proof was removed");
  }
  check((await toBackend("PUT", "/__app-test/check-threads", JSON.stringify({shortId, current: null, kind: "withdraw", switches: 1}))).status === 204, "withdrawal used no switch");
}
