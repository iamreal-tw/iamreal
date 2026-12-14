// What the phone keeps, for the card proof flow (../card-proof.ts): the island proof, its image, the reminder.
import { APP, emulator } from "./run.ts";
import { waitNode } from "./screen.ts";
import { asked } from "./server.ts";

// 4¾. The home screen with an island proof (#731) ----------------------------------------

/** The files of the island proof the phone keeps (ADR-0016): its public content, and the card's image when the server drew one. */
export const KEPT_PREFS = `/data/data/${APP}/shared_prefs/island_proof.xml`;
export const KEPT_IMAGE = `/data/data/${APP}/files/island_proof_card.png`;
/** The names it keeps its values under (src/main/…/home/KeptProofs.kt). */
export const KEPT_NAMES = new Set(["short_id", "account", "record_seq", "ordinal", "last_card_proof", "face_code", "face_name", "face_credit", "card_image_version", "image_version", "face_permit", "face_permit_expires"]);
/** The image the phone keeps is the card's as it is now. */
export const imageIsNow = async (): Promise<boolean> => {
  const prefs = await emulator.shell(`cat ${KEPT_PREFS}`);
  const of = (name: string): string | undefined => new RegExp(`name="${name}">([^<]+)<`).exec(prefs)?.[1];
  return of("image_version") !== undefined && of("image_version") === of("card_image_version");
};
/** The permit to choose a face the phone keeps with the island proof (#900, #902), and the moment it expires; undefined when it keeps none. */
export const keptPermit = async (): Promise<{ text: string; expires: number } | undefined> => {
  const prefs = await emulator.shell(`cat ${KEPT_PREFS}`);
  const text = /name="face_permit">([^<]+)</.exec(prefs)?.[1];
  const expires = /name="face_permit_expires"(?:>| value=")(\d+)/.exec(prefs)?.[1];
  return text === undefined || expires === undefined ? undefined : { text, expires: Number(expires) };
};
/** The code of the face the phone keeps for the card; undefined for the one the server draws itself. */
export const keptFace = async (): Promise<string | undefined> => /name="face_code">([^<]+)</.exec(await emulator.shell(`cat ${KEPT_PREFS}`))?.[1];
/** The app as it starts again, at the home screen with its card. */
export async function startAgain(): Promise<void> {
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitNode((n) => n.id === "home-card", "the home screen with the island proof, the app started again", 20_000);
}
export const keptFiles = async (): Promise<string[]> => (await emulator.shell(`find /data/data/${APP} -type f -name 'island_proof*'`)).split("\n").map((l) => l.trim()).filter(Boolean).sort();
/** The requests that carry a short ID in their bodies: the card's page, its image, and a face's preview. */
export const cardRequests = (): number => (asked.get("POST /api/v1/card-page") ?? 0) + (asked.get("POST /api/v1/card-image") ?? 0) + (asked.get("POST /api/v1/face-preview") ?? 0);

// 5. The reminder ---------------------------------------------------------------------

/** Where the app keeps the reminder (src/main/…/reminder/Phone.kt), and what is in it. */
export const REMINDER_FILE = `/data/data/${APP}/shared_prefs/reminder.xml`;
export const reminderStored = async (): Promise<string> => await emulator.shell(`cat ${REMINDER_FILE} 2>/dev/null; true`);
export const storedDay = async (): Promise<string | undefined> => /<string name="day">([0-9-]+)<\/string>/.exec(await reminderStored())?.[1];

/** The names of what the phone stores of the reminder. */
export const namesOfReminder = (stored: string): string => [...stored.matchAll(/name="([a-z]+)"/g)].map((m) => m[1]!).sort().join(",");
export const reminderNames = async (): Promise<string> => namesOfReminder(await reminderStored());
