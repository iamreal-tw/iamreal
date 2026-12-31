// The test site's report starts with one XX per byte. Only the fields
// visited in their expected context can replace those placeholders.
import { hexOf } from "iamreal-protocol/bytes.ts";
import { formatDay, type Day } from "iamreal-protocol/date.ts";
import { checkCertificate, HOLDER_LENGTH, splitCertificate, walkTbs } from "./certificate.ts";
import { children, content, DerError, oidString, readTime, readTlv, TAG, type Tlv } from "./der.ts";
import { importRsaKey, type IssuerKey, rsaVerify } from "./issuers.ts";
import copy from "./certificate-format.json" with { type: "json" };

function requireDer(condition: boolean): asserts condition {
  if (!condition) throw new DerError("certificate format");
}

class Redacted {
  readonly bytes: string[];
  readonly extensions: string[] = [];
  readonly der: Uint8Array;
  constructor(der: Uint8Array) {
    this.der = der;
    this.bytes = Array(der.length).fill("XX");
  }

  private show(start: number, end: number): void {
    for (let i = start; i < end; i++) this.bytes[i] = this.der[i]!.toString(16).padStart(2, "0").toUpperCase();
  }

  private header(t: Tlv, tag = t.tag): void {
    requireDer(t.tag === tag);
    this.show(t.start, t.contentStart);
  }

  private fields(t: Tlv, tag: number = TAG.SEQUENCE, count?: number): Tlv[] {
    this.header(t, tag);
    const fields = children(this.der, t);
    requireDer(count === undefined || fields.length === count);
    return fields;
  }

  private inner(t: Tlv, skip = 0): Tlv {
    const value = readTlv(this.der, t.contentStart + skip, t.end);
    requireDer(value.end === t.end);
    return value;
  }

  private oid(t: Tlv): string {
    this.header(t, TAG.OID);
    const id = oidString(content(this.der, t));
    this.show(t.contentStart, t.end);
    return id;
  }

  private algorithm(t: Tlv): string {
    const fields = this.fields(t);
    const [id, params] = fields;
    requireDer(!!id && fields.length <= 2);
    if (params) {
      this.header(params);
      if (params.tag === TAG.NULL) requireDer(params.end === params.contentStart);
      if (params.tag === TAG.OID) this.oid(params);
    }
    return this.oid(id);
  }

  private name(t: Tlv, issuer: boolean): void {
    for (const set of this.fields(t)) {
      for (const attr of this.fields(set, TAG.SET)) {
        const [id, value] = this.fields(attr, TAG.SEQUENCE, 2);
        const type = this.oid(id!);
        this.header(value!);
        const country = type === "2.5.4.6" && value!.tag === TAG.PRINTABLE_STRING &&
          /^[A-Z]{2}$/.test(new TextDecoder().decode(content(this.der, value!))) && value!.end - value!.contentStart === 2;
        requireDer([0x0c, 0x13, 0x14, 0x16, 0x1c, 0x1e, 0x12].includes(value!.tag));
        if (issuer || country) this.show(value!.contentStart, value!.end);
      }
    }
  }

  private publicKey(t: Tlv): void {
    const [alg, bits] = this.fields(t, TAG.SEQUENCE, 2);
    const rsa = this.algorithm(alg!) === "1.2.840.113549.1.1.1";
    this.header(bits!, TAG.BIT_STRING);
    requireDer(this.der[bits!.contentStart] === 0);
    this.show(bits!.contentStart, bits!.contentStart + 1);
    if (!rsa) return;
    const [modulus, exponent] = this.fields(this.inner(bits!, 1), TAG.SEQUENCE, 2);
    this.header(modulus!, TAG.INTEGER);
    if (this.der[modulus!.contentStart] === 0) this.show(modulus!.contentStart, modulus!.contentStart + 1);
    this.header(exponent!, TAG.INTEGER);
    // A long integer in the exponent's place could itself be a key.
    const bytes = content(this.der, exponent!);
    requireDer(bytes.length > 0 && !(bytes[0]! & 0x80));
    if (bytes.length <= 4 && bytes.at(-1)! % 2 === 1) this.show(exponent!.contentStart, exponent!.end);
  }

  private directory(t: Tlv): void {
    for (const attr of this.fields(t)) {
      const [id, set] = this.fields(attr, TAG.SEQUENCE, 2);
      const type = this.oid(id!);
      for (const value of this.fields(set!, TAG.SET)) {
        this.header(value);
        const bytes = content(this.der, value);
        if (type === "2.16.886.1.100.2.1" && value.tag === TAG.OID &&
            /^2\.16\.886\.1\.100\.3\.1\.\d+$/.test(oidString(bytes))) this.oid(value);
        if (type === "2.16.886.1.100.2.2" && value.tag === TAG.PRINTABLE_STRING &&
            ["mobile", "secondary"].includes(new TextDecoder().decode(bytes))) this.show(value.contentStart, value.end);
      }
    }
  }

