// The section facesOfferingAndBan of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { toBackend } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { FACES, categoryTabs, faceLine, openFaceLink } from "../tools/faces.ts";
import { keptFace, keptPermit, startAgain } from "../tools/kept.ts";
import { check, emulator, waitUntil } from "../tools/run.ts";
import { press, shot, visible, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_IMAGE, CARD_PAGE, asked, failNext } from "../tools/server.ts";
import { atHome, recordsSent } from "../tools/steps.ts";
import { pull } from "./pull-down.ts";

type Face = typeof FACES.dark;

/** What the maintainer does to a face (web/test/app-backend.ts, `PUT /__app-test/face`). */
async function maintainer(action: "stop" | "resume" | "ban" | "unban" | "default", code: string | null, categories?: string[]): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/face", JSON.stringify({ code, do: action, categories }));
  await check(res.status === 204, `the maintainer did ${action} to ${code} (${res.status})`);
}

/** Pulled down, card-page answered: what the phone keeps is what the server says now. */
async function pulled(what: string): Promise<void> {
  const pages = (): number => asked.get(CARD_PAGE) ?? 0;
  const before = pages();
  await pull();
  await check(await waitUntil(() => pages() > before, 20_000), `${what}: pulled down, card-page asked`);
  await sleep(1_500);
}

/** Whether the server's list has the face now (`GET /api/v1/faces`). */
const listed = async (code: string): Promise<boolean> => (JSON.parse((await toBackend("GET", "/api/v1/faces")).text) as { faces: { code: string }[] }).faces.some((f) => f.code === code);

/** The page of faces from the home screen, the app started again so that the list is the server's now. */
async function openPage(what: string): Promise<void> {
  await startAgain();
  await press(app("home.faces"));
  await waitText(say("faces.use"), `${what}: the page of faces, with the permit the phone kept`, 20_000);
  await waitNode((n) => n.id.startsWith("face-"), `${what}: the faces of the first category`, 20_000);
}

/** On the page of faces: [f] pressed, the card shown with it. */
async function preview(f: Face, what: string): Promise<void> {
  await emulator.tap(await waitNode((n) => n.id === `faces-category-${f.category}`, `${what}: the category ${f.category}`));
  await emulator.tap(await waitNode((n) => n.id === `face-${f.code}`, `${what}: the face ${f.code}`));
  await waitText(faceLine(f.name), `${what}: the line of the face picked`, 20_000);
}

/** On the page of faces: [f] previewed, 換成這一張, the home screen once the server has it. */
async function choose(f: Face, what: string): Promise<void> {
  await preview(f, what);
  await press(say("faces.use"));
  await atHome(`${what}: the home screen, the server having the face`, 20_000);
  await check(await keptFace() === f.code, `${what}: the phone keeps ${f.code}`);
}

const back = async (what: string): Promise<void> => {
  await emulator.shell("input keyevent KEYCODE_BACK");
  await atHome(`${what}: the home screen, after the page of faces`, 10_000);
};

/** On the page of faces: whether it says the card's face is no longer offered; [has] a face of its categories, [hasNot] in none of them (each is opened). */
async function pageShows(what: string, o: { stopped: boolean; has?: Face; hasNot?: Face }): Promise<void> {
  const s = await wholeScreen();
  await check(s.includes(say("faces.current_stopped")) === o.stopped, `${what}: the page ${o.stopped ? "says" : "does not say"} the card's face is no longer offered`);
  const { has, hasNot } = o;
  if (has !== undefined) {
    await emulator.tap(await waitNode((n) => n.id === `faces-category-${has.category}`, `${what}: the category ${has.category}`));
    await check(await waitUntil(async () => (await visible()).some((n) => n.id === `face-${has.code}`), 5_000), `${what}: ${has.code} is a face of the page`);
  }
  if (hasNot !== undefined) {
    for (const tab of await categoryTabs()) {
      await emulator.tap(tab);
      await sleep(800);
      await check(!(await visible()).some((n) => n.id === `face-${hasNot.code}`), `${what}: ${hasNot.code} is no face of ${tab.description}`);
    }
  }
}

