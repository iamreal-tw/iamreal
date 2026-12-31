// The back end and the card the apps' card proof tests run against
// (android/, ios/): the Worker (worker/) in the local workerd, a fake MOICA,
// a card made of test keys. It runs the command it is given, a platform's
// tests in a simulator, then exports the proof log for independent verification.
// Nothing real: throwaway issuer keys, a throwaway card.
//
//   node --experimental-strip-types test/app-backend.ts <kinds> -- <command> [arguments]
//
// <kinds> is what the command's card proofs are to leave in the proof log, one
// record after the other, each the kind on Threads: for example
// `first,refresh,switch,withdraw`; `none` when they are to leave no record.
// For iOS, `first` selects the first-record case in the Worker fixture.
//
// 1. Makes throwaway issuer keys (G2, G3), a card with a signing and an
//    encryption certificate, and a CRL of each issuer (test/fixtures/).
// 2. Starts the Worker's test build (worker/test/harness.ts) with those
//    keys, and has its schedule mirror the two CRLs. Lists two faces of
//    cards (worker/test/face-pictures.ts, drawn by the tests): `test-dark`
//    (測試卡面甲) in the category `first` (第一類) and `test-light`
//    (測試卡面乙) in `second` (第二類), both in the row under 你的島民證明,
//    for the tests of choosing a face (#727 to #729). The Worker has a
//    made-up key to sign its permits to choose a face with (`FACE_PERMIT_KEY`,
//    worker/README.md): the permits last three months, and the apps keep
//    them (#900, #902).
// 3. Puts a small server in front of it (e2e/worker-site.ts, the one the
//    browser tests use), in the place of both hosts an app talks to: the
//    site and the data domain. It also
//    takes `PUT /__app-test/clock` (an ISO time): from then on the Worker's
//    clock shows that time. The tests move it to the next day between card
//    proofs, as the back end writes at most 3 records of a card a day. And `PUT /__app-test/paused` controls
//    `CARD_PROOFS_PAUSED` with `true`, `proof_untrusted` or `false`
//    (worker/docs/pause-and-resume.md), for the tests of the pause screens. And `PUT /__app-test/crl`
//    (`G2` or `G3`): the fake MOICA publishes that issuer's next CRL (the
//    next CRL number, dated the latest time the Worker's clock was set to,
//    the same cards), and the schedule mirrors it before the answer, for the
//    tests of a CRL that changes during a card proof (#553). And
//    `PUT /__app-test/face` (`{code, do, categories?}`): `do` is `stop` or
//    `resume` of its offering, `ban`, `unban` (back into `categories`) or
//    `default` (the site's default face; `code` null for none), as a
//    maintainer does, for the tests of a face no longer offered or banned
//    (#1693): 204 when done, 409 when the Worker said otherwise, 400 for
//    another `do` or a null `code` but for `default`. And
//    `GET /__app-test/feedback`: every feedback the Worker kept (#618,
//    #619), in the order received, as JSON `[{key, feedback, screenshots}]`:
//    the object kept (docs/api/feedback.md, "What the server keeps") and its
//    screenshots, each `{type, base64}`, in their order; for the tests to
//    see what was kept of what an app sent.
// 4. Writes test-output/app/backend.json, which the tests read from the
//    disk (a simulator sees the files of the machine it runs on), and
//    prints `listening on <origin>`. The file is removed when the command
//    ends:
//      origin        where the front server listens
//      now           the time the Worker's clock starts at (ISO)
//      issuers       the two issuer keys: issuer (G2, G3), modulus (hex)
//      certificates  what the card returns (DER, base64), in its order
//      signing       which of them signs
//      private_key   the card's key (PKCS #1 RSAPrivateKey, DER, base64)
//      pin           the card's PIN
//      second        another card, of the same PIN: its certificates and private_key, and the certificates it had before, expired;
//                    all of them hold an e-mail address (subjectAltName)
//      first_record_only  whether the iOS fixture selects the first-record test
// 5. Runs the command. It must exit 0. The full iOS run must also leave one
//    feedback entry with a screenshot. The iOS first-record case leaves none.
// 6. In Android's no-records mode, checks the proof log stayed empty. Otherwise,
//    moves the Worker's clock to the midnight after the latest time it was
//    set to, has it publish the proof log, copies the bucket and runs
//    cmd/iamreal-verify on it (built with the iamrealtest tag, for the
//    throwaway issuer keys; the local Spartan2 verifier verifies
//    every proof): the proof log is valid, every record is, and the kinds are
//    <kinds>. With IAMREAL_IOS_PROOF_ARTIFACT and xcodebuild
//    test-without-building, the iOS harness exports the frames and published
//    log for a separate Linux job.
//
// The apps do not import worker/ (CLAUDE.md); what they share with this
// file is backend.json and HTTP. The tests of older commits read them too:
// .github/workflows/checks-old-apps.yml runs the apps in the stores, with
// their own tests, against this file (.github/old-apps/README.md, #1771). So
// a field of backend.json or a path of /__app-test/ is only ever added, not
// renamed or taken away, nor its meaning changed.
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, createPrivateKey } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { IncomingMessage } from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { CIRCUITS, currentCircuit } from "iamreal-protocol/circuits.ts";
import { AUTHORITY_KEY_ID, CERT_POLICIES, KEY_USAGE_ENCRYPTION, SUBJECT_KEY_ID, buildTbs, certificate, name, subjectAltName, subjectDirectoryAttributes } from "./fixtures/certs.ts";
import { makeCrl } from "./fixtures/crls.ts";
import { hex, makeKey } from "./fixtures/der-build.ts";
import { randomSerials, testIssuerKeys } from "./fixtures/world.ts";
import { startNativeVerifier } from "../../worker/test/native-verifier.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { startIosProofRecording } from "../../worker/test/ios-proof-recording.ts";
import { redactThreads, threadsState } from "./e2e/redacted-slot.ts";
import { startWorkerSite } from "./e2e/worker-site.ts";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const repo = join(web, "..");
const out = join(web, "test-output", "app");
const warning = join(out, "warning.txt");
const PIN = "834271";
const DAY_MS = 24 * 3600_000;
const TAIWAN_MS = 8 * 3600_000;

