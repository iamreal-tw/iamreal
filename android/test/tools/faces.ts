// 選一張卡面, for the card proof flow (../card-proof.ts): the faces, and the first one chosen after a card proof.
import { type Node, sleep } from "../emulator.ts";
import { say } from "./copy.ts";
import { APP, check, emulator, waitUntil } from "./run.ts";
import { shot, shows, textsOf, visible, waitNode, waitText } from "./screen.ts";
import { designShot } from "./screenshots.ts";
import { CARD_PAGE, FIRST_MS, SUBMISSION, asked, askedAt, askings, pictureLines, sentAt, server, tookMs } from "./server.ts";
import { step } from "./steps.ts";

// 你的島民證明 and the page of faces ------------------------------------------------------

/** The faces web/test/app-backend.ts lists: the row is [dark, light]; dark is in the category 第一類, light in 第二類. */
export const FACES = {
  dark: { code: "test-dark", name: "測試卡面甲", category: "first", categoryName: "第一類" },
  light: { code: "test-light", name: "測試卡面乙", category: "second", categoryName: "第二類" },
};
/** The line under the card: the face's name and credit, a full-width space between them. */
export const faceLine = (name: string): string => `${name}\u3000${name === FACES.dark.name ? "測試設計師" : "島民證明"}`;
/** The categories' tabs on the screen (each reads as its name), left to right. */
export const categoryTabs = async (): Promise<Node[]> => (await visible()).filter((n) => n.id.startsWith("faces-category-")).sort((a, b) => a.left - b.left);
/** Verify the recommendation starts with the limited face, then open its own category. */
export async function limitedCategory(face: string, screen: string): Promise<void> {
  const recommendation = await waitNode((n) => n.id === "faces-category-:recommended", "the recommendation tab", 20_000);
  await emulator.tap(recommendation);
  const limited = await waitNode((n) => n.id === `face-${face}`, "the recommended limited face", 20_000);
  const ordinary = await waitNode((n) => n.id === `face-${FACES.dark.code}`, "the next recommended face", 20_000);
  await check(limited.top < ordinary.top || (limited.top === ordinary.top && limited.left < ordinary.left), "the limited face is recommended first");
  await shot(`${screen}-limited-recommendations`);
  const tab = await waitNode((n) => n.id === "faces-category-:limited", "the limited category", 20_000);
  await check(tab.description === say("faces.limited"), "the limited category uses the shared copy");
  // After 熱門 and 新上架, before the others (#1918).
  const tabs = await categoryTabs();
  const leading = new Set(["faces-category-:recommended", "faces-category-popular", "faces-category-new-listings"]);
  await check(tabs.every((n) => n.id === tab.id || (leading.has(n.id) ? n.left < tab.left : n.left > tab.left)), "the limited category comes after 熱門 and 新上架");
  await emulator.tap(tab);
  await check(await waitUntil(async () => {
    const nodes = await visible();
    return nodes.some((n) => n.id === `face-${face}`) &&
      !nodes.some((n) => n.id === `face-${FACES.dark.code}` || n.id === `face-${FACES.light.code}`);
  }), "the limited category contains only the limited face");
  // Under its name, up to which ordinal (#1918): a tile reads as its name, then that line.
  const badge = say("faces.limited_badge", { limit: server.limitedFace!.max_ordinal.toLocaleString("en-US") });
  await waitNode((n) => n.id === `face-${face}` && n.description.startsWith(`${server.limitedFace!.name}, ${badge}`), "the limited face's line under its name");
  await shot(`${screen}-limited-category`);
}

/** The button of the page of faces. At the bottom of the screen, where `find` takes nothing for being there whole. */
export const useButton = (): Promise<Node> => waitNode((n) => n.id === "faces-use", "the button of the page of faces");
export const faceRequests = (): { previews: number; chosen: number } => ({ previews: asked.get("POST /api/v1/face-preview") ?? 0, chosen: asked.get("POST /api/v1/card-face") ?? 0 });

/** The same VIEW intent as an app link. The fake build has no verified domain filter. */
export async function openFaceLink(code: string): Promise<void> {
  await openAppAddress(`https://test-app.iamreal.tw/faces/${code}`);
}

export async function openAppAddress(address: string): Promise<void> {
  const quoted = `'${address.replaceAll("'", "'\\''")}'`;
  await emulator.shell(`am start -W -a android.intent.action.VIEW -d ${quoted} -n ${APP}/tw.iamreal.app.MainActivity`);
}

