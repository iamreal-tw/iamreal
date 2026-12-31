// ADR-0011: the extensions after keyUsage, compiled by themselves, against
// witnesses an honest prover would not make. The witness generator computes
// what the circuit's hints say, so a replayed vector only shows that an honest
// prover is stopped. Here the test sets wires itself and checks every
// constraint (tests/lib/r1cs.mjs): the number of bytes skipped for a
// subjectAltName is not the prover's to choose, and no read continues at the
// start of the certificate.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { CERT_POLICIES, SUBJECT_DIR_ATTRS, opaqueExtension, rfc822Name, subjectAltName, tlv } from "./lib/cert.mjs";
import { P256 } from "./lib/circom.mjs";
import { brokenConstraints } from "./lib/r1cs.mjs";
import { compileSmallCircuit } from "./lib/small-circuit.mjs";

const WINDOW = 1047;
const SPAN = 200;
const BUILD = process.env.CARD_PROOF_BUILD;

let circuit;
before(async () => {
  assert.ok(BUILD, "set CARD_PROOF_BUILD to the output of card-proof/rebuild.sh");
  circuit = await compileSmallCircuit(new URL("./circuits/holder_extensions.circom", import.meta.url).pathname, BUILD);
});

/** Inputs with `extensions` (buffers) at `offset`, in a certificate of `length` signed bytes. */
function inputs(extensions, offset, length) {
  const bytes = Buffer.concat(extensions);
  const tbs = Buffer.alloc(WINDOW, 0xee);
  for (let i = 0; i < bytes.length; i++) tbs[(offset + i) % WINDOW] = bytes[i];
  return { tbs: Array.from(tbs, String), offset: String(offset), length: String(length ?? offset + bytes.length) };
}

const email = (n) => "a".repeat(n);
const broken = (witness) => brokenConstraints(circuit.r1cs, witness);

// ---------------------------------------------------------------- a prover
// Every wire of the circuit, as a prover computes it. An honest prover
// follows the circuit's hints, and `choices` is empty. The witness generator
// stops at the first `===` that fails, so it cannot show which constraints a
// dishonest witness breaks; this can. `choices` replaces a value the circuit
// derives with one the prover prefers, and everything computed from it
// follows the replacement:
//   shift   the amount `bytes` shifts by (the circuit: offset)
//   named   whether the extension is taken for a subjectAltName
//   skip    the bytes skipped before subjectDirectoryAttributes
//   fits    the result of `offset + 200 <= 1047`
// A name the compiler merged into another has no wire of its own. The wire
// it shares is written under the other name, with the same value unless a
// choice makes the two differ: then the later write stands, and the
// constraint that ties them is among those the test finds broken.
function prove({ tbs, offset, length }, choices = {}) {
  const witness = Array(circuit.r1cs.wires).fill(null);
  witness[0] = 1n;
  const mod = (value) => ((BigInt(value) % P256) + P256) % P256;
  const set = (name, value) => {
    const wire = circuit.wires.get(name);
    if (wire !== undefined) witness[wire] = mod(value);
  };
  const bits = (name, count, value) => {
    for (let i = 0; i < count; i++) set(`${name}.out[${i}]`, (mod(value) >> BigInt(i)) & 1n);
  };
  // circomlib: LessThan(n) is one Num2Bits(n + 1) of a + 2^n - b, and its
  // output the complement of the top bit.
  const lessThan = (name, n, a, b) => {
    const sum = mod(BigInt(a) + (1n << BigInt(n)) - BigInt(b));
    bits(`${name}.n2b`, n + 1, sum);
    const out = 1n - ((sum >> BigInt(n)) & 1n);
    set(`${name}.out`, out);
    return out;
  };
  // circomlib: IsZero has the hint inv = 1 / in, or 0.
  const isZero = (name, value) => {
    set(`${name}.inv`, value === 0n ? 0n : inverse(mod(value)));
    set(`${name}.out`, value === 0n ? 1n : 0n);
    return value === 0n ? 1n : 0n;
  };
  const shift = (name, input, bitLength, amount) => {
    bits(`${name}.n2b`, bitLength, amount);
    let row = input;
    for (let j = 0; j < bitLength; j++) {
      const bit = (BigInt(amount) >> BigInt(j)) & 1n;
      row = row.map((v, i) => (bit ? row[(i + (1 << j)) % row.length] : v));
      row.forEach((v, i) => set(`${name}.tmp[${j}][${i}]`, v));
    }
    row.forEach((v, i) => set(`${name}.out[${i}]`, v));
    return row;
  };

  const bytesIn = tbs.map(BigInt);
  const at = BigInt(offset);
  bytesIn.forEach((v, i) => set(`main.tbs[${i}]`, v));
  set("main.offset", at);
  set("main.length", length);
  const out = shift("main.bytes", bytesIn, 11, choices.shift ?? at);
  lessThan("main.fits.lt", 12, at + BigInt(SPAN), WINDOW + 1);
  if (choices.fits !== undefined) set("main.fits.lt.n2b.out[12]", 1n - BigInt(choices.fits));
  const named = BigInt(choices.named ?? isZero("main.isNamed.isz", 0x11n - out[28]));
  if (choices.named !== undefined) set("main.isNamed.isz.inv", 0n);
  set("main.named", named);
  const n = out[34];
  set("main.n", n);
  bits("main.nByte", 8, n);
  lessThan("main.short", 8, n, 117);
  isZero("main.empty", n);
  const skip = BigInt(choices.skip ?? named * (13n + n));
  set("main.skip", skip);
  const rest = shift("main.rest", out.slice(22, SPAN), 8, skip);
  bits("main.signed.offRng", 13, at);
  bits("main.signed.lenRng", 13, 75n + skip);
  lessThan("main.signed.bnd.lt", 14, at + 75n + skip, BigInt(length) + 1n);
  assert.ok(!witness.includes(null), "a wire the prover did not compute");
  return { witness, read: Buffer.from(rest.slice(0, 49).map(Number)) };
}

