import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { dayOf } from "iamreal-protocol/date.ts";
import { certificateReport } from "../src/certificate-format.ts";
import { splitCertificate } from "../src/certificate.ts";
import type { IssuerKey } from "../src/issuers.ts";
import { allowedRequest } from "./e2e/sections/certificate-format.ts";
import {
  AUTHORITY_KEY_ID, buildTbs, cardHolderRank, CERT_POLICIES, certificate, KEY_USAGE_ENCRYPTION,
  KEY_USAGE_SIGNING, SUBJECT_KEY_ID, subjectDirectoryAttributes,
} from "./fixtures/certs.ts";
import { ascii, hex, makeKey, seq, tlv, utf8 } from "./fixtures/der-build.ts";

const [g2, g3, card] = await Promise.all([makeKey(2048), makeKey(4096), makeKey(2048)]);
const issuers: IssuerKey[] = [{ ...g2, name: "G2" }, { ...g3, name: "G3" }];
const today = dayOf(2026, 12, 31);
const email = ascii("alice@example.com");
const alias = seq(hex("0603551d11"), tlv(4, seq(tlv(0x81, email))));
const policies = CERT_POLICIES;
const directory = subjectDirectoryAttributes();
const opaque = "1.3.6.1.4.1.99999.1";
const leading = [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_SIGNING];
const ids = ["2.5.29.35", "2.5.29.14", "2.5.29.15", "2.5.29.32", "2.5.29.9", opaque];

function attr(id: string, value: Uint8Array) {
  return tlv(0x31, seq(hex(id), tlv(0x0c, value)));
}

async function check(options: {
  extensions?: Uint8Array[];
  signer?: typeof g2;
  hidden?: Uint8Array[];
  random?: boolean;
  spki?: Uint8Array;
  result: string;
  verified: string;
  oids?: string[];
}) {
  const serial = options.random ? randomBytes(16) : hex("1234567890abcdef1234567890abcdef");
  serial[0] = 0x40;
  const name = options.random ? ascii(randomBytes(16).toString("hex")) : utf8("測試用戶");
  const personal = options.random ? ascii(randomBytes(12).toString("hex")) : ascii("Alice-7K2Q9FM4XD");
  const tail = options.random ? String(randomBytes(2).readUInt16BE() % 10000).padStart(4, "0") : "1234";
  const subject = seq(hex("310b3009060355040613025457"), attr("0603550403", name), attr("0603550405", personal));
  const randomEmail = ascii(randomBytes(14).toString("hex") + "@example.com");
  const ski = options.random ? randomBytes(20) : new Uint8Array(20).fill(0xb2);
  const extra = options.random ? [seq(hex("0603551d11"), tlv(4, seq(tlv(0x81, randomEmail))))] : [];
  const tbs = buildTbs({
    spki: options.spki ?? card.spki, serial, subject,
    leadingExtensions: options.extensions ?? [AUTHORITY_KEY_ID, seq(hex("0603551d0e"), tlv(4, tlv(4, ski))), KEY_USAGE_SIGNING, policies, subjectDirectoryAttributes({ tail }), ...extra],
    holderExtensions: [],
    notBefore: "260101123456Z", notAfter: "310101155959Z",
  });
  const der = await certificate(tbs, options.signer ?? g2);
  const result = await certificateReport(der, today, issuers);
  const lines = result.split("\n");
  assert.equal(lines[0], "2026-12-31 " + options.result);
  assert.equal(lines.at(-3), "G2/G3 " + options.verified);
  const expectedIds = options.random ? [...ids.slice(0, 5), "2.5.29.17", opaque] : options.oids ?? ids;
  assert.equal(lines.at(-2), "OID " + expectedIds.join(", "));
  // Compare every position, including isolated bytes, with the original
  // fixture. Locate the secrets by their values, independently of the reader.
  const raw = Buffer.from(der);
  const expected = Array.from(der, (byte) => byte.toString(16).padStart(2, "0").toUpperCase());
  const hide = (secret: Uint8Array, offset = 0, size = secret.length) => {
    const start = raw.indexOf(secret);
    assert.ok(start >= 0);
    expected.fill("XX", start + offset, start + offset + size);
  };
  for (const secret of [serial, name, personal, ski, card.spki.subarray(33, 289), splitCertificate(der).signature,
    new Uint8Array(200).fill(0xcc), ...options.hidden ?? []]) hide(secret);
  if (options.random) hide(randomEmail);
  hide(ascii("260101123456Z"), 6, 6);
  hide(ascii("310101155959Z"), 6, 6);
  hide(tlv(0x0c, ascii(tail)), 2, 4);
  const actual = lines.at(-1)!;
  assert.equal(actual.length, expected.length * 2);
  for (const [i, byte] of expected.entries()) assert.equal(actual.slice(i * 2, i * 2 + 2), byte, "byte " + i);
  return lines;
}

test("the two issuer keys and an unrelated signer", async () => {
  await check({ result: "ok ok", verified: "G2" });
  await check({ result: "ok ok", verified: "G3", signer: g3 });
  await check({ result: "unknown_issuer issuer", verified: "none", signer: card });
});