/**
 * A face no longer offered, and one banned (#1675, #1693), as a cardholder sees them on the phone: the card's face stays when its
 * offering is stopped, and the page of faces says that once changed away it cannot be chosen back; banned, the card is drawn with
 * the site's default (the server's own, or an official face), its choice kept; the ban lifted, the card that did not change has its
 * face again, still not offered, and the card that changed keeps the new one. A face stopped while the list on the phone still has
 * it is refused when it is sent; the card stays. card-page not answered, or the card's image not, nothing kept is lost. The
 * permit the phone keeps chooses throughout: no card proof. Every face is offered and unbanned again at the end, the card on dark.
 */
export async function facesOfferingAndBan(shortId: string): Promise<void> {
  console.log("\nfaces no longer offered, and banned");
  await atHome("the home screen", 10_000);
  await check((await keptPermit()) !== undefined, "the phone keeps a permit to choose a face");
  const records = recordsSent();

  // The card that chose dark.
  await openPage("the card's face first");
  if ((await keptFace()) === FACES.dark.code) await back("dark already");
  else await choose(FACES.dark, "the card's face first");

  // Offering stopped, not banned: the card as it was; the page says it, and dark is no face of the page.
  await maintainer("stop", FACES.dark.code);
  await check(await waitUntil(async () => !(await listed(FACES.dark.code)), 20_000), "stopped: the server's list leaves dark out");
  await pulled("stopped");
  await check(await keptFace() === FACES.dark.code, "stopped: the card keeps dark");
  await waitNode((n) => n.id === "home-card", "stopped: the home screen's card");
  await shot("home-face-stopped");
  await openPage("stopped");
  await waitText(say("faces.current_stopped"), "stopped: the page says the card's face is no longer offered", 20_000);
  await waitText(faceLine(FACES.dark.name), "stopped: the card's face is named under it", 20_000);
  await shot("faces-page-current-stopped");
  await pageShows("stopped", { stopped: true, hasNot: FACES.dark });
  await back("stopped");
  // A link to it: as to any face the list does not have, the home screen stays, and nothing is previewed.
  {
    const lists = asked.get("GET /api/v1/faces") ?? 0;
    const previews = asked.get("POST /api/v1/face-preview") ?? 0;
    await openFaceLink(FACES.dark.code);
    await check(await waitUntil(() => (asked.get("GET /api/v1/faces") ?? 0) > lists, 20_000), "stopped, its link: checked against the list");
    await sleep(1_500);
    await atHome("stopped, its link: the home screen stays", 10_000);
    await check(!(await visible()).some((n) => n.id === "faces-page") && (asked.get("POST /api/v1/face-preview") ?? 0) === previews, "stopped, its link: no page of faces, nothing previewed");
  }

  // Stopped and banned: the server's own default face (none set), the choice kept.
  await maintainer("ban", FACES.dark.code);
  await pulled("stopped and banned");
  await check(await keptFace() === undefined, "stopped and banned: the card is drawn with the server's own face");
  await waitNode((n) => n.id === "home-card", "banned: the home screen's card");
  await shot("home-face-banned-system");
  await openPage("banned");
  await pageShows("banned, the server's own face", { stopped: false, hasNot: FACES.dark });
  await back("banned");

  // An official face as the site's default: the card is drawn with it.
  await maintainer("default", FACES.light.code);
  await pulled("banned, an official default");
  await check(await keptFace() === FACES.light.code, "banned, an official default: the card is drawn with it");
  await shot("home-face-banned-default");
  await openPage("banned, an official default");
  await pageShows("banned, an official default", { stopped: false, has: FACES.light });
  await back("banned, an official default");
  await maintainer("default", null);

  // The ban lifted: dark again for the card that did not change, still not offered.
  await maintainer("unban", FACES.dark.code, [FACES.dark.category]);
  await pulled("unbanned");
  await check(await keptFace() === FACES.dark.code, "unbanned: the card that did not change has dark again");
  await openPage("unbanned, still stopped");
  await pageShows("unbanned, still stopped", { stopped: true, hasNot: FACES.dark });
  await back("unbanned");

  // Offered again: a face of the page, nothing said.
  await maintainer("resume", FACES.dark.code);
  await check(await waitUntil(async () => await listed(FACES.dark.code), 20_000), "resumed: the server's list has dark");
  await openPage("resumed");
  await pageShows("resumed", { stopped: false, has: FACES.dark });
  await back("resumed");

  // Banned while offered: no card can choose it. The card changes to light; the ban lifted, it keeps light.
  await maintainer("ban", FACES.dark.code);
  await pulled("banned while offered");
  await check(await keptFace() === undefined, "banned while offered: the server's own face");
  await openPage("banned while offered");
  await pageShows("banned while offered", { stopped: false, hasNot: FACES.dark });
  await choose(FACES.light, "changed during the ban");
  await maintainer("unban", FACES.dark.code, [FACES.dark.category]);
  await pulled("unbanned after a change");
  await check(await keptFace() === FACES.light.code, "unbanned: the card that changed keeps light");

  // Changed away from a face no longer offered: it cannot be chosen back until it is offered again.
  await openPage("dark again");
  await choose(FACES.dark, "dark again");
  await maintainer("stop", FACES.dark.code);
  await openPage("before changing away");
  await pageShows("before changing away", { stopped: true });
  await choose(FACES.light, "changed away");
  await openPage("changed away");
  await pageShows("changed away", { stopped: false, hasNot: FACES.dark });
  await back("changed away");
  await maintainer("resume", FACES.dark.code);

  // The list on the phone older than the server's: dark stopped after the page had it. 換成這一張: refused, the card stays.
  await openPage("an older list");
  await preview(FACES.dark, "an older list");
  await maintainer("stop", FACES.dark.code);
  await press(say("faces.use"));
  await waitText("face_unknown", "an older list: the server's refusal said", 20_000);
  await shot("faces-page-stopped-when-sent");
  await check(await keptFace() === FACES.light.code && (await keptPermit()) !== undefined, "an older list: the card keeps light, the phone its permit");
  await back("an older list");
  await maintainer("resume", FACES.dark.code);

  // No answer to card-page (as offline): nothing kept changes; the next pull has the server's.
  await maintainer("ban", FACES.light.code);
  failNext.set(CARD_PAGE, { status: 503, code: "busy", requestId: "3c8e0a7b5d1f4e29" });
  await pulled("no answer");
  await check(!failNext.has(CARD_PAGE), "no answer: card-page was not answered");
  await check(await keptFace() === FACES.light.code, "no answer: the card as the phone kept it");
  // The card's image not answered: the face changes all the same, and the home screen draws the card.
  failNext.set(CARD_IMAGE, { status: 503, code: "busy", requestId: "7a1d9c3e5b2f4086" });
  const images = asked.get(CARD_IMAGE) ?? 0;
  await pulled("its image not answered");
  await check(await waitUntil(() => (asked.get(CARD_IMAGE) ?? 0) > images && !failNext.has(CARD_IMAGE), 20_000), "its image not answered: the image was asked for, and not answered");
  await check(await keptFace() === undefined, "its image not answered: the server's own face is kept");
  await waitNode((n) => n.id === "home-card", "its image not answered: the home screen's card");
  await shot("home-face-banned-no-image");
  await maintainer("unban", FACES.light.code, [FACES.light.category]);
  await pulled("light unbanned");
  await check(await keptFace() === FACES.light.code, "light unbanned: the card has light again");

  // As facesFromHome begins: on dark.
  await openPage("back to dark");
  await choose(FACES.dark, "back to dark");
  await check(recordsSent() === records, "no card proof was done in all of it");
  await check((await toBackend("GET", `/p/${shortId}`)).text.includes(FACES.dark.name), `the card's page, /p/${shortId}, names dark again`);
}