function inverse(value) {
  let [result, base, exponent] = [1n, value, P256 - 2n];
  for (; exponent > 0n; exponent >>= 1n) {
    if (exponent & 1n) result = (result * base) % P256;
    base = (base * base) % P256;
  }
  return result;
}

const HONEST = [
  ["no subjectAltName", [CERT_POLICIES, SUBJECT_DIR_ATTRS]],
  ["an e-mail address of 1 byte", [CERT_POLICIES, subjectAltName(email(1)), SUBJECT_DIR_ATTRS]],
  ["an e-mail address of 21 bytes", [CERT_POLICIES, subjectAltName(email(21)), SUBJECT_DIR_ATTRS]],
  ["an e-mail address of 116 bytes", [CERT_POLICIES, subjectAltName(email(116)), SUBJECT_DIR_ATTRS]],
];

describe("HolderExtensions: honest witnesses", () => {
  for (const [what, extensions] of HONEST) {
    for (const offset of [400, 847]) {
      it(`${what}, at offset ${offset}: every constraint holds, and the test's prover computes the witness generator's wires`, async () => {
        const given = inputs(extensions, offset);
        const witness = await circuit.witness(given);
        assert.deepEqual(broken(witness), []);
        assert.deepEqual(prove(given).witness, witness);
      });
    }
  }

  it("the last value byte must be signed", () => {
    const extensions = [CERT_POLICIES, subjectAltName(email(21)), SUBJECT_DIR_ATTRS];
    const length = 400 + Buffer.concat(extensions).length;
    assert.equal(broken(prove(inputs(extensions, 400, length - 1)).witness).length, 1);
  });
});

