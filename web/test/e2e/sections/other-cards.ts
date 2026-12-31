// Other cards: one account declared by two cards; answers the page cannot read, or never got.

import { check, THREADS, THREADS_NAME, EXAMPLE, EXAMPLE_NAME } from "../tools/run.ts";
import { C, at, K, A } from "../tools/copy.ts";
import { CERT_POLICIES, subjectAltName, subjectDirectoryAttributes } from "../../fixtures/certs.ts";
import { makeCard, fresh } from "../tools/cards.ts";
import { component, PAGE } from "../tools/server.ts";
import { page, browser } from "../tools/browser.ts";
import { recordCount, cardStateCount, refused } from "../tools/counts.ts";
import { waitStep, buttons } from "../tools/screen.ts";
import { pinGone, readListShown } from "../tools/steps.ts";
import { typeRows, waitConfirm, waitDoneOrMessage } from "../tools/accounts.ts";
import { rewrite, intercept } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { tally, previewsInAll, checkDone, doneSeen } from "../tools/done.ts";
import { permitExpired } from "../tools/faces.ts";
import { toAccounts, finish } from "../tools/proof.ts";

// Other cards: the same account declared by two cards; answers the page cannot read, or never got.
// The second card's certificates hold an e-mail address (ADR-0011: one subjectAltName between the certificate policy
// and subjectDirectoryAttributes); every other card's hold none. Its proofs are verified and written like theirs.
const other = await makeCard({
  serial: "0990567890abcdef1234567890abcdef",
  holderExtensions: [CERT_POLICIES, subjectAltName("alice@example.com"), subjectDirectoryAttributes()],
});
await tryStep("one card declares @zoe (account_cards 1): no sentence about other cards", async () => {
  component.card = fresh.spec();
  const st = await toAccounts();
  check(st.state === "never", `a new card: ${st.state}`);
  await typeRows({ [THREADS]: "zoe" });
  await waitConfirm();
  const undo = await rewrite("*/api/v1/records", (body) => {
    body.kinds[0].kind = "refresh";
  });
  try {
    await finish({
      label: "@zoe, one card",
      button: C.confirm.button_declare,
      card: [[THREADS_NAME, at("zoe")]],
      record: [[THREADS_NAME, at("zoe"), [K.again]]],
      mismatch: [THREADS],
      had: false,
      faces: permitExpired,
    });
  } finally {
    await undo();
  }
});
await tryStep("a second card declares @zoe (account_cards 2): the sentence about other cards", async () => {
  component.card = other.spec();
  await page.goto(`${PAGE}#face=glass-day`);
  await toAccounts({ samePage: true });
  await typeRows({ [EXAMPLE]: "z-1", [THREADS]: "zoe" });
  await waitConfirm();
  await finish({
    label: "@zoe, a second card",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "z-1"],
      [THREADS_NAME, at("zoe")],
    ],
    record: [
      [EXAMPLE_NAME, "z-1", [K.first]],
      [THREADS_NAME, at("zoe"), [K.first]],
    ],
    otherCards: [at("zoe")],
    screenshots: "other-cards",
    linkedDesignerFace: "glass-day",
    chosenOnConfirm: "glass-day",
  });
});
await tryStep("the card refuses the PIN at the second signature: back to step 2 with the same sentences, nothing submitted", async () => {
  component.card = other.spec();
  const accounts = await toAccounts();
  if (accounts.state === "never") await typeRows({ [THREADS]: "alice" });
  else await page.clickButton(A.refresh);
  await waitConfirm();
  const records = await recordCount();
  // The card in the reader now takes another PIN (as a card changed between the two signatures): it refuses the one the page kept.
  component.card = { ...other.spec(), pin: "999999" };
  await page.clickButton(accounts.state === "never" ? C.confirm.button_declare : C.confirm.button_refresh);
  await waitStep("read", "the second signature, wrong PIN: back to step 2");
  const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the wrong PIN's message");
  check(m === [C.read.pin_incorrect, C.read.pin_tries_2, C.read.pin_check].join("\n"), `the second signature, wrong PIN: "${m}"`);
  check(await pinGone(), "the second signature, wrong PIN: the PIN is nowhere");
  check(!(await readListShown()) && (await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "the second signature, wrong PIN: step 2 as before the card is read");
  check((await recordCount()) === records, "the second signature, wrong PIN: no record was written");
  component.card = other.spec();
});
await tryStep("the answer's kinds the page cannot read: the sentence that says so", async () => {
  component.card = other.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const seen: any[] = [];
  const undo = await rewrite("*/api/v1/records", (b) => void (b.kinds = [{ platform: THREADS, kind: "renewal", username: "zoe", account_cards: 2 }]), seen);
  try {
    await finish({
      label: "kinds unreadable",
      button: C.confirm.button_refresh,
      card: [
        [EXAMPLE_NAME, "z-1"],
        [THREADS_NAME, at("zoe")],
      ],
      record: null,
      screenshots: "kinds-unreadable",
    });
  } finally {
    await undo();
  }
  check(seen.length === 1 && Array.isArray(seen[0].kinds), "the server's answer had kinds; the page got a kind it does not know");
});

await tryStep("a 201 whose body the page cannot read: a card proof done, not a failure", async () => {
  component.card = other.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const undo = await rewrite("*/api/v1/records", () => ({ unexpected: true }));
  try {
    await finish({
      label: "201 unreadable",
      button: C.confirm.button_refresh,
      card: [
        [EXAMPLE_NAME, "z-1"],
        [THREADS_NAME, at("zoe")],
      ],
      record: null,
      unnumbered: true,
      screenshots: "unreadable-201",
    });
  } finally {
    await undo();
  }
});

await tryStep("the answer to the submission lost, the record appended: 再試一次 gets challenge_used, the card's state shows the list (the real server)", async () => {
  component.card = fresh.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const before = await recordCount();
  tally.previewsAtSubmission = previewsInAll();
  const states = cardStateCount();
  // The first submission reaches the server; its answer is dropped on the way back.
  let dropped = false;
  const undo = await intercept(
    ["*/api/v1/records", "*/api/v1/card-state"],
    async (p) => {
      if (p.request.url.endsWith("/api/v1/card-state")) {
        try {
          check(await page.eval<boolean>(`(() => {
            const detail = document.querySelector('[data-list="progress"] [data-item="submit"] .task-detail');
            return !!detail && !detail.checkVisibility();
          })()`), "challenge_used hides the submission detail while the card state request is pending");
        } finally {
          await page.send("Fetch.continueRequest", { requestId: p.requestId });
        }
      } else if (!dropped) {
        dropped = true;
        await page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionReset" });
      } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
    },
    "Response",
  );
  try {
    await page.clickButton(C.confirm.button_refresh);
    const d1 = await waitDoneOrMessage();
    check(d1.item === "submit" && d1.message === C.stops.submit_failed, `the answer lost: "${d1.message}" under ${d1.item}`);
    check((await recordCount()) === before + 1, "the server appended the record all the same");
    await page.waitFor<boolean>(`!!document.querySelector('[data-progress-actions] button') || null`, "submission retry actions");
    await page.clickButton(C.progress.retry);
    const d = await waitDoneOrMessage();
    const challengeUsed = browser.responses.some((r) => r.url.endsWith("/api/v1/records") && r.status === 400) && refused("challenge_used");
    check(challengeUsed, "the resubmission was answered challenge_used");
    check(cardStateCount() === states + 1, "the card's state asked again");
    // What the server recorded on each platform is not known on this path: the sentence of an answer not read.
    checkDone({ label: "found in the card's state", card: [[THREADS_NAME, at("zoe")]], record: null, unnumbered: true }, d.done ? await doneSeen({ shots: "challenge-used" }) : null, d.message);
    check((await recordCount()) === before + 1, "one record, not two");
  } finally {
    await undo();
  }
});

// The card's state says the account is @zoe.tw (changed on its way): step 5 says @zoe.tw is withdrawn, the proof log
// records @zoe. With everything withdrawn there is no island proof to say it on: one screen does, then the card's page.
await tryStep("everything withdrawn, recorded otherwise than step 5 said: one screen says so, then the card's page", async () => {
  component.card = fresh.spec();
  const undo = await rewrite("*/api/v1/card-state", (b) => {
    b.platforms.threads.current = "zoe.tw";
    b.platforms.threads.last_declared = "zoe.tw";
  });
  try {
    await toAccounts();
  } finally {
    await undo();
  }
  await typeRows({ [THREADS]: "" });
  await waitConfirm();
  await finish({
    label: "withdrawn otherwise",
    button: C.confirm.button_withdraw_all,
    card: [],
    record: [[THREADS_NAME, at("zoe"), [K.withdraw]]],
    mismatch: [THREADS],
    screenshots: "withdraw-mismatch",
  });
});