test("an email before, between or after the holder extensions", async () => {
  for (const position of [0, 1, 2, 3, 4, 5]) {
    const extensions = [...leading, policies, directory];
    extensions.splice(position, 0, alias);
    const oids = [...ids];
    oids.splice(position, 0, "2.5.29.17");
    const lines = await check({
      extensions, oids, hidden: [email], verified: "G2",
      // Between the policy and the directory attributes is where the walk accepts one (ADR-0011).
      result: position < 2 ? "unsupported_format structure" : position === 2 ? "unsupported_format key_usage" : position >= 4 ? "ok ok" : "not_citizen_primary holder",
    });
    if (position === 3) assert.equal(lines[1], "holder 2/71");
  }
});

test("residency, rank and encryption report the actual stopping point and still verify the signature", async () => {
  for (const [attrs, first] of [
    [subjectDirectoryAttributes({ subjectKind: 9 }), 56],
    [subjectDirectoryAttributes({ extra: [cardHolderRank("mobile")] }), 24],
    [subjectDirectoryAttributes({ extra: [cardHolderRank("secondary")] }), 24],
  ] as const) {
    const lines = await check({ extensions: [...leading, policies, attrs], result: "not_citizen_primary holder", verified: "G2" });
    assert.equal(lines[1], "holder " + first + "/71");
  }
  await check({
    extensions: [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION, policies, directory],
    result: "unsupported_format key_usage", verified: "G2",
  });
});

test("only the known values survive inside nested extensions", async () => {
  const secret = utf8("unknown attribute");
  const unknown = seq(hex("060760867601640234"), tlv(0x31, tlv(0x0c, secret)));
  const crl = seq(hex("0603551d1f"), tlv(4, seq(seq(tlv(0xa0, tlv(0xa0, tlv(0x86, ascii("https://example.com/crl"))))))));
  const privateUrl = ascii("https://example.com/alice");
  const aia = seq(hex("06082b06010505070101"), tlv(4, seq(
    seq(hex("06082b06010505073002"), tlv(0x86, ascii("https://example.com/ca"))),
    seq(hex("06082b06010505073009"), tlv(0x86, privateUrl)),
  )));
  await check({
    extensions: [...leading, policies, subjectDirectoryAttributes({ extra: [unknown] }), crl, aia],
    oids: [...ids.slice(0, 5), "2.5.29.31", "1.3.6.1.5.5.7.1.1", opaque],
    hidden: [secret, privateUrl], result: "not_citizen_primary holder", verified: "G2",
  });
});

test("a different RSA exponent and issuer key identifier remain visible", async () => {
  const spki = card.spki.slice();
  spki[spki.length - 1] = 3;
  const aki = seq(hex("0603551d23"), tlv(4, seq(tlv(0x80, new Uint8Array(32).fill(0xa1)))));
  await check({ spki, extensions: [aki, ...leading.slice(1), policies, directory], result: "unsupported_format structure", verified: "G2" });
});

test("random private values are covered byte for byte", async () => {
  for (let i = 0; i < 16; i++) await check({ random: true, result: "ok ok", verified: "G2" });
});

test("a failed redaction retains the summary without even partial OIDs or DER", async () => {
  const badPolicy = seq(hex("0603551d20"), tlv(4, seq(seq(hex("060760867665000303"), seq(), seq()))));
  const invalid = await certificate(buildTbs({ spki: card.spki, holderExtensions: [badPolicy, directory] }), g2);
  assert.equal(await certificateReport(invalid, today, issuers), [
    "2026-12-31 not_citizen_primary holder",
    "holder 2/71",
    "G2/G3 G2",
    "讀不出來 " + invalid.length,
  ].join("\n"));

  const malformed = seq(hex("0603551d11"), tlv(4, ascii("alice@example.com")));
  const signed = await certificate(buildTbs({ spki: card.spki, holderExtensions: [policies, directory, malformed] }), g3);
  assert.equal(await certificateReport(signed, today, issuers), [
    "2026-12-31 ok ok", "G2/G3 G3", "讀不出來 " + signed.length,
  ].join("\n"));
});

test("a certificate that cannot be split gives only its length", async () => {
  const der = await certificate(buildTbs({ spki: card.spki }), g2);
  for (const input of [new Uint8Array(), hex("30810100"), der.slice(0, -1), Uint8Array.of(...der, 0), seq(der)]) {
    assert.equal(await certificateReport(input, today, issuers), "讀不出來 " + input.length);
  }
});

test("only the report page and static resources without a query are allowed", () => {
  const origin = "https://example.com";
  for (const path of ["/proof?certificate-format", "/favicon.ico", "/proof/assets/app.js", "/proof/assets/style.css", "/proof/assets/font.woff2"]) {
    assert.ok(allowedRequest(origin, origin + path));
    assert.ok(!allowedRequest(origin, origin + path + "?data=alice"));
  }
  for (const path of ["/proof", "/proof?certificate-format&data=alice", "/api/v1/config", "/proof/assets/../app.js", "/proof/assets/a.js?", "/proof/assets/a.js#data"]) {
    assert.ok(!allowedRequest(origin, origin + path));
  }
  assert.ok(!allowedRequest(origin, "https://other.example/proof/assets/app.js"));
});