describe("HolderExtensions: the skipped length is not the prover's choice", () => {
  // subjectDirectoryAttributes sits after an extension that is not a
  // subjectAltName. A prover who could choose the skip would reach it.
  const other = opaqueExtension(Buffer.alloc(8, 0xcc));
  const given = () => inputs([CERT_POLICIES, other, SUBJECT_DIR_ATTRS], 400);
  const attributes = SUBJECT_DIR_ATTRS.subarray(0, 49);

  it("an honest prover is stopped", () => {
    assert.notDeepEqual(broken(prove(given()).witness), []);
  });

  it("with the skip set to that extension's length, and everything after it computed to match, only the definition of the skip fails", () => {
    const { witness, read } = prove(given(), { skip: other.length });
    assert.deepEqual(read, attributes, "the forged read reaches subjectDirectoryAttributes");
    // The one constraint left: (13 + n) * named = skip.
    assert.equal(broken(witness).length, 1);
  });

  it("claiming that the extension is a subjectAltName does not help either", () => {
    const { witness, read } = prove(given(), { named: 1, skip: other.length });
    assert.deepEqual(read, attributes);
    assert.notDeepEqual(broken(witness), []);
  });

  it("a subjectAltName cannot be skipped by another length than its own", () => {
    const named = inputs([CERT_POLICIES, subjectAltName(email(21)), SUBJECT_DIR_ATTRS], 400);
    assert.deepEqual(broken(prove(named, { skip: 34 }).witness), []);
    for (const skip of [0, 33, 35, 129]) assert.notDeepEqual(broken(prove(named, { skip }).witness), [], `skip ${skip}`);
  });

  it("a subjectAltName cannot be passed off as absent", () => {
    // Two subjectDirectoryAttributes would be needed: one right after the
    // policies. With the name's OID there, the 49 pinned bytes cannot match.
    const named = inputs([CERT_POLICIES, subjectAltName(email(21)), SUBJECT_DIR_ATTRS], 400);
    assert.notDeepEqual(broken(prove(named, { named: 0 }).witness), []);
    assert.notDeepEqual(broken(prove(named, { named: 0, skip: 34 }).witness), []);
  });
});

describe("HolderExtensions: no read continues at the start of the certificate", () => {
  // The extensions start so late that the 200 bytes read run past the
  // window; the bytes that do not fit are at the start, where the rotation
  // finds them.
  const extensions = [CERT_POLICIES, subjectAltName(email(116)), SUBJECT_DIR_ATTRS];
  const attributes = SUBJECT_DIR_ATTRS.subarray(0, 49);
  const length = 1500;

  it("computed honestly, such a witness reads the wrapped bytes, and breaks the bound and nothing else", () => {
    const { witness, read } = prove(inputs(extensions, 900, length));
    assert.deepEqual(read, attributes);
    assert.equal(broken(witness).length, 1);
  });

  it("claiming that the read fits breaks the comparison", () => {
    assert.notDeepEqual(broken(prove(inputs(extensions, 900, length), { fits: 1 }).witness), []);
  });

  it("the bound is exact: offset 847 passes and 848 does not", () => {
    assert.deepEqual(broken(prove(inputs(extensions, 847, length)).witness), []);
    assert.equal(broken(prove(inputs(extensions, 848, length)).witness).length, 1);
  });

  it("the shift cannot be by another amount than the offset", () => {
    // The extensions are at 400; the prover is given offset 300 and shifts by
    // 400. The bits of the shift must add up to the offset: the compiler
    // writes the top bit in terms of the offset and the other bits, so it is
    // no longer a bit, and the rows that use it break.
    const given = { ...inputs(extensions, 400, length), offset: "300" };
    const { witness, read } = prove(given, { shift: 400 });
    assert.deepEqual(read, attributes);
    assert.notDeepEqual(broken(witness), []);
  });

  it("an offset beyond 11 bits cannot be shifted by its low bits", () => {
    // 2048 + 400: the shift's bits can only spell 400.
    const given = { ...inputs(extensions, 400, 3000), offset: "2448" };
    assert.notDeepEqual(broken(prove(given, { shift: 400, fits: 1 }).witness), []);
  });
});

