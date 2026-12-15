// The card proof flow in its parts (#1034): which section (sections/, a file
// each, which card-proof.ts runs) is in which part, and what came of all the
// parts together. Nothing runs here. flow.ts, next to this file, runs a part or all of them; on GitHub
// each part has a runner of its own, at the same time as the others
// (.github/workflows/android-flow.yml).
//
// Every section is in exactly one part, and a part starts with a card and a
// phone that have nothing. Where its sections begin with an island proof,
// the part first gets one of its own (tools/island.ts, ownProof).
// worker/test/android-flow.test.ts checks this table, and that the workflow
// has as many parts as it.
//
// To have more or fewer parts: change PARTS, and the list of numbers in the
// workflow, which that test compares with it.
//
// The apps in the stores are run with the parts.ts of their own commit
// (.github/old-apps/android.ts, #1771): it reads PARTS, plan(...).proofs[].kind
// and the section firstProof. Keep those names and shapes.

/** What a card proof of a section leaves: its record's kind (web/test/app-backend.ts), and what the app does for it. */
export interface Proof {
  name: string;
  kind: "first" | "refresh" | "switch" | "withdraw";
  /** The card is read before the PIN is typed: 取得我的島民證明. */
  cardFirst?: true;
  /** What the app asks of the card once it is recorded (#880): its page, and its image where the phone has none of that version. */
  asks?: "page" | "page and image";
}

/**
 * What the card and the phone have as a section begins, and as it ends.
 * - new: a card without a record, a phone that keeps nothing
 * - asks: @alice's first island proof, the home screen asking about the reminder for the first time
 * - @alice, @bob: the phone keeps that account's island proof, made on the day it is, the reminder on
 * - @alice twice: the same, the card having two records of that day
 * - @alice three times: the card at the day's limit
 * - forgotten: the card declares @alice, the phone keeps nothing, the reminder on
 * - withdrawn: the new card's account withdrawn, the phone keeps nothing, the reminder on
 * - off: the same, the reminder turned off
 */
export type State = "new" | "asks" | "@alice" | "@alice twice" | "@alice three times" | "forgotten" | "@bob" | "withdrawn" | "off";

export interface Section {
  from: State;
  to: State;
  leaves?: readonly Proof[];
  /** What the counts the app sends say of it, each `<event>:<reason>`, or `action:<action>:<tap>`. */
  counts?: readonly string[];
}

