// Input assembly, protocol hashes, and the witness generator of the circom
// card proof. Test data generators also use the input assembly.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { ExecutorError, firstLine, ROOT } from "./run.mjs";

/** The circom circuit's field: Tom-256's scalar field, P-256's base field. */
export const P256 = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;

// ---------------------------------------------------------------- Poseidon x^7
// spec/revocation-tree.md: 8 full rounds (4 + 4) and 46 partial rounds; the
// parameter files hold 54 * t round constants, then the t * t matrix by rows.
const FULL_HALF = 4;
const ROUNDS = 54;

const mod = (x) => ((x % P256) + P256) % P256;
const pow7 = (x) => {
  const x2 = (x * x) % P256;
  const x4 = (x2 * x2) % P256;
  return (((x4 * x2) % P256) * x) % P256;
};

function parameters(t, file) {
  const words = readFileSync(file, "utf8").trim().split("\n").map((w) => BigInt("0x" + w));
  if (words.length !== ROUNDS * t + t * t) throw new Error(`${file}: ${words.length} words`);
  return { constants: words.slice(0, ROUNDS * t), matrix: words.slice(ROUNDS * t) };
}

const PARAMETERS = {
  3: parameters(3, join(ROOT, "..", "spec", "vectors", "poseidon7-t3.txt")),
  4: parameters(4, join(ROOT, "..", "spec", "vectors", "poseidon7-t4.txt")),
};

/** The whole permutation of width t = 3 or 4. */
export function poseidon7Permute(state) {
  const t = state.length;
  const { constants, matrix } = PARAMETERS[t];
  let s = state.map(mod);
  for (let r = 0; r < ROUNDS; r++) {
    const full = r < FULL_HALF || r >= ROUNDS - FULL_HALF;
    const x = s.map((v, j) => {
      const a = mod(v + constants[r * t + j]);
      return full || j === 0 ? pow7(a) : a;
    });
    s = Array.from({ length: t }, (_, i) => x.reduce((acc, v, j) => (acc + matrix[i * t + j] * v) % P256, 0n));
  }
  return s;
}

/** H2 and H3 of the revocation tree: capacity 0, output the first element. */
export const poseidon7 = {
  hash2: (a, b) => poseidon7Permute([0n, a, b])[0],
  hash3: (a, b, c) => poseidon7Permute([0n, a, b, c])[0],
};

// ---------------------------------------------------------------- scoped ID
const SCOPED_ID_TAG = Buffer.from("iamreal/scoped-id/v2\0", "ascii");

/**
 * spec/scoped-id.md: SHA-256 of the tag and the scope signature as 256
 * big-endian bytes; the first 31 bytes as an integer. A signature that does
 * not fit 256 bytes has no scoped ID (the circuit rejects its limbs anyway):
 * null.
 */
export function scopedIdV2(signature) {
  if (signature < 0n || signature >= 1n << 2048n) return null;
  const bytes = Buffer.from(signature.toString(16).padStart(512, "0"), "hex");
  const digest = createHash("sha256").update(SCOPED_ID_TAG).update(bytes).digest();
  return BigInt("0x" + digest.subarray(0, 31).toString("hex"));
}

// ---------------------------------------------------------------- inputs
const big = (x) => BigInt(x);
const fromLimbs = (limbs, bits) => limbs.reduce((acc, l, i) => acc + (big(l) << BigInt(bits * i)), 0n);
/** 31 message bytes, little-endian: the circuits' packed public value. */
export const pack31 = (bytes) => bytes.reduce((acc, b, i) => acc + (BigInt(b) << BigInt(8 * i)), 0n);

/**
 * The serial number an honest prover gives the circom circuit: the INTEGER
 * after the v3 version block, where the circuit reads it (offset 9, at most
 * 20 bytes). 0 when the TBS has none there; the circuit then rejects.
 */
export function serialAt(tbs) {
  const length = tbs[10];
  if (tbs[9] !== 0x02 || !(length >= 1 && length <= 20) || tbs.length < 11 + length) return 0n;
  return BigInt("0x" + Buffer.from(tbs.subarray(11, 11 + length)).toString("hex"));
}

/**
 * The circom card proof's inputs for the same card as the Noir card proof's
 * inputs `noir`. The certificate bytes, the limbs of every modulus and
 * signature, the two messages and the time are the same. What the Noir
 * circuit has and the circom circuit has not (`tbs_len`, the two `redc`) is
 * dropped: circom reads the signed length from the DER header. What only
 * circom has is computed as an honest prover would: the serial number (or
 * `serial`), the scoped ID from the scope signature's limbs, and the
 * revocation proof `smt` over the Poseidon x^7 tree (default: the empty
 * tree, the same on both sides).
 */
