// The mail that tells the maintainers there is new feedback (worker/docs/feedback.md, "通知信";
// issue #616), against the whole Worker in the local workerd
// (test/harness.ts). Feedback goes in over HTTP, the hourly schedule runs,
// and what the `send_email` binding was given is read from the test build's
// stand-in for it (test-build/index.ts, `PUT /__test/feedback-mail`): one
// mail at most in an hour, to the address of the setting, saying which site
// has how many new feedback and where its admin is, and nothing that was
// written in a feedback.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { unstable_readConfig } from "wrangler";
import { type ConfiguredFeedbackNotice, checkFeedbackNotices, configuredFeedbackNotices } from "../scripts/deploy-build-checks.ts";
import { WORKER_DIR } from "./build.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { FEEDBACK_FILE } from "./outside-check.ts";
import { START, freshProofLog } from "./records.ts";

const { vars } = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env: "test" }, { hideWarnings: true });
/** Where the test environment sends the mail from and to, and its admin's domain (wrangler.jsonc). */
const NOTICE = vars.FEEDBACK_NOTICE as { from: string; to: string };
const ADMIN_HOST = (vars.ADMIN as { host: string }).host;

let worker: TestWorker;
let tests = 0;
let IP = "198.51.100.0";
/** The clock of this test: a day of its own for each test, 03:04:05.678 UTC. */
let time = START;

before(async () => {
  worker = await startWorker();
});
after(() => worker.close());

beforeEach(async () => {
  tests++;
  IP = `198.51.100.${tests}`;
  await worker.failFeedbackMail(false);
  await freshProofLog(worker);
  await worker.emptyConnectionLog();
  await worker.feedbackMails();
  time = new Date(START.getTime() + tests * 24 * 3_600_000 + 3 * 3_600_000 + 4 * 60_000 + 5_678);
  await worker.setClock(time);
});

const MESSAGE = "設定頁的字太小 <b>@alice</b>";
const EMAIL = "alice@example.com";

async function sendFeedback(): Promise<void> {
  const res = await worker.fetch("/api/v1/feedback", { method: "POST", body: JSON.stringify({ message: MESSAGE, email: EMAIL, client: "web" }), headers: { "CF-Connecting-IP": IP } });
  assert.equal(res.status, 204, await res.text());
}

/** Moves the test's clock on by `minutes`. */
async function later(minutes: number): Promise<void> {
  time = new Date(time.getTime() + minutes * 60_000);
  await worker.setClock(time);
}

describe("the mail of new feedback", () => {
  test("new feedback, then the schedule: one mail to the address of the setting, with how many and the admin's address, and nothing a feedback holds", async () => {
    await sendFeedback();
    await later(1);
    await sendFeedback();
    await worker.runSchedule();
    const mails = await worker.feedbackMails();
    assert.equal(mails.length, 1);
    const [mail] = mails;
    assert.equal(mail!.to, NOTICE.to);
    assert.equal(mail!.from, NOTICE.from);
    assert.equal(mail!.subject, "測試網站有 2 份新的回饋");
    assert.equal(mail!.text, `測試網站有 2 份還沒通知過的回饋。\n\n管理後台：https://${ADMIN_HOST}/admin/\n`);
    assert.deepEqual(Object.keys(mail!).sort(), ["from", "subject", "text", "to"], "no HTML, no attachment, no header of its own");
  });

  test("no new feedback: no mail", async () => {
    await worker.runSchedule();
    assert.deepEqual(await worker.feedbackMails(), []);
    await sendFeedback();
    await later(60);
    await worker.runSchedule();
    assert.equal((await worker.feedbackMails()).length, 1);
    await later(60);
    await worker.runSchedule();
    assert.deepEqual(await worker.feedbackMails(), [], "what the last mail told of is not new");
  });

  test("a second schedule in the same hour (UTC) sends none; the next hour's tells of what came since the last mail", async () => {
    await sendFeedback();
    await worker.runSchedule();
    assert.equal((await worker.feedbackMails()).length, 1);
    await later(30);
    await sendFeedback();
    await later(25);
    await sendFeedback();
    await worker.runSchedule();
    assert.deepEqual(await worker.feedbackMails(), [], "03:59 is the hour of the last mail");
    await later(2);
    await worker.runSchedule();
    const mails = await worker.feedbackMails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.subject, "測試網站有 2 份新的回饋");
  });

  test("a binding that throws: one line in the live log, the schedule's other work done, no second try in that hour, and the next hour's mail tells of it", async () => {
    await sendFeedback();
    await worker.failFeedbackMail(true);
    const logged = worker.logLines().length;
    await worker.runSchedule();
    const lines = worker.logLines().slice(logged).filter((l) => l.includes("feedback_notice"));
    assert.equal(lines.length, 1, lines.join("\n"));
    assert.ok(lines[0]!.includes('"event":"feedback_notice_not_sent"'), lines[0]);
    assert.ok(!lines[0]!.includes(EMAIL) && !lines[0]!.includes(NOTICE.to), "the line holds no address");
    const oldest = JSON.parse(new TextDecoder().decode((await worker.files(FEEDBACK_FILE))[0]!.bytes)) as { checked: string; oldest: string | null };
    assert.equal(oldest.checked, time.toISOString(), "the date of the oldest feedback is published all the same");
    assert.deepEqual(await worker.feedbackMails(), [], "no second try");
    await worker.failFeedbackMail(false);
    await later(30);
    await worker.runSchedule();
    assert.deepEqual(await worker.feedbackMails(), [], "nor in a second schedule of the same hour");
    await later(30);
    await worker.runSchedule();
    const mails = await worker.feedbackMails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.subject, "測試網站有 1 份新的回饋");
  });
});

