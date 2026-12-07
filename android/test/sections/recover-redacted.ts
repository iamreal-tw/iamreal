// A visible receipt is still on the phone when the server refuses an update.
import { toBackend } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { island } from "../tools/island.ts";
import { KEPT_IMAGE, KEPT_PREFS, keptFiles } from "../tools/kept.ts";
import { typeAccount } from "../tools/proof.ts";
import { check, emulator } from "../tools/run.ts";
import { field, press, shot, toTop, visible, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_IMAGE, CARD_PAGE, server } from "../tools/server.ts";
import { HOME_GET, HOME_UPDATE, pinAndTap } from "../tools/steps.ts";

export async function recoverRedacted(): Promise<void> {
  const shortId = island.shortId;
  // Redact between reading the visible state and forwarding the submission.
  server.redactBeforeSubmit = shortId;
  press(HOME_UPDATE);
  await pinAndTap();
  await waitText(say("stops.account_redacted"), "the update was refused", 120_000);
  shot("kept-account-refused");
  press(say("accounts.switch"));
  await waitNode(n => n.id === "account-threads", "the replacement field");
  toTop();
  check(!wholeScreen().some(text => text.includes("alice")), "the old name is absent on retry");
  toTop();
  check(!visible().some(n => n.description.includes("alice")), "accessibility does not read the old name");
  check(!emulator.shell(`cat ${KEPT_PREFS}`).includes("alice") && !keptFiles().includes(KEPT_IMAGE), "the visible receipt and old image are gone");
  shot("kept-account-refused-retry");
  press(say("common.cancel"));
  await waitText(HOME_UPDATE, "the redacted receipt on the home screen");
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