const split = process.argv.indexOf("--");
const given = split === 3 ? process.argv[2]! : "";
const kinds = given === "none" ? [] : given.split(",");
const command = split === 3 ? process.argv.slice(split + 1) : [];
const onIosSimulator = basename(command[0] ?? "") === "xcodebuild";
const firstRecordOnly = onIosSimulator && given === "first";
const artifact = process.env.IAMREAL_IOS_PROOF_ARTIFACT;
const iosProofArtifact = onIosSimulator && command[1] === "test-without-building" && artifact ? resolve(artifact) : undefined;
const noRecords = !onIosSimulator && process.env.IAMREAL_ANDROID_NO_RECORDS === "1";
if (given === "" || command.length === 0 || (noRecords && kinds.length !== 0)) {
  console.error("usage: app-backend.ts <kinds, or none> -- <command> [arguments]");
  process.exit(2);
}
let failures = 0;
const check = (ok: boolean, what: string): boolean => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok) failures++;
  return ok;
};
const b64 = (b: Uint8Array): string => Buffer.from(b).toString("base64");

/** Sample at a lower rate than the requests. `ps` runs outside Node and reports no arguments. */
function sampleRunnerTiming(): () => void {
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  const processNames = new Set([
    "workerd", "Python", "python3", "spartan-verify", "iamreal-crl-root", "xcodebuild", "Simulator", "IamrealApp",
    "cargo", "rustc", "swift-frontend",
  ]);
  const hostCpu = () => {
    const times = cpus().map(cpu => cpu.times);
    return {
      total: times.reduce((sum, time) => sum + time.user + time.nice + time.sys + time.irq + time.idle, 0),
      idle: times.reduce((sum, time) => sum + time.idle, 0),
    };
  };
  let previous = hostCpu();
  let previousSample = performance.now();
  let stopped = false;
  const timer = setInterval(() => {
    const atMs = Date.now();
    const sampled = performance.now();
    const host = hostCpu();
    const totalTicks = host.total - previous.total;
    const busy = totalTicks > 0 ? Math.round(100 * (1 - (host.idle - previous.idle) / totalTicks)) : null;
    console.log(`app-backend timing ${JSON.stringify({ phase: "runner_sample", atMs, nodePid: process.pid,
      intervalMs: Math.round(sampled - previousSample), eventLoopMaxMs: +(loop.max / 1e6).toFixed(2),
      eventLoopP99Ms: +(loop.percentile(99) / 1e6).toFixed(2), cpuBusyPercent: busy, loadAverage: loadavg() })}`);
    previous = host;
    previousSample = sampled;
    loop.reset();
    execFile("ps", ["-axo", "pid=,ppid=,pcpu=,comm="], { timeout: 2_000 }, (error, stdout) => {
      if (stopped) return;
      const processes = stdout.split("\n").flatMap(line => {
        const columns = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.+?)\s*$/.exec(line);
        if (columns === null) return [];
        const pid = Number(columns[1]);
        const name = basename(columns[4]!);
        if (pid !== process.pid && !processNames.has(name)) return [];
        return [{ pid, parent: Number(columns[2]), name, psCpuPercent: Number(columns[3]) }];
      });
      console.log(`app-backend timing ${JSON.stringify({ phase: "process_sample", atMs: Date.now(), requestedAtMs: atMs,
        ...(error ? { unavailable: true } : { processes }) })}`);
    });
  }, 5_000);
  return () => {
    stopped = true;
    clearInterval(timer);
    loop.disable();
  };
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Keys, a card, CRLs ----------------------------------------------------------

