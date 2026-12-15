// The section earlyAccess of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { toBackend } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { field, hideKeyboard, press, shot, shows, textsOf, visible, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_STEP, atHome, startFromHome } from "../tools/steps.ts";

/** The codes the back end takes, comma-separated; empty: the switch is off (app-backend.ts, PUT /__app-test/early-access). */
async function setCodes(codes: string): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/early-access", codes);
  if (res.status !== 204) throw new Error(`setting the early-access codes: HTTP ${res.status}`);
}

/** The screen of the early-access code, and whether it says the code sent was refused. */
async function atCode(where: string, refused: boolean): Promise<void> {
  await waitText(say("early_access.title"), `${where}: the screen of the early-access code`, 30_000);
  const s = await wholeScreen();
  await shows(s, `${where}, the code,`, [say("early_access.title"), say("early_access.lead"), say("early_access.label"), say("early_access.next")]);
  await check(s.includes(say("early_access.refused")) === refused, `${where}: the refusal ${refused ? "is" : "is not"} said`);
  await check(!s.includes(CARD_STEP), `${where}: no step of the card proof yet`);
}

/** Types [code] into the empty field and presses 下一步. */
async function typeCode(code: string): Promise<void> {
  await emulator.tap(await field("early-access-code"));
  await emulator.type(code);
  await hideKeyboard();
  await press(say("early_access.next"));
}

/** 感應卡片 came up: the card proof went on past the code. Then 取消, back to the home screen. */
async function pastCode(where: string): Promise<void> {
  await waitNode((n) => n.id === "card-start", `${where}: 感應卡片`, 30_000);
  await press(say("common.cancel"));
  await atHome(`${where}: back to the home screen`);
}

/**
 * The early-access code (#1759): while the back end takes card proofs only with a code, the app asks for it after the home
 * screen's button and before anything touches the card; a refused one is asked for again with a sentence; one taken is not
 * asked for again while the app runs, and asked for again once the server refuses it. With the switch off, no screen.
 */
export async function earlyAccess(): Promise<void> {
  console.log("\nthe early-access code");
  await setCodes("INVITE1");
  try {
    await emulator.shell(`am force-stop ${APP}`);
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await atHome("the app opened with the early-access codes set");
    await startFromHome();
    await atCode("the first start", false);
    await shot("early-access-asked");

    // A code the back end does not take (upper and lower case are different codes): the same screen, with the sentence, the field empty.
    await typeCode("invite1");
    await atCode("a wrong code", true);
    await check((await field("early-access-code")).text === "", "a wrong code: the field is empty again");
    await shot("early-access-refused");

    // The code: taken, and 感應卡片 comes up. (The spaces around a code are the unit test's: the emulator types no space.)
    await typeCode("INVITE1");
    await pastCode("the code taken");

    // The app still running: not asked for again.
    await startFromHome();
    await pastCode("the code kept in memory");

    // The maintainer replaced the codes: the one in memory is refused, and asked for again.
    await setCodes("OTHER-CODE");
    await startFromHome();
    await atCode("the kept code refused", true);
    await press(say("common.cancel"));
    await atHome("the code's screen cancelled");

    // Off: no screen.
    await setCodes("");
    await startFromHome();
    await pastCode("early access off");
    await check(!textsOf(await visible()).includes(say("early_access.title")), "early access off: the home screen says nothing of a code");
  } finally {
    await setCodes("");
  }
}