describe("HolderExtensions: the subjectAltName is pinned", () => {
  const sda = SUBJECT_DIR_ATTRS;
  const rejected = (extension) => assert.notDeepEqual(broken(prove(inputs([CERT_POLICIES, extension, sda], 400)).witness), []);
  const cases = {
    "another OID (2.5.29.18)": Buffer.from(subjectAltName(email(21)).toString("hex").replace("0603551d11", "0603551d12"), "hex"),
    "critical": subjectAltName(email(21), { critical: true }),
    "two names": subjectAltName(null, { names: Buffer.concat([rfc822Name(email(10)), rfc822Name(email(9))]) }),
    "a dNSName": subjectAltName(null, { names: Buffer.concat([Buffer.from([0x82, 21]), Buffer.alloc(21, 0x61)]) }),
    "an empty address": subjectAltName(email(0)),
    "an address of 117 bytes": subjectAltName(email(117)),
    "an address of 117 bytes, with the lengths in two bytes": subjectAltNameLong(117),
  };
  for (const [what, extension] of Object.entries(cases)) {
    it(`${what}: rejected`, () => rejected(extension));
  }

  // Each of the four lengths, one off in either direction, with the bytes
  // after the extension unchanged.
  for (const [layer, at] of [["Extension", 1], ["OCTET STRING", 8], ["GeneralNames", 10], ["rfc822Name", 12]]) {
    for (const delta of [-1, 1]) {
      it(`the ${layer} length ${delta > 0 ? "one more" : "one less"}: rejected`, () => {
        const extension = Buffer.from(subjectAltName(email(21)));
        extension[at] += delta;
        rejected(extension);
      });
    }
  }

  // Each of the 13 bytes before the address, with one bit changed and the rest
  // of the extension as issued.
  for (let at = 0; at < 13; at++) {
    it(`byte ${at} of the 13 before the address changed: rejected`, () => {
      const extension = Buffer.from(subjectAltName(email(21)));
      extension[at] ^= 0x40;
      rejected(extension);
    });
  }

  // DER writes a length of 128 or more in two bytes, so the cases above with
  // 117 bytes do not have the OID where a subjectAltName has it, and are
  // compared with subjectDirectoryAttributes. Here every length takes one
  // byte, as the circuit's 13 bytes do: 30 80 06 03 55 1d 11 04 79 30 77 81 75.
  // The range check is the constraint an empty address breaks, and it alone.
  const rangeCheck = () => {
    const only = broken(prove(inputs([CERT_POLICIES, oneByteLengths(0), sda], 400)).witness);
    assert.equal(only.length, 1);
    return only[0];
  };
  it("an address of 116 bytes with every length in one byte passes, and one of 117 breaks the range check", () => {
    assert.deepEqual(broken(prove(inputs([CERT_POLICIES, oneByteLengths(116), sda], 400)).witness), []);
    // 117 bytes also push the last byte of subjectDirectoryAttributes out of the 200 read.
    const at117 = broken(prove(inputs([CERT_POLICIES, oneByteLengths(117), sda], 400)).witness);
    assert.ok(at117.includes(rangeCheck()));
    assert.equal(at117.length, 2);
  });
  for (const n of [244, 245]) {
    it(`an address of ${n} bytes with every length in one byte breaks the range check`, () => {
      assert.ok(broken(prove(inputs([CERT_POLICIES, oneByteLengths(n), sda], 400)).witness).includes(rangeCheck()));
    });
  }

  it("the address itself is not constrained", () => {
    for (const fill of [0x00, 0x11, 0x30, 0xff]) {
      const extension = Buffer.from(subjectAltName(email(21)));
      extension.fill(fill, 13);
      assert.deepEqual(broken(prove(inputs([CERT_POLICIES, extension, sda], 400)).witness), []);
    }
  });
});

/** A subjectAltName of an n-byte address with each of its four lengths in one byte, whatever n is: the low byte of each. */
function oneByteLengths(n) {
  const head = [0x30, n + 11, 0x06, 0x03, 0x55, 0x1d, 0x11, 0x04, n + 4, 0x30, n + 2, 0x81, n].map((byte) => byte & 0xff);
  return Buffer.concat([Buffer.from(head), Buffer.from(email(n))]);
}

/** A subjectAltName whose Extension and OCTET STRING lengths take two bytes (`81 xx`). */
function subjectAltNameLong(n) {
  const names = tlv(0x30, rfc822Name(email(n)));
  const octets = Buffer.concat([Buffer.from([0x04, 0x81, names.length]), names]);
  const content = Buffer.concat([Buffer.from("0603551d11", "hex"), octets]);
  return Buffer.concat([Buffer.from([0x30, 0x81, content.length]), content]);
}