export function circomCardInputs(noir, { serial, smt } = {}) {
  const tbs = Buffer.from(noir.tbs);
  const decimal = (xs) => xs.map((x) => big(x).toString());
  const scopeSignature = fromLimbs(noir.scope_signature, 120);
  const inputs = {
    issuer_modulus: decimal(noir.issuer_modulus),
    smt_root: big(smt ? smt.root : noir.smt_root).toString(),
    current_time: big(noir.current_time).toString(),
    nullifier: (scopedIdV2(scopeSignature) ?? 0n).toString(),
    scope_packed: pack31(noir.scope).toString(),
    declaration_code_packed: pack31(noir.declaration_code).toString(),
    tbs: Array.from(tbs).map(String),
    serial: (serial ?? serialAt(tbs.subarray(0, noir.tbs_len))).toString(),
    issuer_signature: decimal(noir.issuer_signature),
    smt_siblings: decimal(smt ? smt.siblings : noir.smt_siblings),
    smt_old_key: big(smt ? smt.oldKey : noir.smt_old_key).toString(),
    smt_old_value: big(smt ? smt.oldValue : noir.smt_old_value).toString(),
    smt_is_old0: (smt ? smt.isOld0 : noir.smt_is_old0) ? "1" : "0",
    scope_signature: decimal(noir.scope_signature),
    declaration_code_signature: decimal(noir.declaration_code_signature),
  };
  return inputs;
}

// ---------------------------------------------------------------- runner
// The witness generators card-proof/rebuild.sh writes to <out>/2048/ and
// <out>/4096/. CARD_PROOF_BUILD names <out>.
const BUILD = process.env.CARD_PROOF_BUILD;
const require = createRequire(import.meta.url);
/** The loaded witness generators, by bits. Tests may put a stand-in in it. */
export const circomCalculators = new Map();

const dirOf = (bits) => resolve(BUILD ?? "", String(bits), `card_proof_rs${bits}_js`);

export function cardCircomAvailable(bits = 2048) {
  return Boolean(BUILD) && existsSync(join(dirOf(bits), `card_proof_rs${bits}.wasm`))
    && existsSync(join(dirOf(bits), "witness_calculator.js"));
}

// What the witness generator throws when an `===` or an `assert` fails, and
// when the inputs do not fit the circuit's input signals (the ABI). It wraps
// errors thrown while it sets the inputs in another Error, hence `Error: `.
const CIRCOM_CONSTRAINT = /^(Error: )?Assert Failed\./;
const CIRCOM_ABI = /^(Error: )?(Signal .* not found|Not enough values for input signal|Too many values for input signal|Not all inputs have been set|Input signal array access exceeds the size)/;

/** Reject (by a constraint or the ABI) or executor error, for a message of the witness generator. */
export function classifyCircomError(message) {
  if (CIRCOM_CONSTRAINT.test(message)) return { verdict: "reject", layer: "constraint" };
  if (CIRCOM_ABI.test(message)) return { verdict: "reject", layer: "abi" };
  return { verdict: "error" };
}

/**
 * Runs the witness generator of `card_proof_rs<bits>` (every `===` of the
 * circuit is checked as it goes). Returns { ok: true, verdict: "accept" } or
 * { ok: false, verdict: "reject", layer: "abi" | "constraint", error };
 * throws an ExecutorError (tests/lib/run.mjs) otherwise, such as the wasm's
 * `memory access out of bounds`. After one, the next run loads the
 * generator again.
 */
export async function runCardCircom(bits, inputs) {
  if (!circomCalculators.has(bits)) circomCalculators.set(bits, await loadCardCircom(dirOf(bits), bits));
  try {
    return await verdictOf(circomCalculators.get(bits), inputs);
  } catch (error) {
    circomCalculators.delete(bits);
    throw error;
  }
}

/** The witness generator of `card_proof_rs<bits>` in `dir`, a `card_proof_rs<bits>_js` directory. */
export async function loadCardCircom(dir, bits) {
  const builder = require(join(dir, "witness_calculator.js"));
  return builder(readFileSync(join(dir, `card_proof_rs${bits}.wasm`)));
}

/** The verdict of the witness generator `calculator` on `inputs`, as `runCardCircom` gives it. */
export async function verdictOf(calculator, inputs) {
  try {
    await calculator.calculateWTNSBin(inputs, true);
    return { ok: true, verdict: "accept" };
  } catch (error) {
    const message = firstLine(error);
    const c = classifyCircomError(message);
    if (c.verdict === "reject") return { ok: false, ...c, error: message };
    throw new ExecutorError(`circom witness generator: ${message}`, { cause: error });
  }
}
