// CRL checks against the shared vectors and the files the Go tests use.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, test } from "node:test";
import { bytesOfHex, sha256Hex } from "iamreal-protocol/bytes.ts";
import { Unusable, keyAt, parseCrl, usableCrl } from "../src/crl/crl.ts";
import { DerError, TAG, children, readTlv, whole } from "../src/der.ts";
import { importRsaKey } from "../src/issuers.ts";
import { formatDay, taiwanDayOfSeconds } from "iamreal-protocol/date.ts";
import { repoFile, vectors } from "./vectors.ts";

describe("revocation-tree.json: CRL keys", () => {
  const v = vectors("revocation-tree.json");
  for (const c of v.crls) {
    test(c.name, async () => {
      const issuer = v.issuers.find((key: { issuer: string }) => key.issuer === c.issuer);
      const key = await importRsaKey(BigInt(issuer.modulus), issuer.modulus_bits);
      const crl = await usableCrl(bytesOfHex(c.crl), key, issuer.modulus_bits);
      const serials = new Set(Array.from({ length: crl.count }, (_, i) => keyAt(crl.keys, i)));
      for (const fixture of v.cases.filter((fixture: { crl: string }) => fixture.crl === c.name)) {
        assert.equal(serials.has(BigInt(fixture.serial)), fixture.in_tree, fixture.label);
      }
    });
  }
});

describe("crl/testdata against crl/testdata/expected.json", async () => {
  const expected: Record<string, any>[] = JSON.parse(new TextDecoder().decode(repoFile("crl/testdata/expected.json")));
  const spki = repoFile("crl/testdata/issuer-public-key.der");
  const key = await crypto.subtle.importKey("spki", spki as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", await crypto.subtle.importKey("spki", spki as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, true, ["verify"]));
  const bits = atob(jwk.n!.replace(/-/g, "+").replace(/_/g, "/")).length * 8;
  const files = readdirSync(new URL("../../crl/testdata/", import.meta.url)).filter((f) => f.endsWith(".crl"));
  test("every file has an expectation", () => assert.deepEqual(files.map((f) => f.slice(0, -4)).sort(), expected.map((e) => e.name).sort()));
  for (const e of expected) {
    test(e.name, async () => {
      const der = repoFile(`crl/testdata/${e.name}.crl`);
      assert.equal(await sha256Hex(der), e.sha256);
      try {
        const crl = await usableCrl(der, key, bits);
        assert.equal(e.usable, true, "usable here, not in Go");
        assert.equal(crl.crlNumber.toString(), e.crl_number);
        assert.equal(formatDay(taiwanDayOfSeconds(crl.thisUpdate)), e.crl_date);
      } catch (err) {
        if (!(err instanceof Unusable)) throw err;
        assert.equal(e.usable, false, `not usable here (${err.message}), usable in Go`);
        assert.equal(err.code, e.reason);
      }
    });
  }
  test("crl/testdata/times/: which spellings of a time are read, and the times read, as in expected.json", async () => {
    const cases: { name: string; sha256: string; line: string }[] = JSON.parse(new TextDecoder().decode(repoFile("crl/testdata/times/expected.json")));
    assert.ok(cases.length >= 50, `${cases.length} cases`);
    let read = 0;
    for (const c of cases) {
      const der = repoFile(`crl/testdata/times/${c.name}.crl`);
      assert.equal(await sha256Hex(der), c.sha256, c.name);
      const line = JSON.parse(c.line) as Record<string, string>;
      // Nobody trusts the key that signed these: a file that is read at all is not usable for its signature.
      await assert.rejects(usableCrl(der, key, bits), (err: unknown) => err instanceof Unusable && `-${err.code}` === line.root, c.name);
      if (line.root === "-not_usable_der") continue;
      const parsed = parseCrl(der);
      assert.equal(new Date(parsed.thisUpdate * 1000).toISOString().replace(".000Z", "Z"), line.this_update, c.name);
      assert.equal(formatDay(taiwanDayOfSeconds(parsed.thisUpdate)), line.crl_date, c.name);
      read++;
    }
    assert.ok(read >= 10 && cases.length - read >= 10, `${read} of ${cases.length} read`);
  });
  test("a time field of 300,000 characters is not DER, like any time that is not 13 or 15 bytes", async () => {
    // One element: its tag, its length in the long form, its content.
    const tlv = (tag: number, body: Uint8Array): Uint8Array => {
      const length = body.length < 0x80 ? [body.length] : body.length < 0x10000 ? [0x82, body.length >> 8, body.length & 0xff] : [0x83, body.length >> 16, (body.length >> 8) & 0xff, body.length & 0xff];
      return Uint8Array.from([tag, ...length, ...body]);
    };
    const join = (parts: Uint8Array[]): Uint8Array => {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      return out;
    };
    // A CRL of crl/testdata/ with its thisUpdate written as 300,000 zeros and Z; everything else as it was.
    const der = repoFile("crl/testdata/one.crl");
    const [tbs, ...rest] = children(der, readTlv(der, 0));
    const fields = children(der, tbs!);
    const at = fields.findIndex((f) => f.tag === TAG.UTC_TIME);
    assert.ok(at > 0, "thisUpdate is the first time of the TBSCertList");
    for (const [tag, text] of [
      [TAG.UTC_TIME, "0".repeat(300_000) + "Z"],
      [TAG.GENERALIZED_TIME, "0".repeat(300_000) + "Z"],
      [TAG.UTC_TIME, "26111916000000Z"], // one digit too many: 15 bytes, the length of the other type
    ] as const) {
      const time = tlv(tag, new TextEncoder().encode(text));
      const long = tlv(TAG.SEQUENCE, join([tlv(TAG.SEQUENCE, join(fields.map((f, i) => (i === at ? time : whole(der, f))))), ...rest.map((f) => whole(der, f))]));
      const what = `${tag === TAG.UTC_TIME ? "UTCTime" : "GeneralizedTime"} of ${text.length} characters`;
      assert.throws(() => parseCrl(long), DerError, what);
      await assert.rejects(usableCrl(long, key, bits), (err: unknown) => err instanceof Unusable && err.code === "not_usable_der", what);
    }
  });
  test("parse reads thisUpdate of files that are not usable", () => {
    const e = expected.find((x) => x.name === "bad-signature")!;
    const c = parseCrl(repoFile("crl/testdata/bad-signature.crl"));
    assert.equal(formatDay(taiwanDayOfSeconds(c.thisUpdate)), e.crl_date);
  });
});
