// Checks a witness against a circuit's constraints directly, without the
// witness generator. The generator stops at the first `===` it evaluates, so
// it can only say what an honest prover computes. A prover is free to put any
// value on any wire; only the constraints in the .r1cs file bind it. Tests
// change wires of a valid witness and ask which constraint, if any, fails.
//
// File formats: https://github.com/iden3/r1csfile/blob/master/doc/r1cs_bin_format.md
// and the .wtns layout the circom witness generator writes.

function sections(bytes, magic) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (Buffer.from(bytes.subarray(0, 4)).toString("latin1") !== magic) throw new Error(`not a ${magic} file`);
  const found = new Map();
  let at = 12;
  for (let i = 0; i < view.getUint32(8, true); i++) {
    const type = view.getUint32(at, true);
    const size = Number(view.getBigUint64(at + 4, true));
    found.set(type, bytes.subarray(at + 12, at + 12 + size));
    at += 12 + size;
  }
  return found;
}

function field(bytes, at, size) {
  let value = 0n;
  for (let i = size - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[at + i]);
  return value;
}

/** { prime, wires, constraints: [[a, b, c]] }, each of a, b, c a list of [wire, coefficient]. */
export function readR1cs(bytes) {
  const found = sections(bytes, "r1cs");
  const header = found.get(1);
  const head = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const size = head.getUint32(0, true);
  const prime = field(header, 4, size);
  const wires = head.getUint32(4 + size, true);
  const count = head.getUint32(4 + size + 24, true);
  const body = found.get(2);
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const constraints = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const row = [];
    for (let part = 0; part < 3; part++) {
      const terms = view.getUint32(at, true);
      at += 4;
      const combination = [];
      for (let t = 0; t < terms; t++) {
        combination.push([view.getUint32(at, true), field(body, at + 4, size)]);
        at += 4 + size;
      }
      row.push(combination);
    }
    constraints.push(row);
  }
  if (at !== body.length) throw new Error("r1cs: constraint section length");
  return { prime, wires, constraints };
}

/** The wire values of a .wtns file, wire 0 (the constant 1) first. */
export function readWitness(bytes) {
  const found = sections(bytes, "wtns");
  const header = found.get(1);
  const size = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0, true);
  const body = found.get(2);
  const values = [];
  for (let at = 0; at < body.length; at += size) values.push(field(body, at, size));
  return values;
}

/** Indexes of the constraints `witness` breaks; empty if it satisfies them all. */
export function brokenConstraints({ prime, wires, constraints }, witness) {
  if (witness.length !== wires) throw new Error(`witness of ${witness.length} wires, circuit of ${wires}`);
  if (witness[0] !== 1n) throw new Error("wire 0 is not 1");
  const value = (combination) => combination.reduce((sum, [wire, c]) => (sum + c * witness[wire]) % prime, 0n);
  const broken = [];
  constraints.forEach(([a, b, c], i) => {
    if ((value(a) * value(b) - value(c)) % prime !== 0n) broken.push(i);
  });
  return broken;
}

/**
 * Wire numbers by signal name, from the .sym file circom writes with --sym:
 * lines of `label,wire,component,name`. A signal the optimizer removed has
 * wire -1 and is left out.
 */
export function readSymbols(text) {
  const wires = new Map();
  for (const line of text.split("\n")) {
    if (!line) continue;
    const [, wire, , name] = line.split(",");
    if (wire !== "-1") wires.set(name, Number(wire));
  }
  return wires;
}