describe("the setting of a deploy", () => {
  test("wrangler.jsonc's test environment sends the mail through a binding that holds the setting's two addresses alone, from a subdomain", () => {
    checkFeedbackNotices(configuredFeedbackNotices());
  });
  test("a binding that sends elsewhere or from elsewhere, a sender on iamreal.tw itself, or a test log's environment without the mail, does not pass", () => {
    const admin = vars.ADMIN;
    const binding = { name: "FEEDBACK_MAIL", destination_address: NOTICE.to, allowed_sender_addresses: [NOTICE.from] };
    const good: ConfiguredFeedbackNotice = { kind: "test", admin, notice: NOTICE, sendEmail: [binding] };
    checkFeedbackNotices({ test: good, production: { kind: "production", admin: undefined, notice: undefined, sendEmail: undefined } });
    const bads: Record<string, ConfiguredFeedbackNotice>[] = [
      { test: { ...good, notice: undefined, sendEmail: undefined } },
      { test: { ...good, sendEmail: [] } },
      { test: { ...good, notice: undefined } },
      { test: { ...good, admin: undefined } },
      { test: { ...good, sendEmail: [{ name: "FEEDBACK_MAIL", allowed_sender_addresses: [NOTICE.from] }] } },
      { test: { ...good, sendEmail: [{ ...binding, destination_address: "bob@example.com" }] } },
      { test: { ...good, sendEmail: [{ ...binding, allowed_sender_addresses: [NOTICE.from, "other@notify.iamreal.tw"] }] } },
      { test: { ...good, sendEmail: [{ ...binding, remote: true }] } },
      { test: { ...good, sendEmail: [binding, { name: "EMAIL" }] } },
      { test: { ...good, notice: { ...NOTICE, from: "feedback@iamreal.tw" }, sendEmail: [{ ...binding, allowed_sender_addresses: ["feedback@iamreal.tw"] }] } },
      { test: { ...good, notice: { ...NOTICE, from: "feedback@notify.example.com" }, sendEmail: [{ ...binding, allowed_sender_addresses: ["feedback@notify.example.com"] }] } },
      { test: { ...good, notice: { ...NOTICE, bcc: "bob@example.com" } } },
      { production: { ...good, kind: "production", sendEmail: [] } },
    ];
    for (const bad of bads) assert.throws(() => checkFeedbackNotices(bad), JSON.stringify(bad));
  });

  test("production can prepare the one restricted binding before enabling feedback notices and the admin", () => {
    const binding = { name: "FEEDBACK_MAIL", destination_address: NOTICE.to, allowed_sender_addresses: [NOTICE.from] };
    const testConfig = { kind: "test", admin: vars.ADMIN, notice: NOTICE, sendEmail: [binding] };
    const production = { kind: "production", admin: undefined, notice: undefined, sendEmail: [binding] };
    checkFeedbackNotices({ test: testConfig, production });
    for (const sendEmail of [
      [{ name: "FEEDBACK_MAIL", allowed_sender_addresses: [NOTICE.from] }],
      [{ ...binding, destination_address: "alice@example.com" }],
      [{ ...binding, allowed_sender_addresses: [NOTICE.from, "other@notify.iamreal.tw"] }],
      [binding, { name: "EMAIL" }],
    ]) {
      assert.throws(() => checkFeedbackNotices({ test: testConfig, production: { ...production, sendEmail } }), /one send_email binding/);
    }
    assert.throws(() => checkFeedbackNotices({ test: testConfig, production: { ...production, admin: vars.ADMIN } }), /FEEDBACK_NOTICE/);
    assert.throws(() => checkFeedbackNotices({ test: testConfig, production: { ...production, notice: NOTICE } }), /has the admin it links to/);
  });
});