const issuerKeys = await testIssuerKeys();
const issuers = [
  { name: "G2" as const, modulus: issuerKeys.G2.modulus.toString(16), bits: 2048 as const },
  { name: "G3" as const, modulus: issuerKeys.G3.modulus.toString(16), bits: 4096 as const },
];
const cardKey = await makeKey(2048);
const SERIAL = "1234567890abcdef1234567890abcdef";
const tbs = (serial: string, leading?: Uint8Array[]): Uint8Array => buildTbs({ spki: cardKey.spki, serial: hex(serial), subject: name("測試用戶"), leadingExtensions: leading });
const signing = await certificate(tbs(SERIAL), issuerKeys.G3);
const encryption = await certificate(tbs(`7${SERIAL.slice(1)}`, [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), issuerKeys.G3);
const privateKey = createPrivateKey({ key: Buffer.from(await crypto.subtle.exportKey("pkcs8", cardKey.privateKey)), format: "der", type: "pkcs8" }).export({ format: "der", type: "pkcs1" });
/**
 * Another cardholder's card, or the same one's new card. Its certificates hold an e-mail address (ADR-0011: one
 * subjectAltName between the certificate policy and subjectDirectoryAttributes); the first card's hold none.
 */
const secondKey = await makeKey(2048);
const SECOND_SERIAL = "2234567890abcdef1234567890abcdef";
const withEmail = [CERT_POLICIES, subjectAltName("alice@example.com"), subjectDirectoryAttributes()];
const secondTbs = (serial: string, leading?: Uint8Array[], notAfter?: string): Uint8Array =>
  buildTbs({ spki: secondKey.spki, serial: hex(serial), subject: name("測試用戶"), leadingExtensions: leading, holderExtensions: withEmail, notAfter });
const second = {
  certificates: [
    b64(await certificate(secondTbs(`7${SECOND_SERIAL.slice(1, -1)}0`, [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), issuerKeys.G3)),
    b64(await certificate(secondTbs(SECOND_SERIAL), issuerKeys.G3)),
  ],
  expired: [b64(await certificate(secondTbs(SECOND_SERIAL, undefined, "260601155959Z"), issuerKeys.G3))],
  private_key: b64(createPrivateKey({ key: Buffer.from(await crypto.subtle.exportKey("pkcs8", secondKey.privateKey)), format: "der", type: "pkcs8" }).export({ format: "der", type: "pkcs1" })),
};
/** 09:00 today in Taiwan: the Worker's clock starts here, and the CRLs are dated the first second of that day. */
const today = new Date(Date.now() + TAIWAN_MS).toISOString().slice(0, 10);
const start = new Date(`${today}T09:00:00+08:00`);
const crlTime = new Date(`${today}T00:00:00+08:00`);
const revoked = { G2: randomSerials(2_000, 5n), G3: randomSerials(20_000, 3n) };
/** The CRL number of each issuer's newest CRL: PUT /__app-test/crl makes the next one. */
const crlNumbers = { G2: 200n, G3: 300n };
const crls = {
  G2: await makeCrl({ issuer: issuerKeys.G2, serials: revoked.G2, crlNumber: crlNumbers.G2, thisUpdate: crlTime }),
  G3: await makeCrl({ issuer: issuerKeys.G3, serials: revoked.G3, crlNumber: crlNumbers.G3, thisUpdate: crlTime }),
};

// 2. The Worker and its mirror -----------------------------------------------------

console.log("starting the Worker (test build)");
/** The latest time the Worker's clock was set to. */
let clock = start;
/** The body of a request the test answers itself. */
const bodyOf = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString();
};
/**
 * The Worker's settings throughout. The key is made up: with one, the site signs its permits to choose a face, which then
 * last three months, and the apps keep them (#900, #902). More card proofs may start in a minute than on the site: the iPhone's
 * tests set the clock back to the same time again and again, so that all of their starts are in one minute.
 */
const SETTINGS = { FACE_PERMIT_KEY: "5a".repeat(32), CARD_PROOF_STARTS_PER_MINUTE: "1000" };
/** The tests' own paths (3.), each taking PUT: what it does with the body, and the status to answer with (no body). */
const APP_TEST: Readonly<Record<string, (body: string) => Promise<number>>> = {
  "/__app-test/clock": async (body) => {
    const time = new Date(body);
    if (Number.isNaN(time.getTime())) return 400;
    await worker.setClock(time);
    if (time > clock) clock = time;
    return 204;
  },
  "/__app-test/redact-threads": async shortId => {
    await redactThreads(worker, shortId, clock);
    return 204;
  },
  "/__app-test/check-threads": async body => {
    const { shortId, current, kind, switches } = JSON.parse(body);
    const state = await threadsState(worker, shortId);
    return state.current === current && state.kind === kind && state.switch_count === switches ? 204 : 409;
  },
  "/__app-test/paused": async (body) => {
    if (body !== "true" && body !== "false" && body !== "proof_untrusted") return 400;
    await worker.setSettings(body === "false" ? SETTINGS : { ...SETTINGS, CARD_PROOFS_PAUSED: body });
    return 204;
  },
  "/__app-test/face": async (body) => {
    const { code, do: action, categories = [] } = JSON.parse(body) as { code: string | null; do: string; categories?: string[] };
    const actions: Record<string, (code: string) => Promise<unknown>> = {
      stop: (c) => worker.faces.changeOffering(c, "stop"),
      resume: (c) => worker.faces.changeOffering(c, "resume"),
      ban: (c) => worker.faces.ban(c),
      unban: (c) => worker.faces.unban(c, categories),
    };
    const run = action === "default" ? () => worker.faces.setDefault(code) : code === null ? undefined : actions[action] && (() => actions[action]!(code));
    if (run === undefined) return 400;
    const done = await run();
    if (done !== "done") console.log(`/__app-test/face ${body}: ${JSON.stringify(done)}`);
    return done === "done" ? 204 : 409;
  },
  "/__app-test/crl": async (body) => {
    if (body !== "G2" && body !== "G3") return 400;
    crlNumbers[body]++;
    worker.moica.serve(body, await makeCrl({ issuer: issuerKeys[body], serials: revoked[body], crlNumber: crlNumbers[body], thisUpdate: clock }));
    const round = await worker.runSchedule();
    return check(round.outcome === "ok", `the Worker's schedule mirrored ${body}'s CRL number ${crlNumbers[body]} (${round.outcome})`) ? 204 : 500;
  },
};
/** Each feedback kept, and its screenshots, as read by GET /__app-test/feedback (3.). */
const keptFeedback = async () => {
  const kept = (await worker.connectionLog()).filter((o) => o.key.startsWith("feedback/"));
  return kept
    .filter((o) => o.key.endsWith(".json") && !o.key.endsWith("/state.json"))
    .map((o) => {
      const own = `${o.key.slice(0, -".json".length)}/`;
      const screenshots = kept.filter((s) => s.key.startsWith(own) && s.contentType?.startsWith("image/") === true).sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
      return { key: o.key, feedback: o.entry, screenshots: screenshots.map((s) => ({ type: s.contentType, base64: b64(s.bytes) })) };
    });
};
const recording = iosProofArtifact ? await startIosProofRecording() : undefined;
const nativeVerifier = noRecords || recording ? undefined : await startNativeVerifier(out, {
  artifacts: process.env.IAMREAL_CARD_PROOF_BUILD ?? join(repo, "ios/build/core/circuit"),
  verifier: process.env.IAMREAL_SPARTAN_VERIFY ?? join(repo, "ios/build/core/verifier/release/spartan-verify"),
  ...(onIosSimulator ? { verdictTimeoutSeconds: 20, verifierThreads: 4, requestTiming: true } : {}),
});
const front = await startWorkerSite({
  nativeVerifierUrl: recording?.origin ?? nativeVerifier?.origin,
  recordAnswer: recording?.recordAnswer,
  requestTiming: onIosSimulator,
  // The harness's own 2 seconds are for tests of a MOICA that does not answer. This one always does, on a machine that can be busy
  // (#2068). Under the 60 seconds the iPhone's tests wait for PUT /__app-test/crl, so that they see its status.
  crlTimeoutMs: 45_000,
  issuers,
  settings: SETTINGS,
  own: async (req, res, path) => {
    if (req.method === "GET" && path === "/__app-test/feedback") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(await keptFeedback()));
      return true;
    }
    const answer = APP_TEST[path];
    if (req.method !== "PUT" || answer === undefined) return false;
    res.writeHead(await answer(await bodyOf(req))).end();
    return true;
  },
}).catch(async (error: unknown) => {
  await Promise.all([nativeVerifier?.close(), recording?.close()]);
  throw error;
});
// The tests' paths use it once the server is listening, after this line.
const worker = front.worker;

