// The studio's configuration and its deploy build (issue #767; #764, "兩邊的
// 設定有檢查"): the studio has no binding to anything of the back end, the
// back end has none to anything of the studio, and the binding that can
// mail any address is the studio's only.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { experimental_readRawConfig } from "wrangler";
import { bindingsIn, readBuild } from "../../worker/scripts/deploy-build-checks.ts";
import { BINDINGS, ENTRYPOINT, MAIL_FROM, NOT_DEPLOYED, RETRY_AFTER_SECONDS, backEndAdmins, checkBindings, checkDeployBuild, configurationProblems, configuredStudio } from "../scripts/deploy-build-checks.ts";
import { buildDeploy } from "../scripts/deploy.ts";
import { STUDIO_DIR, buildStudio } from "./build.ts";

const BACK_END_CONFIG = join(STUDIO_DIR, "..", "worker", "wrangler.jsonc");

/** A copy of the configuration with one thing changed. */
function changed(change: (test: Record<string, any>, top: Record<string, any>) => void): Record<string, unknown> {
  const config = structuredClone(configuredStudio()) as Record<string, any>;
  change(config.env.test, config);
  return config;
}

describe("the studio's configuration", () => {
  test("has no problem", () => {
    assert.deepEqual(configurationProblems(configuredStudio()), []);
  });

  test("production uses its own accounts, limits, domains and only iamreal#ForStudio", () => {
    const { production, test } = (configuredStudio() as Record<string, any>).env;
    assert.equal(production?.name, "iamreal-studio");
    assert.deepEqual(production.services, [{ binding: "BACK_END", service: "iamreal", entrypoint: "ForStudio" }]);
    assert.deepEqual(production.vars.STUDIO, { host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", mail_from: MAIL_FROM });
    for (const field of ["name", "services", "ratelimits"]) {
      assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production[field] = test[field])), [], field);
    }
    for (const field of ["host", "site", "data"]) {
      assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production.vars.STUDIO[field] = test.vars.STUDIO[field])), [], field);
    }
    assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production.durable_objects.bindings[0].script_name = test.name)), []);
  });

  test("a binding to the proof log, to a bucket or to anything else is a problem", () => {
    const more: Record<string, unknown> = {
      r2_buckets: [{ binding: "DATA", bucket_name: "iamreal-test-data" }],
      kv_namespaces: [{ binding: "KV", id: "0" }],
      d1_databases: [{ binding: "DB", database_id: "0" }],
      secrets_store_secrets: [{ binding: "SECRET", store_id: "0", secret_name: "x" }],
      routes: [{ pattern: "iamreal.tw/studio/*", zone_name: "iamreal.tw" }],
      triggers: { crons: ["0 * * * *", "*/5 * * * *"] },
      queues: { producers: [{ binding: "QUEUE", queue: "q" }] },
    };
    for (const [key, value] of Object.entries(more)) assert.notDeepEqual(configurationProblems(changed((t) => (t[key] = value))), [], key);
    assert.notDeepEqual(configurationProblems(changed((t) => t.durable_objects.bindings.push({ name: "PROOF_LOG", class_name: "ProofLog", script_name: "iamreal-test" }))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.durable_objects.bindings[0].script_name = "iamreal-test"))), []);
  });

  test("the one thing of the back end that is bound is the entrypoint that lists a face, of the same environment's back end: the back end itself, another entrypoint, another Worker, a second binding or none is a problem", () => {
    const one = { binding: "BACK_END", service: "iamreal-test", entrypoint: "ForStudio" };
    assert.deepEqual((configuredStudio().env as any).test.services, [one]);
    const services = (value: unknown): string[] => configurationProblems(changed((t) => (t.services = value)));
    assert.deepEqual(services([one]), []);
    assert.notDeepEqual(services([{ binding: "BACK_END", service: "iamreal-test" }]), [], "the whole back end");
    for (const other of [{ entrypoint: "Faces" }, { entrypoint: "default" }, { service: "iamreal" }, { service: "iamreal-studio-test" }, { binding: "OTHER" }, { environment: "production" }, { remote: true }, { props: {} }]) assert.notDeepEqual(services([{ ...one, ...other }]), [], JSON.stringify(other));
    assert.notDeepEqual(services([one, { ...one, binding: "OTHER" }]), []);
    assert.notDeepEqual(services([]), []);
    assert.notDeepEqual(configurationProblems(changed((t) => delete t.services)), []);
    // That entrypoint is one the back end's Worker has, and the name of that Worker is the back end's of this environment.
    assert.ok(readFileSync(join(STUDIO_DIR, "..", "worker", "src", "index.ts"), "utf8").includes(`\nexport { ${ENTRYPOINT} } from "./for-studio.ts";\n`));
    assert.equal((experimental_readRawConfig({ config: BACK_END_CONFIG }).rawConfig.env as any).test.name, one.service);
  });

  test("the one schedule is the hourly one: none, or another, is a problem", () => {
    assert.notDeepEqual(configurationProblems(changed((t) => delete t.triggers)), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.triggers = { crons: ["* * * * *"] }))), []);
  });

  test("the review pages' Access application, once it is set, is one of their own: of the admin's team, never of the admin's AUD", () => {
    const admins = { ...backEndAdmins(), test: { team_domain: "https://example-team.cloudflareaccess.com", aud: "cd".repeat(32) } };
    const review = { team_domain: admins.test.team_domain, aud: "ab".repeat(32), notify_to: (configuredStudio().env as any).test.vars.REVIEW.notify_to };
    const withReview = (r: Record<string, unknown>): string[] => configurationProblems(changed((t) => (t.vars.REVIEW = r)), admins);
    assert.deepEqual(withReview(review), []);
    assert.notDeepEqual(withReview({ ...review, aud: admins.test.aud }), [], "the admin's own AUD: a JWT sent to the admin would be taken by the review pages");
    assert.notDeepEqual(withReview({ ...review, team_domain: "https://another-team.cloudflareaccess.com" }), []);
    assert.notDeepEqual(withReview({ ...review, team_domain: "https://example.com" }), [], "keys of a host that is not Cloudflare Access's");
    assert.notDeepEqual(withReview({ ...review, aud: "short" }), []);
    assert.notDeepEqual(withReview({ ...review, notify_to: "not an address" }), []);
    assert.notDeepEqual(withReview({ team_domain: review.team_domain, aud: review.aud }), []);
    assert.notDeepEqual(withReview({ ...review, host: "test-admin.iamreal.tw" }), []);
    // The back end's own configuration: an AUD of any of its environments is refused.
    const backEnd = backEndAdmins();
    assert.match(String(backEnd.test?.aud), /^[0-9a-f]{64}$/);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.REVIEW = { ...review, team_domain: backEnd.test!.team_domain, aud: backEnd.test!.aud }))), []);
    assert.deepEqual(configurationProblems(changed((t) => (t.vars.REVIEW = { ...review, team_domain: backEnd.test!.team_domain }))), []);
  });

  test("a production upload needs its own review application and the maintainer's address", () => {
    const config = changed((t, top) => top.env.production.vars.REVIEW = { ...t.vars.REVIEW, aud: "ab".repeat(32) }) as Record<string, any>;
    const review = config.env.production.vars.REVIEW;
    assert.deepEqual(configurationProblems(config), []);
    for (const aud of [config.env.test.vars.REVIEW.aud, ...Object.values(backEndAdmins()).map(a => a.aud)]) {
      assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production.vars.REVIEW = { ...review, aud })), []);
    }
    assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production.vars.REVIEW = { ...review, notify_to: "other@example.com" })), []);
    const dir = mkdtempSync(join(tmpdir(), "studio-production-"));
    try {
      config.main = join(STUDIO_DIR, "src/index.ts");
      const path = join(dir, "wrangler.jsonc");
      writeFileSync(path, JSON.stringify(config));
      const output = buildDeploy(join(dir, "build"), "production", path);
      assert.match(output, /env\.BACK_END \(iamreal#ForStudio\)/);
      assert.deepEqual(bindingsIn(output), BINDINGS);
      delete config.env.production.vars.REVIEW;
      writeFileSync(path, JSON.stringify(config));
      assert.throws(() => buildDeploy(join(dir, "closed"), "production", path), /REVIEW/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("both studios fit two Taiwan days in the account quota, with four hourly notices to a verified address", () => {
    const { production, test } = (configuredStudio() as Record<string, any>).env;
    const backEnds = experimental_readRawConfig({ config: BACK_END_CONFIG }).rawConfig.env!;
    for (const backEnd of [backEnds.test!, backEnds.production!]) {
      assert.equal(backEnd.send_email![0]!.destination_address, test.vars.REVIEW.notify_to);
      assert.deepEqual((backEnd.vars!.FEEDBACK_NOTICE as { to: string }).to, test.vars.REVIEW.notify_to);
    }
    const bothDays = (key: string) => 2 * (Number(production.vars[key]) + Number(test.vars[key]));
    assert.equal(bothDays("CODES_PER_DAY"), 120);
    assert.equal(bothDays("NOTICES_PER_DAY"), 70);
    for (const key of ["CODES_PER_DAY", "NOTICES_PER_DAY"]) {
      assert.notDeepEqual(configurationProblems(changed((_, top) => top.env.production.vars[key] = "99")), []);
      assert.notDeepEqual(configurationProblems(changed(t => delete t.vars[key])), []);
    }
  });

  test("a build command, or any other key at the top, is a problem", () => {
    assert.notDeepEqual(configurationProblems(changed((_, top) => (top.build = { command: "sh x.sh" }))), []);
    assert.notDeepEqual(configurationProblems(changed((_, top) => (top.r2_buckets = []))), []);
  });

  test("a second mail binding, one that names an address to send to, or another sender is a problem", () => {
    assert.notDeepEqual(configurationProblems(changed((t) => t.send_email.push({ name: "OTHER" }))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.send_email[0].destination_address = "alice@example.com"))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.send_email[0].allowed_sender_addresses = ["no-reply@iamreal.tw"]))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => delete t.send_email[0].allowed_sender_addresses)), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.STUDIO.mail_from = "feedback@notify.iamreal.tw"))), []);
  });

  test("another domain, a workers.dev address, another Worker's name or a setting more is a problem", () => {
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.STUDIO.host = "studio.iamreal.tw"))), [], "the test environment on the production studio's domain");
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.STUDIO.host = "test.iamreal.tw"))), [], "on the site's domain");
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.STUDIO.site = "iamreal.tw"))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.STUDIO.data = "data.iamreal.tw"))), [], "the production site's public data");
    assert.notDeepEqual(configurationProblems(changed((t) => delete t.vars.STUDIO.data)), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.workers_dev = true))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.preview_urls = true))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.name = "iamreal-test"))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.PROOF_LOG_KIND = "test"))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.vars.CODES_PER_DAY = "many"))), []);
    assert.notDeepEqual(configurationProblems(changed((_, top) => (top.env.other = structuredClone(top.env.test)))), [], "an environment this file does not know");
  });

  test("a per-IP limit of another period than the page says, or of none, is a problem", () => {
    assert.notDeepEqual(configurationProblems(changed((t) => (t.ratelimits[0].simple.period = 10))), []);
    assert.notDeepEqual(configurationProblems(changed((t) => (t.ratelimits[1].simple.limit = 0))), []);
    assert.match(readFileSync(join(STUDIO_DIR, "src", "limits.ts"), "utf8"), new RegExp(`export const RETRY_AFTER_SECONDS = ${RETRY_AFTER_SECONDS};`));
  });

  test("its counters of the per-IP limits are none of the back end's", () => {
    const ids = (config: string): string[] => [...readFileSync(config, "utf8").matchAll(/"namespace_id": "([0-9]+)"/g)].map((m) => m[1]!);
    const own = ids(join(STUDIO_DIR, "wrangler.jsonc"));
    const backEnd = ids(BACK_END_CONFIG);
    assert.equal(own.length, 4);
    assert.ok(backEnd.length >= 7);
    assert.equal(new Set([...own, ...backEnd]).size, own.length + backEnd.length);
  });
});