/** The server answering as on an ordinary network, how long after the submission's answer the card and the thumbnails had all come (#880). */
async function soonAfterTheSubmission(): Promise<void> {
  const submitted = sentAt.get(SUBMISSION)!;
  const ms = Math.max(...pictureLines.map((line) => (sentAt.get(line) ?? Infinity) - submitted));
  console.log(`#880 Android: the card and the thumbnails came ${ms} ms after the submission's answer`);
  for (const line of [CARD_PAGE, "GET /api/v1/faces", ...pictureLines]) {
    console.log(`   ${line.slice(0, 40)}: asked ${askedAt.get(line)! - submitted} ms after it, answered after ${sentAt.get(line)! - submitted} ms, of which the back end here ${tookMs.get(line)} ms`);
  }
  await check(pictureLines.every((line) => !line.startsWith("GET") || sentAt.get(line)! < submitted), "選一張卡面: the thumbnails came before the submission");
  const own = askings.at(-1)!.ms ?? Infinity;
  await check(own < FIRST_MS, `選一張卡面, the first time: the app asked for the card within ${FIRST_MS} ms of the submission's answer (${own} ms)`);
  server.slow = false;
}

/**
 * 選一張卡面, right after a card's first island proof (design/copy/card-proof.md, "選一張卡面"): the card, the categories and their faces, as on
 * the page of faces, and 選這張卡面. A face pressed is only previewed; the button sends it, once, and goes on to 放到 Threads 個人檔案.
 * Nothing pressed, the button goes on at once and nothing is sent. `pick`: the face of the next category, by sliding to it.
 */
export async function firstFace(o: { name: string; pick?: typeof FACES.dark; linked?: typeof FACES.light; limited?: string; design?: string }): Promise<void> {
  console.log(`\n選一張卡面 (${o.name})`);
  await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
  if (server.slow) await soonAfterTheSubmission();
  if (o.linked !== undefined) await waitText(faceLine(o.linked.name), "the first picker previews the linked face", 20_000);
  if (o.limited !== undefined && o.linked !== undefined) {
    await limitedCategory(o.limited, "first-picker");
    const linked = o.linked;
    await emulator.tap(await waitNode((n) => n.id === "faces-category-popular", "the linked face's first category"));
    await waitNode((n) => n.id === `face-${linked.code}`, "the linked face's tile");
  }
  const before = faceRequests();
  await shot(`first-face-${o.name}`);
  {
    const s = textsOf(await visible());
    await shows(s, "選一張卡面", [step(5), say("app_sign.face_title"), say("app_sign.face_use")]);
    await check(![say("common.back"), say("faces.title"), say("faces.all"), say("faces.use"), say("faces.unavailable"), say("app_faces.not_changed"), say("hang.copy")].some((x) => s.includes(x)), "選一張卡面: no 上一步, and nothing of step 6 yet");
    await check((await useButton()).enabled, "選一張卡面: the card's own face can be gone on with");
  }
  if (o.pick !== undefined) {
    const f = o.pick;
    // The faces slid to the side: the next category. With limited faces it is the one after 限定, which comes after 熱門 (#1918).
    if (o.limited !== undefined) {
      const limited = o.limited;
      await emulator.tap(await waitNode((n) => n.id === "faces-category-:limited", "the limited category"));
      await waitNode((n) => n.id === `face-${limited}` && n.left >= 0, "the limited category, before sliding on");
    }
    const { width, height } = await emulator.size();
    await emulator.shell(`input swipe ${Math.floor(width * 0.85)} ${Math.floor(height * 0.75)} ${Math.floor(width * 0.1)} ${Math.floor(height * 0.75)} 250`);
    // The first category has both faces, the next one only this one.
    await waitUntil(async () => !(await visible()).some((n) => n.id === `face-${FACES.light.code}`));
    await emulator.tap(await waitNode((n) => n.id === `face-${f.code}` && n.left >= 0 && n.right <= width, `the face ${f.code}, slid to`));
    await waitText(faceLine(f.name), "the line of the face previewed", 20_000);
    {
      const selected = (await visible()).filter((n) => n.selected).map((n) => n.id).sort();
      await check(JSON.stringify(selected) === JSON.stringify([`face-${f.code}`, `faces-category-${f.category}`]), `選一張卡面: the face previewed and its category, and no other, are read as selected (${JSON.stringify(selected)})`);
    }
    await waitText(say("faces.designer_notice"), "the notice before the designer face is chosen");
    await shot("first-face-designer-notice");
    await sleep(5_000);
    await check(faceRequests().chosen === before.chosen, "選一張卡面: a face pressed is only previewed, nothing is sent");
  }
  if (o.design !== undefined) await designShot(o.design);
  await emulator.tap(await useButton());
  await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 20_000);
  const sent = faceRequests().chosen - before.chosen;
  await check(sent === (o.pick === undefined ? 0 : 1), o.pick === undefined ? "選這張卡面 with the card's own face: nothing is chosen" : `選這張卡面 chose the face, once (${sent})`);
}