/** The sections, in the order one phone and one card can go through all of them. */
export const SECTIONS = {
  anotherCardThenCancel: { from: "new", to: "new", counts: ["retry:other_card"] },
  noSecureChannel: { from: "new", to: "new", counts: ["stop:channel"] },
  interruptions: { from: "new", to: "new", counts: ["retry:other_card", "stop:pin_incorrect", "stop:card_locked", "retry:pin_maybe_received", "stop:idle", "action:tap_dropped:1"] },
  noClockOfThePin: { from: "new", to: "new" },
  leavingTheApp: { from: "new", to: "new" },
  oldVersionAndNoNfc: { from: "new", to: "new", counts: ["stop:app_too_old", "stop:no_nfc"] },
  feedbackForms: { from: "new", to: "new" },
  stoppedTakingCardProofs: { from: "new", to: "new", counts: ["stop:server_paused"] },
  earlyAccess: { from: "new", to: "new", counts: ["stop:server_other"] },
  firstProof: { from: "new", to: "asks", leaves: [{ name: "first", kind: "first", cardFirst: true, asks: "page and image" }] },
  reminderFromHome: { from: "asks", to: "@alice" },
  settingsWithProof: { from: "@alice", to: "@alice" },
  homeWithProof: { from: "@alice", to: "@alice" },
  recoverRedacted: { from: "@alice", to: "withdrawn", leaves: [{ name: "redacted-switch", kind: "switch", asks: "page and image" }, { name: "redacted-withdraw", kind: "withdraw" }] },
  leftAnUpdate: { from: "@alice", to: "@alice" },
  updateTurnedAway: { from: "@alice", to: "@alice twice", leaves: [{ name: "again", kind: "refresh", asks: "page" }] },
  facesOfferingAndBan: { from: "@alice twice", to: "@alice twice" },
  facesFromHome: { from: "@alice twice", to: "@alice three times", leaves: [{ name: "face", kind: "refresh", asks: "page" }] },
  atDailyLimit: { from: "@alice three times", to: "@alice three times" },
  pullDown: { from: "@alice three times", to: "@alice" },
  forgetFromSettings: { from: "@alice", to: "forgotten" },
  firstWithTheCardsAccount: { from: "forgotten", to: "forgotten" },
  anotherAccountTyped: { from: "forgotten", to: "@alice", leaves: [{ name: "other-phone", kind: "refresh", cardFirst: true, asks: "page and image" }], counts: ["action:tap_dropped:3"] },
  switchAccount: { from: "@alice", to: "@bob", leaves: [{ name: "switch", kind: "switch", asks: "page and image" }] },
  updateWithoutAccount: { from: "@bob", to: "@bob" },
  noChannelAtTheThirdTap: { from: "@bob", to: "@bob", counts: ["stop:channel"] },
  anotherListTooLate: { from: "@bob", to: "@bob", counts: ["stop:idle"] },
  pinTypedAgainForTheThirdTap: { from: "@bob", to: "@bob" },
  updateWithAnotherCard: { from: "@bob", to: "@bob" },
  newCard: { from: "@bob", to: "@bob", leaves: [{ name: "new-card", kind: "first", cardFirst: true, asks: "page and image" }] },
  withdrawal: { from: "@bob", to: "withdrawn", leaves: [{ name: "withdrawal", kind: "withdraw" }] },
  reminderComes: { from: "withdrawn", to: "off" },
} as const satisfies Record<string, Section>;
export type SectionName = keyof typeof SECTIONS;

/**
 * The parts, balanced by the time each section takes on GitHub's runner (#1757: the median of six runs, 2026-12-14). With the runner's
 * own steps a part takes about 8 to 14 minutes; a part that begins with an island proof of its own spends about a minute and a half on it.
 * Part 5 is the longest: its sections are one chain of states, and no part can begin in the middle of it. stoppedTakingCardProofs comes
 * before a part's own island proof, which is what shows that a card proof goes through once they are taken again.
 */
export const PARTS: readonly (readonly SectionName[])[] = [
  ["interruptions", "anotherCardThenCancel"],
  ["noSecureChannel", "noClockOfThePin", "leavingTheApp", "updateWithoutAccount", "noChannelAtTheThirdTap", "anotherListTooLate", "pinTypedAgainForTheThirdTap"],
  ["oldVersionAndNoNfc", "feedbackForms", "earlyAccess"],
  ["firstProof", "reminderFromHome", "settingsWithProof", "homeWithProof", "leftAnUpdate"],
  ["updateTurnedAway", "facesOfferingAndBan", "facesFromHome", "atDailyLimit", "pullDown"],
  ["forgetFromSettings", "firstWithTheCardsAccount", "anotherAccountTyped", "switchAccount"],
  ["stoppedTakingCardProofs", "recoverRedacted"],
  ["updateWithAnotherCard", "newCard", "withdrawal", "reminderComes"],
];

/** Sections that can start and finish without any record being accepted. */
export const NO_RECORD_PARTS = PARTS.map((part) => part.filter((name) => {
  const section: Section = SECTIONS[name];
  return section.from === "new" && section.to === "new" && !section.leaves?.length;
}));

/** A part's own island proof, for sections that begin with one: not a section, so that it is in none of the counts of the whole flow. */
export const OWN: Proof = { name: "own", kind: "first", cardFirst: true, asks: "page and image" };

export interface Plan {
  /** What the part does, in order: its sections, and where it gets an island proof of its own, for which account. */
  steps: ({ section: SectionName } | { own: "alice" | "bob" })[];
  /** Every card proof it does, in order. */
  proofs: Proof[];
  /** What the card and the phone have at its end. */
  ends: State;
}