try {
  await worker.setClock(start);
  worker.moica.serve("G2", crls.G2);
  worker.moica.serve("G3", crls.G3);
  const round = await worker.runSchedule();
  if (round.outcome !== "ok") throw new Error(`the Worker's schedule could not mirror the CRLs (${round.outcome})`);
  const face = (code: string, name: string, ink: string) => ({ code, name, credit: "島民證明", creditUrl: "", ink, shade: true, licence: "repository", designer: "official" });
  check((await worker.faces.setCategory("first", "第一類", 1, [])) === "done", "the category first");
  check((await worker.faces.setCategory("second", "第二類", 2, [])) === "done", "the category second");
  // Use older faces so that swiping once from the first tab reaches the first maintainer category.
  await worker.setClock(new Date(start.getTime() - 31 * 24 * 60 * 60 * 1_000));
  check((await worker.faces.list({ ...face("test-dark", "測試卡面甲", "light"), designer: "ds-7k2q9fm4", credit: "測試設計師" }, ["first"], await darkPicture())).listed, "the face test-dark listed");
  check((await worker.faces.list(face("test-light", "測試卡面乙", "dark"), ["second"], await lightPicture())).listed, "the face test-light listed");
  await worker.setClock(start);
  check((await worker.faces.setRow(["test-dark", "test-light"])) === "done", "the row under 你的島民證明");

  // The schedule can finish before the client ever asks the mirror. Verify the files through the
  // same HTTP server the app uses, so a setup failure stops here instead of looking like a failed tap.
  const mirrorFile = async (name: string): Promise<Buffer> => {
    const response = await fetch(`${front.origin}/crl/${name}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`the local CRL mirror returned HTTP ${response.status} for ${name}`);
    return Buffer.from(await response.arrayBuffer());
  };
  const index: { sha256: string }[] = (await mirrorFile("index.jsonl")).toString("utf8").trim().split("\n").map((line) => JSON.parse(line));
  for (const [issuer, crl] of Object.entries(crls)) {
    const sha = createHash("sha256").update(crl).digest("hex");
    if (!index.some((line) => line.sha256 === sha) || !(await mirrorFile(`${sha}.crl`)).equals(Buffer.from(crl))) {
      throw new Error(`the local CRL mirror does not serve the expected ${issuer} file`);
    }
  }
  console.log("the local CRL index and both CRL files are ready");

  if (nativeVerifier) {
    // Both fake cards use G3. Load the key while preparing the test server so
    // cold verifier setup does not compete with the simulator's first proof.
    const g3 = CIRCUITS[currentCircuit("G3")];
    const began = performance.now();
    const probe = await fetch(`${nativeVerifier.origin}/verify/${g3.verificationKeySha256}`, {
      method: "POST",
      body: new Uint8Array(g3.proofLength + 32 * g3.publicInputCount),
      redirect: "error",
      signal: AbortSignal.timeout(35_000),
    });
    const verdict = await probe.text();
    const elapsed = Math.round(performance.now() - began);
    if (probe.status !== 200 || verdict !== "invalid\n") throw new Error(`the local G3 verifier did not reject the startup probe (HTTP ${probe.status} after ${elapsed} ms)`);
    console.log(`the local G3 verifier rejected the startup probe after ${elapsed} ms`);
  }

  // 4. What the tests read ---------------------------------------------------------
  writeFileSync(
    join(out, "backend.json"),
    JSON.stringify({ origin: front.origin, now: start.toISOString(), issuers: issuers.map((i) => ({ issuer: i.name, modulus: i.modulus })), certificates: [b64(encryption), b64(signing)], signing: 1, private_key: b64(privateKey), pin: PIN, second, first_record_only: firstRecordOnly }),
  );

  // 5. The tests -------------------------------------------------------------------
  console.log(`listening on ${front.origin}`);
  console.log(`running ${command.join(" ")}`);
  // Not spawnSync: the front server answers the command from this process.
  const stopSampling = onIosSimulator ? sampleRunnerTiming() : undefined;
  const ended = await new Promise<number | string>((done) => {
    const child = spawn(command[0]!, command.slice(1), { stdio: "inherit" });
    child.on("error", (e) => done(e.message));
    child.on("exit", (code, signal) => done(code ?? signal ?? "nothing"));
  }).finally(() => stopSampling?.());
  const passed = check(ended === 0, `the command ended with ${ended}`);
  if (passed && onIosSimulator) {
    const feedback = await keptFeedback();
    if (firstRecordOnly) {
      check(feedback.length === 0, "the first-record test did not send feedback");
    } else {
      // XCTest can exit successfully after skipping the case.
      check(feedback.length === 1 && feedback[0]?.screenshots.length === 1, "the iOS feedback test stored exactly one feedback with a screenshot");
    }
  }
  if (passed && noRecords) {
    check((await worker.proofLog.kept()).count === 0, "no record was accepted");
  }
  if (passed && (nativeVerifier || recording)) {
    // 6. Published, and re-verified ---------------------------------------------------
    const midnight = new Date(Math.floor((clock.getTime() + TAIWAN_MS) / DAY_MS + 1) * DAY_MS - TAIWAN_MS + 5_000);
    await worker.setClock(midnight);
    await worker.proofLog.runAlarm();
    const audit = iosProofArtifact ?? out;
    const data = join(audit, "data");
    for (const f of await worker.files()) {
      if (recording && !f.key.startsWith("crl/") && !f.key.startsWith("proof-log/")) continue;
      mkdirSync(dirname(join(data, f.key)), { recursive: true });
      writeFileSync(join(data, f.key), f.bytes);
    }
    const issuersDir = join(audit, "issuers");
    mkdirSync(issuersDir);
    writeFileSync(join(issuersDir, "issuer-G2.der"), issuerKeys.G2.spki);
    writeFileSync(join(issuersDir, "issuer-G3.der"), issuerKeys.G3.spki);
    if (recording) {
      const log = await recording.log(kinds, issuers);
      writeFileSync(join(audit, "submissions.json"), JSON.stringify(log));
      console.log(`recorded all ${log.submissionsSent} iOS submissions for Linux verification`);
    }
  }
  if (passed && nativeVerifier) {
    const data = join(out, "data");
    const issuersDir = join(out, "issuers");
    const prebuiltVerifier = process.env.IAMREAL_VERIFY;
    const verify = prebuiltVerifier ?? join(out, "iamreal-verify");
    if (prebuiltVerifier === undefined) {
      execFileSync("go", ["build", "-tags", "iamrealtest", "-o", verify, "./cmd/iamreal-verify"], { cwd: repo, stdio: "inherit" });
    }
    const run = spawnSync(verify, ["-spartan-verify", nativeVerifier.verifier, "-vk-dir", nativeVerifier.keys,
      "-proof-log", "test", "-json", "-test-issuers", issuersDir, "-data", data], { encoding: "utf8" });
    if (run.error) throw run.error;
    writeFileSync(join(out, "verify.json"), run.stdout);
    writeFileSync(join(out, "verify.txt"), run.stderr);
    if (check(run.status === 0, `iamreal-verify ended with ${run.status}${run.status === 0 ? "" : `: ${run.stderr.slice(-2000)}`}`)) {
      const v = JSON.parse(run.stdout) as { valid: boolean; results?: { valid: boolean; kinds?: { platform: string; kind: string }[] }[] };
      const written = (v.results ?? []).map((r) => (r.valid ? r.kinds!.map((k) => `${k.platform}:${k.kind}`).join("+") : "invalid"));
      check(v.valid && JSON.stringify(written) === JSON.stringify(kinds.map((k) => `threads:${k}`)), `iamreal-verify: the proof log is valid, and its records are ${JSON.stringify(written)}`);
    }
  }
} catch (e) {
  check(false, e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  if (onIosSimulator || failures !== 0) {
    for (const line of worker.logLines()) {
      const crlFailed = /"event":"crl_(mirror|index|patch)"/.test(line) && line.includes('"result":"failed"');
      if ((onIosSimulator && line.startsWith("app-backend timing ")) || (failures !== 0 && (line.includes('"event":"internal_error"') || crlFailed))) console.error(line);
    }
  }
  rmSync(join(out, "backend.json"), { force: true });
  await Promise.all([front.close(), nativeVerifier?.close(), recording?.close()]);
}

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
// What the command passed with, but somebody should look at: android/test/card-proof.ts writes it.
if (existsSync(warning)) console.log(`\n${"!".repeat(80)}\nWARNING: ${readFileSync(warning, "utf8")}\n${"!".repeat(80)}`);
if (onIosSimulator) {
  // Flush the buffered Workerd events before exiting when CI captures a pipe.
  await Promise.all([process.stdout, process.stderr].map(stream => new Promise<void>(resolve => {
    stream.write("", () => resolve());
  })));
}
process.exit(failures === 0 ? 0 : 1);
