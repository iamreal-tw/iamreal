// Every case that stops before the PIN is asked.

import { fill } from "../../../src/ui/copy.ts";
import { type FakeCardSpec } from "../fake-component.ts";
import { run, check } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { main, expired, notYet, notYetTaiwan, foreign, bigKey, revoked, unknownIssuer, g2card } from "../tools/cards.ts";
import { component } from "../tools/server.ts";
import { page } from "../tools/browser.ts";
import { day } from "../tools/days.ts";
import { open } from "../tools/screen.ts";
import { readCard, readListShown } from "../tools/steps.ts";
import { intercept, rewrite } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { stopsBeforePin, toRead } from "../tools/proof.ts";

run.half = "2";

// Every case that stops before the PIN, each under its item.
const tests: [string, FakeCardSpec | null, string, string, Parameters<typeof stopsBeforePin>[4]?][] = [
  ["the component does not answer", main.spec(), C.stops.component_unreachable + " " + C.links.prepare, "component", { silent: true, screenshot: "stop-2-component", link: "/prepare" }],
  ["no reader", { ...main.spec(), noReader: true }, C.stops.no_reader, "reader", { screenshot: "stop-2-no-reader" }],
  ["no card", { ...main.spec(), noCard: true }, C.stops.no_card, "reader", { screenshot: "stop-2-no-card" }],
  ["no certificate on the card", { ...main.spec(), certificates: [] }, C.stops.no_certificate, "certificate", { screenshot: "stop-2-no-certificate" }],
  ["expired", expired.spec(), fill(C.stops.expired, { expiry_date: "2025-12-31" }), "check", { screenshot: "stop-2-expired" }],
  ["not yet valid", notYet.spec(), fill(C.stops.not_yet_valid, { valid_from: notYetTaiwan }), "check", { screenshot: "stop-2-not-yet-valid" }],
  ["not a citizen's primary card", foreign.spec(), C.stops.not_citizen_primary, "check", { screenshot: "stop-2-not-citizen" }],
  ["a format the circuit does not take", bigKey.spec(), C.stops.unsupported_format, "check", { screenshot: "stop-2-unsupported-format" }],
  ["two certificates that pass", { ...main.spec(), certificates: [...main.spec().certificates, ...revoked.spec().certificates] }, C.stops.two_certificates, "check", { screenshot: "stop-2-two-certificates" }],
  ["not issued by MOICA", unknownIssuer.spec(), C.stops.unknown_issuer, "check", { screenshot: "stop-2-unknown-issuer" }],
  ["revoked", revoked.spec(), C.stops.revoked, "crl", { screenshot: "stop-2-revoked" }],
  // 5 days old on the first day; the clock is `day` days ahead by now.
  ["the CRL is 5 days old", g2card.spec(), fill(C.stops.crl_stale, { crl_days: 5 + day }), "crl", { screenshot: "stop-2-crl-stale" }],
  [
    "the mirror's index has no usable CRL",
    main.spec(),
    fill(C.stops.web_crl_unavailable, { code: "crl_unavailable" }),
    "crl",
    {
      setup: () =>
        intercept("*/crl/index.jsonl", (p) => page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/jsonl" }], body: "" })),
      screenshot: "stop-2-crl-unavailable",
    },
  ],
  [
    "the request for the mirror's index is blocked",
    main.spec(),
    fill(C.stops.web_crl_download, { code: "crl_unavailable" }),
    "crl",
    { setup: () => intercept("*/crl/index.jsonl", (p) => page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" })), screenshot: "stop-2-crl-download" },
  ],
  [
    "a circuit file with other bytes",
    main.spec(),
    C.stops.artifact,
    "download",
    {
      setup: () =>
        intercept("*/spartan/card_proof_rs4096.wasm", (p) =>
          page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from("{}").toString("base64") }),
        ),
      screenshot: "stop-2-artifact",
    },
  ],
  [
    "the server does not answer",
    main.spec(),
    fill(C.stops.server_unreadable, { code: "network" }),
    "download",
    { setup: () => intercept("*/api/v1/config", (p) => page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" })), screenshot: "stop-2-server" },
  ],
  [
    "a platform table the page cannot read (no row in the one form of a format)",
    main.spec(),
    fill(C.stops.server_unreadable, { code: "malformed_response" }),
    "download",
    { setup: () => rewrite("*/api/v1/config", (b) => void (b.platforms = b.platforms.map((p: Record<string, string>) => ({ ...p, username_format: "^[a-z]+$" })))), screenshot: "stop-2-platform-table", requestId: true },
  ],
];
for (const [label, card, expected, item, o] of tests) await tryStep(`before the PIN: ${label}`, () => stopsBeforePin(label, card, expected, item, o));

await tryStep("再讀一次卡片 reads the card again", async () => {
  component.card = { ...main.spec(), noCard: true };
  await open();
  await toRead();
  const r1 = await readCard();
  check(!r1.done && r1.item === "reader", "an empty reader first");
  check(await readListShown(), "stopped: the list stays on the screen, the reason under its item");
  component.card = main.spec();
  const r2 = await readCard(C.read.read_again);
  check(r2.done, "the card inserted, 再讀一次卡片: every item done");
  check(await readListShown(), "再讀一次卡片: the list is still on the screen");
});