/** What a part with these sections does. Throws where a section cannot begin with what the one before it left. */
export function plan(sections: readonly SectionName[]): Plan {
  const p: Plan = { steps: [], proofs: [], ends: "new" };
  for (const name of sections) {
    const s: Section = SECTIONS[name];
    if (p.ends === "new" && (s.from === "@alice" || s.from === "@bob")) {
      p.steps.push({ own: s.from === "@alice" ? "alice" : "bob" });
      p.proofs.push(OWN);
      p.ends = s.from;
    }
    if (p.ends !== s.from) throw new Error(`${name} begins with "${s.from}", and what is before it in its part ends with "${p.ends}"`);
    p.steps.push({ section: name });
    p.proofs.push(...(s.leaves ?? []));
    p.ends = s.to;
  }
  return p;
}

/** What a part that passed leaves in test-output/part-<part>/done.json: the sections it went through, how long after each submission's answer the app asked for the card (#880), and how often the system gave up the app's window (#898). */
export interface Done {
  part: number;
  sections: string[];
  asked: { proof: string; image: boolean; ms: number }[];
  lostWindows: number;
}

/**
 * The app's own time, from the submission's answer to its last request for the card; what the server and the drawing take is in none of
 * it. What else the machine does can only add to it, so the shortest of the card proofs tells the app's: an app that waits longer each
 * time does in the shortest too. Of those that ask for the image: the others have `card-page` only, and would be the shortest of an app
 * that is late with the image. The first, where a wait of the first time only would be, has a limit of its own (tools/server.ts, FIRST_MS).
 */
const APP_MS = 500;

/** What is wrong with all the parts together, the flow complete when nothing is: every section once, each in its part, and the app's own time. */
export function wrongWithAll(done: readonly Done[], parts: readonly (readonly string[])[] = PARTS): string[] {
  const wrong: string[] = [];
  for (const [i, sections] of parts.entries()) {
    const of = done.filter((d) => d.part === i + 1);
    if (of.length !== 1) wrong.push(`part ${i + 1} left ${of.length} results, not one`);
    else if (JSON.stringify(of[0]!.sections) !== JSON.stringify(sections)) wrong.push(`part ${i + 1} went through ${of[0]!.sections.join(", ") || "nothing"}, not ${sections.join(", ")}`);
  }
  for (const d of done) if (!(d.part >= 1 && d.part <= parts.length)) wrong.push(`there is a result of a part ${d.part}, which is none`);
  const all = done.flatMap((d) => d.sections);
  for (const name of Object.keys(SECTIONS)) {
    const times = all.filter((s) => s === name).length;
    if (times !== 1) wrong.push(`${name} was gone through ${times} times, not once`);
  }
  // The parts' own island proofs are not the flow's: with them, the shortest would be of more card proofs than the flow has.
  const proofs: Proof[] = Object.values<Section>(SECTIONS).flatMap((s) => s.leaves ?? []);
  const asked = done.flatMap((d) => d.asked).filter((a) => a.proof !== OWN.name);
  const names = (of: string[]): string => [...of].sort().join(", ");
  const expected = proofs.filter((p) => p.asks !== undefined);
  if (names(asked.map((a) => a.proof)) !== names(expected.map((p) => p.name))) wrong.push(`the card proofs that ended with a card to show are ${names(asked.map((a) => a.proof)) || "none"}, not ${names(expected.map((p) => p.name))}`);
  const withImage = asked.filter((a) => a.image);
  const images = expected.filter((p) => p.asks === "page and image");
  if (names(withImage.map((a) => a.proof)) !== names(images.map((p) => p.name))) wrong.push(`the ones that asked for the card's image are ${names(withImage.map((a) => a.proof)) || "none"}, not ${names(images.map((p) => p.name))}`);
  if (!(Math.min(...withImage.map((a) => a.ms)) < APP_MS)) wrong.push(`你的島民證明: the app did not ask for the card and its image within ${APP_MS} ms of the submission's answer in any of them (${withImage.map((a) => `${a.proof} ${a.ms}`).join(", ")})`);
  return wrong;
}
