// The counts the app sent in this part of the card proof flow (../card-proof.ts, 9).
import assert from "node:assert/strict";
import { SECTIONS, type Section } from "../parts.ts";
import { PIN, backend } from "./backend.ts";
import { NAME, PLAN, SECTIONS_HERE, check } from "./run.ts";
import { countsSent, submittedDeviceIds } from "./server.ts";

/** The members a count of the app may have (spec/counts.md, "A count"). */
const APP_COUNT_MEMBERS = new Set(["client", "event", "step", "reason", "action", "tap", "took", "device_id", "attempt_id", "os_version", "app_version", "model"]);
/** The steps every card proof that is done reaches, each once (spec/counts.md, "Steps": the app's). */
const APP_STEPS = ["open", "read", "config", "pin", "challenge", "certificates", "certificate", "crl", "tree", "circuit", "engine", "checked", "scope_signed", "code_signed", "state", "chosen", "confirmed", "proved", "done"];
/** Of a first island proof: the card is read and checked before the PIN is typed (#1014). */
const CHECKS = ["certificates", "certificate", "crl", "tree", "circuit", "engine", "checked"];
const APP_STEPS_CARD_FIRST = ["open", "read", "config", ...CHECKS, ...APP_STEPS.slice(3).filter((s) => !CHECKS.includes(s))];

/** What the counts the app sent say (9.): what is in them, every step of each card proof of this part that was done, and what its sections say of it. */
export async function countsChecked(shortIds: string[]): Promise<void> {
  await check(countsSent.length > 0, `the app sent counts: ${countsSent.length}`);
  const text = (c: Record<string, unknown>): string => JSON.stringify(c);
  for (const c of countsSent) {
    const extra = Object.keys(c).filter((k) => !APP_COUNT_MEMBERS.has(k));
    if (!await check(c.client === "android" && extra.length === 0 && Object.values(c).every((v) => typeof v === "string"), `a count is the Android app's, with the members of the table only: ${text(c)}`)) return;
  }
  // Nothing of the card, the accounts, the scoped ID or the PIN.
  const all = JSON.stringify(countsSent);
  for (const never of ["alice", "bob", ...shortIds, PIN, NAME, ...backend.certificates.map((c) => c.slice(0, 16))]) await check(!all.includes(never), `no count holds "${never}"`);
  const shares = countsSent.filter((c) => c.action === "done_share_sheet");
  assert.deepEqual(shares, SECTIONS_HERE.includes("homeWithProof") ? [{ client: "android", event: "action", action: "done_share_sheet" }] : []);
  const cardProofCounts = countsSent.filter((c) => c.action !== "done_share_sheet");
  // The phone's system as it gives it: the emulator's Android 10; the fake build's version, `dev`, is no version and is left out.
  await check(cardProofCounts.every((c) => c.os_version === "10" && c.app_version === undefined && typeof c.model === "string" && /^[A-Za-z0-9 \-_.,()+]{1,32}$/.test(c.model)), `every count carries Android's version, 10, and the emulator's model, and no app version: ${text(countsSent[0]!)}`);
  // Each attempt's counts: one device ID for all of them.
  const attempts = new Map<string, Record<string, unknown>[]>();
  for (const c of cardProofCounts) attempts.set(c.attempt_id as string, [...(attempts.get(c.attempt_id as string) ?? []), c]);
  for (const [id, cs] of attempts) await check(new Set(cs.map((c) => c.device_id)).size === 1 && /^[0-9a-f]{32}$/.test(id), `an attempt's counts carry one device ID (${id})`);
  // Each card proof that was done: every step once, and the three timed steps.
  const done = [...attempts.values()].filter((cs) => cs.some((c) => c.event === "step" && c.step === "done"));
  await check(done.length === PLAN.proofs.length, `the card proofs that were done sent their step done: ${done.length}`);
  // The first one, the one on a phone that keeps none, and the new card's; and the part's own.
  const cardFirst = done.filter((cs) => cs.findIndex((c) => c.step === "certificates") < cs.findIndex((c) => c.step === "pin")).length;
  await check(cardFirst === PLAN.proofs.filter((p) => p.cardFirst).length, `the card was read before the PIN was typed in the card proofs of 取得, and in no other: ${cardFirst}`);
  for (const cs of done) {
    const steps = cs.filter((c) => c.event === "step").map((c) => c.step as string);
    // `open` is the home screen's: a card proof begun again while the home screen stayed (turned away at its start, 8.) has none of its own.
    const order = steps.indexOf("certificates") < steps.indexOf("pin") ? APP_STEPS_CARD_FIRST : APP_STEPS;
    const expected = steps[0] === "open" ? order : order.filter((s) => s !== "open");
    await check(JSON.stringify([...steps].sort()) === JSON.stringify([...expected].sort()) && steps.at(-1) === "done", `a card proof that was done sent each step once, from open or read to done: ${steps.join(",")}`);
    // The card signs both at its one tap (#1004): the challenge is in hand before it, the CRL is checked after it, and the card's state is asked last.
    await check(JSON.stringify(steps) === JSON.stringify(expected), `the steps came in the app's order: ${steps.join(",")}`);
    const timed = cs.filter((c) => c.event === "duration").map((c) => c.step as string).sort();
    await check(JSON.stringify(timed) === JSON.stringify(["crl", "proved", "tree"]), `and how long the CRL, the tree and the proof took: ${timed.join(",")}`);
    await check(!cs.some((c) => c.event === "stop"), "and no stop");
  }
  // After the first card proof was done: 複製連結 on step 6, once, under its attempt ID, after its step done. 分享到 Threads on the home screen is not counted.
  const after = cardProofCounts.filter((c) => c.event === "action" && typeof c.action === "string" && c.action.startsWith("done_"));
  if (SECTIONS_HERE.includes("firstProof")) {
    const first = done.find((cs) => cs.includes(after[0]!));
    await check(
      JSON.stringify(after.map((c) => c.action)) === JSON.stringify(["done_copy_link"]) &&
        first !== undefined &&
        after.every((c) => first.indexOf(c) > first.findIndex((d) => d.event === "step" && d.step === "done")),
      `after the first card proof was done, 複製連結 sent one count, under its attempt ID, and 分享到 Threads none: ${after.map(text).join(" ")}`,
    );
  } else await check(after.length === 0, `nothing was copied after a card proof of this part, and no count says so: ${after.map(text).join(" ")}`);
  // The interruptions of 6. and the stops of 7., by their codes; a card that left as an action, with its tap.
  const said = new Set(countsSent.map((c) => (c.event === "action" ? `action:${c.action}:${c.tap}` : c.event === "stop" || c.event === "retry" ? `${c.event}:${c.reason}` : "")));
  // A PIN the card refused ends the card proof (#949): a stop, as a card that was locked before is.
  for (const expected of new Set(SECTIONS_HERE.flatMap((name) => (SECTIONS[name] as Section).counts ?? []))) {
    await check(said.has(expected), `the counts say ${expected}`);
  }
  // Every submission carried the card proof device ID of the counts.
  const ids = new Set(cardProofCounts.map((c) => c.device_id));
  await check(submittedDeviceIds.length >= PLAN.proofs.length && submittedDeviceIds.every((id) => id !== null && ids.has(id)), `every submission carried the card proof device ID the counts carry: ${JSON.stringify(submittedDeviceIds)}`);
}
