// Only the three-certificate App Store signing profile in docs/apple.md.
// The root is trusted by full DER digest, never by its name or self-signature.
import { APPLE_ROOT_SHA256 } from "#target";
import { equalBytes, hexOf, sha256Hex } from "iamreal-protocol/bytes.ts";

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid App Store certificate");
}

type Bytes = Uint8Array<ArrayBuffer>;
class Der {
  readonly bytes: Bytes;
  at = 0;
  constructor(bytes: Bytes) { this.bytes = bytes; }
  get tag() { return this.bytes[this.at]; }
  end() { check(this.at === this.bytes.length); }

  read(tag: number, whole = false): Bytes {
    const start = this.at;
    check(this.bytes[this.at++] === tag);
    let size = this.bytes[this.at++];
    check(size !== undefined);
    if (size >= 128) {
      check(size === 129 || size === 130);
      const wide = size === 130;
      size = wide ? this.bytes[this.at++]! * 256 + this.bytes[this.at++]! : this.bytes[this.at++]!;
      check(size >= (wide ? 256 : 128));
    }
    const offset = this.at;
    this.at += size;
    check(this.at <= this.bytes.length);
    return this.bytes.subarray(whole ? start : offset, this.at);
  }

  child(tag = 48) { return new Der(this.read(tag)); }
  only(tag = 48) {
    const value = this.child(tag);
    this.end();
    return value;
  }

  unsigned() {
    const b = this.read(2);
    check(b.length && b[0]! < 128);
    if (b.length === 1 || b[0] !== 0) return b;
    check(b[1]! >= 128);
    return b.subarray(1);
  }

  time() {
    const tag = this.tag;
    check(tag === 23 || tag === 24);
    let value = String.fromCharCode(...this.read(tag));
    if (tag === 23) {
      check(value.length === 13);
      value = (value.slice(0, 2) < "50" ? "20" : "19") + value;
    }
    check(/^\d{14}Z$/.test(value));
    const iso = value.replace(/(....)(..)(..)(..)(..)(..)Z/, "$1-$2-$3T$4:$5:$6.000Z");
    const date = new Date(iso);
    check(date.toISOString() === iso);
    return date.getTime();
  }
}

// X.509 wraps two signed DER INTEGERs in a BIT STRING. WebCrypto takes raw r || s.
function signature(bytes: Bytes) {
  check(bytes[0] === 0);
  const pair = new Der(bytes.subarray(1)).only();
  const raw = new Uint8Array(96);
  for (const end of [48, 96]) {
    const value = pair.unsigned();
    check(value.length <= 48 && (value.length > 1 || value[0] !== 0));
    raw.set(value, end - value.length);
  }
  pair.end();
  return raw;
}

type Role = "root" | "issuer" | "leaf";
function extensions(list: Der, role: Role) {
  const seen = new Set<string>();
  while (list.tag !== undefined) {
    const ext = list.child();
    const oid = hexOf(ext.read(6));
    check(!seen.has(oid));
    seen.add(oid);
    const critical = ext.tag === 1;
    if (critical) check(hexOf(ext.read(1)) === "ff");
    const value = ext.only(4);
    switch (oid) {
      case "551d13": { // basicConstraints
        const constraints = value.only();
        if (role !== "leaf") {
          check(hexOf(constraints.read(1)) === "ff");
          if (constraints.tag === 2) {
            const depth = constraints.unsigned();
            check(role !== "root" || depth.length > 1 || depth[0] !== 0);
          }
        }
        constraints.end();
        break;
      }
      case "551d0f": { // keyUsage
        const bits = value.read(3);
        value.end();
        check(bits.length === 2 && bits[0]! <= 7 && (bits[1]! & ((1 << bits[0]!) - 1)) === 0);
        check(role === "leaf" ? bits[1] === 128 : (bits[1]! & 4) !== 0);
        break;
      }
      default:
        check(!critical);
    }
  }
  check(seen.has("551d13") && seen.has("551d0f"));
  // Apple WWDR (1.2.840.113635.100.6.2.1), receipt signing (.6.11.1).
  if (role === "issuer") check(seen.has("2a864886f76364060201"));
  if (role === "leaf") check(seen.has("2a864886f76364060b01"));
}

const ecdsaWithSha384 = "06082a8648ce3d040303";
async function certificate(bytes: Bytes, role: Role, signed: number) {
  const cert = new Der(bytes).only();
  const tbs = cert.read(48, true);
  check(hexOf(cert.read(48)) === ecdsaWithSha384);
  const sig = signature(cert.read(3));
  cert.end();
  const fields = new Der(tbs).only();
  check(hexOf(fields.read(160)) === "020102");
  fields.unsigned(); // serial number
  check(hexOf(fields.read(48)) === ecdsaWithSha384);
  const issuer = fields.read(48);
  const validity = fields.child();
  check(validity.time() <= signed && validity.time() >= signed);
  validity.end();
  const subject = fields.read(48);
  // id-ecPublicKey and a named curve, then an uncompressed EC point.
  const publicKey = fields.child();
  const curve = role === "leaf" ? "06082a8648ce3d030107" : "06052b81040022";
  check(hexOf(publicKey.read(48)) === "06072a8648ce3d0201" + curve);
  const point = publicKey.read(3);
  check(point[0] === 0 && point[1] === 4 && point.length === (role === "leaf" ? 66 : 98));
  publicKey.end();
  extensions(fields.child(163).only(), role);
  fields.end();
  const namedCurve = role === "leaf" ? "P-256" : "P-384";
  const key = await crypto.subtle.importKey("raw", point.subarray(1), { name: "ECDSA", namedCurve }, false, ["verify"]);
  return { issuer, subject, key, sig, tbs };
}

export async function appleSigningKey(chain: string[], signed: number): Promise<CryptoKey> {
  check(chain.length === 3);
  const [leaf, issuer, root] = chain.map(value => {
    const data = atob(value);
    check(btoa(data) === value);
    return Uint8Array.from(data, c => c.charCodeAt(0));
  });
  check(await sha256Hex(root!) === APPLE_ROOT_SHA256);
  let parent = await certificate(root!, "root", signed);
  for (const role of ["issuer", "leaf"] as const) {
    const child = await certificate(role === "issuer" ? issuer! : leaf!, role, signed);
    check(equalBytes(parent.subject, child.issuer));
    check(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-384" }, parent.key, child.sig, child.tbs));
    parent = child;
  }
  return parent.key;
}