describe("the back end's configuration", () => {
  const backEnd = experimental_readRawConfig({ config: BACK_END_CONFIG }).rawConfig as { env: Record<string, Record<string, any>> };

  test("every mail binding of it sends to one address, written in the binding: only the studio's can mail any address", () => {
    for (const [name, env] of Object.entries(backEnd.env)) {
      const mail = env.send_email as { name: string; destination_address?: string; allowed_destination_addresses?: unknown }[];
      assert.deepEqual(mail.map((m) => m.name), ["FEEDBACK_MAIL"], name);
      for (const m of mail) {
        assert.equal(typeof m.destination_address, "string", `${name}: ${m.name} names the one address it sends to`);
        assert.equal(m.allowed_destination_addresses, undefined);
      }
    }
  });

  test("has nothing of the studio: no binding to its object or its mail, and no setting of it", () => {
    const text = readFileSync(BACK_END_CONFIG, "utf8");
    for (const s of ["ACCOUNTS", "Accounts", "iamreal-studio", "studio.iamreal.tw", MAIL_FROM, "RATE_STUDIO", "STUDIO"]) assert.ok(!text.includes(s), s);
    for (const [name, env] of Object.entries(backEnd.env)) assert.equal(env.services, undefined, `${name} binds no other Worker`);
  });
});