  private extension(t: Tlv): void {
    const fields = this.fields(t);
    requireDer(fields.length === 2 || fields.length === 3);
    const id = this.oid(fields[0]!);
    this.extensions.push(id);
    if (fields.length === 3) {
      const critical = fields[1]!;
      this.header(critical, TAG.BOOLEAN);
      requireDer(hexOf(content(this.der, critical)) === "ff");
      this.show(critical.contentStart, critical.end);
    }
    const octets = fields.at(-1)!;
    this.header(octets, TAG.OCTET_STRING);
    switch (id) {
      case "2.5.29.14":
        this.header(this.inner(octets), TAG.OCTET_STRING);
        break;
      case "2.5.29.35":
        for (const field of this.fields(this.inner(octets))) {
          this.header(field);
          if (field.tag === 0x80) this.show(field.contentStart, field.end);
        }
        break;
      case "2.5.29.15": {
        const usage = this.inner(octets);
        this.header(usage, TAG.BIT_STRING);
        requireDer(content(this.der, usage).length <= 3);
        this.show(usage.contentStart, usage.end);
        break;
      }
      case "2.5.29.32":
        for (const policy of this.fields(this.inner(octets))) {
          const [oid, qualifiers, ...extra] = this.fields(policy);
          requireDer(!!oid && !extra.length);
          this.oid(oid!);
          if (qualifiers) {
            for (const qualifier of this.fields(qualifiers)) {
              const [kind, value] = this.fields(qualifier, TAG.SEQUENCE, 2);
              this.oid(kind!);
              this.header(value!);
            }
          }
        }
        break;
      case "2.5.29.9":
        this.directory(this.inner(octets));
        break;
      case "2.5.29.17":
        for (const alias of this.fields(this.inner(octets))) this.header(alias);
        break;
      case "2.5.29.31":
        for (const point of this.fields(this.inner(octets))) {
          for (const field of this.fields(point)) {
            this.header(field);
            if (field.tag !== 0xa0) continue;
            const name = this.inner(field);
            this.header(name);
            if (name.tag === 0xa0) for (const uri of this.fields(name, 0xa0)) this.url(uri);
          }
        }
        break;
      case "1.3.6.1.5.5.7.1.1":
        for (const access of this.fields(this.inner(octets))) {
          const [method, location] = this.fields(access, TAG.SEQUENCE, 2);
          const id = this.oid(method!);
          if (id === "1.3.6.1.5.5.7.48.1" || id === "1.3.6.1.5.5.7.48.2") this.url(location!);
          else this.header(location!);
        }
        break;
    }
  }

  private url(t: Tlv): void {
    this.header(t);
    if (t.tag === 0x86 && /^https?:\/\//.test(new TextDecoder().decode(content(this.der, t)))) this.show(t.contentStart, t.end);
  }

  read(): string {
    const [tbs, alg, signature] = this.fields(readTlv(this.der, 0), TAG.SEQUENCE, 3);
    this.algorithm(alg!);
    this.header(signature!, TAG.BIT_STRING);
    requireDer(signature!.end - signature!.contentStart > 1);
    this.show(signature!.contentStart, signature!.contentStart + 1);
    const fields = this.fields(tbs!);
    if (fields[0]?.tag === 0xa0) {
      const explicit = fields.shift()!;
      this.header(explicit);
      const version = this.inner(explicit);
      this.header(version, TAG.INTEGER);
      requireDer(version.end - version.contentStart === 1 && this.der[version.contentStart]! <= 2);
      this.show(version.contentStart, version.end);
    }
    const [serial, algorithm, issuer, validity, subject, key, ...optional] = fields;
    this.header(serial!, TAG.INTEGER);
    requireDer(serial!.end > serial!.contentStart);
    this.algorithm(algorithm!);
    this.name(issuer!, true);
    for (const time of this.fields(validity!, TAG.SEQUENCE, 2)) {
      this.header(time);
      readTime(this.der, time);
      this.show(time.contentStart, time.end - 7);
      this.show(time.end - 1, time.end);
    }
    this.name(subject!, false);
    this.publicKey(key!);
    let previous = 0;
    for (const field of optional) {
      requireDer(field.tag > previous);
      previous = field.tag;
      this.header(field);
      requireDer([0x81, 0x82, 0xa3].includes(field.tag));
      if (field.tag === 0xa3) for (const extension of this.fields(this.inner(field))) this.extension(extension);
    }
    return this.bytes.join("");
  }
}

export async function certificateReport(der: Uint8Array, today: Day, issuers: readonly IssuerKey[]): Promise<string> {
  const unreadable = `${copy.unreadable} ${der.length}`;
  let parts: ReturnType<typeof splitCertificate>;
  try {
    parts = splitCertificate(der);
  } catch {
    return unreadable;
  }
  const result = await checkCertificate(der, today, issuers);
  const failure = result.ok ? null : walkTbs(parts.tbs).failure;
  const verified: string[] = result.ok ? [result.cert.issuer.name] : [];
  for (const issuer of result.ok ? [] : issuers) {
    const key = await importRsaKey(issuer.modulus, issuer.bits);
    if (await rsaVerify(key, issuer.bits, parts.signature, parts.tbs)) verified.push(issuer.name);
  }
  const step = result.ok ? "ok" : result.problem === "unknown_issuer" ? "issuer" :
    result.problem === "expired" || result.problem === "not_yet_valid" ? "validity" : failure?.step;
  const summary = [
    `${formatDay(today)} ${result.ok ? "ok" : result.problem} ${step}`,
    ...(failure?.holderByte ? [`holder ${failure.holderByte}/${HOLDER_LENGTH}`] : []),
    `G2/G3 ${verified.join(", ") || "none"}`,
  ];
  try {
    const report = new Redacted(der);
    const masked = report.read();
    return [...summary, `OID ${report.extensions.join(", ")}`, masked].join("\n");
  } catch {
    // Never publish a partially parsed extension list or partially masked DER.
    return [...summary, unreadable].join("\n");
  }
}