describe("the deploy build", () => {
  let dir: string;
  let output: string;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "iamreal-studio-build-"));
    output = buildStudio("deploy", dir);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("passes every check of a deploy", () => {
    checkDeployBuild(dir, output, "test");
  });

  test("its bindings are the studio's own: none to the proof log, the public data or the connection log, and of the back end the one entrypoint that confirms an account, lists a face and reports review counts", () => {
    assert.match(readBuild(dir).code, /\.BACK_END\.hasValidThreadsProof\(/);
    const bindings = bindingsIn(output);
    assert.deepEqual(bindings, BINDINGS);
    for (const backEnds of ["PROOF_LOG", "DATA", "CONNECTION_LOG", "COUNTS", "STARTS", "CARD_PROOFS_SWITCH", "FEEDBACK_MAIL"]) assert.equal(bindings[backEnds], undefined, backEnds);
    assert.deepEqual(Object.entries(bindings).filter(([, kind]) => /R2|Service|Worker|KV|D1|Queue/.test(kind)), [["BACK_END", "Worker"]]);
    assert.match(output, new RegExp(`env\\.BACK_END \\(iamreal-test#${ENTRYPOINT}\\)`), "what wrangler bound it to");
  });

  test("an upload without the review binding or with a different back end is rejected", () => {
    assert.throws(() => checkBindings(output.replace(/^env\.REVIEW .*$/m, "")));
    assert.throws(() => checkDeployBuild(dir, output.replace("iamreal-test#ForStudio", "iamreal#ForStudio"), "test"), /wrong back end/);
  });

  test("asks one host for anything: the Access team domain, for its keys", () => {
    const { code } = readBuild(dir);
    assert.equal((code.match(/(?<!async )\bfetch\(/g) ?? []).length, 1);
    assert.ok(code.includes("/cdn-cgi/access/certs"));
  });

  test("holds nothing of the test build, and nothing of the back end's code", () => {
    const { code } = readBuild(dir);
    for (const s of NOT_DEPLOYED) assert.ok(!code.includes(s), s);
    for (const s of ["PROOF_LOG", "CONNECTION_LOG", "proofLogOf", "/api/v1/", "FEEDBACK_MAIL", "connection/"]) assert.ok(!code.includes(s), s);
  });

  test("the test build is told apart by the same list", () => {
    const testDir = mkdtempSync(join(tmpdir(), "iamreal-studio-test-build-"));
    try {
      buildStudio("test", testDir);
      const { code } = readBuild(testDir);
      for (const s of ["/__test/", "setTestClock", "mailsTaken"]) assert.ok(code.includes(s), s);
    } finally {
      rmSync(testDir, { recursive: true, force: true });
    }
  });
});
