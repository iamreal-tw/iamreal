// Turns a generated case into a whole card proof, runs it on the frozen Noir
// card proof and on the circom card proof, and compares both verdicts with
// the reference and with each other, and Noir's outputs with the values
// computed outside the circuits.
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BN254, cardCircomAvailable, circomCardInputs, P256, pack31, poseidon7, runCardCircom, serialAt } from "../../tests/lib/circom.mjs";
import { executeNoir, ExecutorError, loadNoir } from "../../tests/lib/run.mjs";
import { bigToBytes, chunked, CIRCUITS, limbs, NOIR, rngFor, signStd } from "./common.mjs";
import { genChain, genMessage, manualSpki, nonCanonical } from "./gen.mjs";
import { is2048, isCodeKind, isScopeKind, MAX_TBS_LEN, rsaVerify, walk } from "./oracle.mjs";
import { buildProof, smtExpect } from "./smt.mjs";

const require = createRequire(join(CIRCUITS, "package.json"));
const { BarretenbergSync } = await import(pathToFileURL(require.resolve("@aztec-foundation/bb.js")).href);


// ---------------------------------------------------------------- runners
export class Runners {
  constructor({ noirTarget = join(NOIR, "target"), circom = true } = {}) {
    this.noirTarget = noirTarget;
    this.noir = new Map();
    this.useCircom = circom;
  }
  async init() {
    const bb = await BarretenbergSync.initSingleton();
    const toB = (x) => Buffer.from(x.toString(16).padStart(64, "0"), "hex");
    const h = (xs) => BigInt("0x" + Buffer.from(bb.poseidon2Hash({ inputs: xs.map(toB) }).hash).toString("hex"));
    this.p2 = { hash2: (a, b) => h([a, b]), hash3: (a, b, c) => h([a, b, c]), prime: BN254 };
    this.p7 = { ...poseidon7, prime: P256 };
    if (this.useCircom && !(cardCircomAvailable(2048) && cardCircomAvailable(4096))) {
      throw new Error("no circom witness generators: set CARD_PROOF_BUILD (README.md), or run with --no-circom");
    }
  }
  // Each returns { verdict: "accept" | "reject" | "error", error }: "error" is
  // the executor's (tests/lib/run.mjs), not a verdict of the circuit.
  async runNoir(name, inputs) {
    if (!this.noir.has(name)) this.noir.set(name, loadNoir(join(this.noirTarget, `${name}.json`)));
    return settle(() => executeNoir(this.noir.get(name), inputs));
  }
  async runCircom(bits, inputs) {
    return settle(() => runCardCircom(bits, inputs));
  }
}

async function settle(run) {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ExecutorError) return { verdict: "error", error: e.message };
    throw e;
  }
}

// ---------------------------------------------------------------- helpers
const hex = (x) => "0x" + x.toString(16);
const redc = (n, bits) => (1n << BigInt(2 * bits + 6)) / n;
const fits = (x, bits) => x >= 0n && x < 1n << BigInt(bits);

function sigLimbs(sig, bits, count, mut) {
  let L = limbs(sig, bits, count);
  const top = sig >> BigInt(bits * count);
  if (top > 0n) L[count - 1] += top << BigInt(bits); // keep the integer, overflow the top limb
  if (mut) {
    const i = Math.min(mut.i, count - 2);
    L = nonCanonical(L, bits, i, mut.m) ?? nonCanonical(L, bits, (i + 1) % (count - 1), mut.m) ?? L;
  }
  return L;
}

/** Revocation list for a case: random serials, neighbours of the case's serial, maybe the serial. */
function revokedList(c, serial) {
  const r = rngFor(c.seed, c.index, "smt");
  const plan = c.smtPlan;
  const out = [];
  const n = plan.kind === "neighbours" ? r.int(2, 8) : r.int(0, 6);
  for (let i = 0; i < n; i++) {
    if (plan.kind === "neighbours" || r.bool(0.3)) {
      const k = r.weighted([[3, () => r.int(1, 20)], [2, () => r.int(100, 127)], [1, () => 128]])();
      const lowMask = (1n << BigInt(k)) - 1n;
      let v = (serial & lowMask) | (r.big(160) & ~lowMask);
      if (k < 160) v ^= 1n << BigInt(k);
      out.push(v & ((1n << 160n) - 1n));
    } else out.push(r.big(r.int(8, 160)));
  }
  if (plan.listedSerial) out.splice(r.int(0, out.length), 0, serial);
  // circomlib's tree cannot hold two keys equal in their low 128 bits.
  const low = new Set();
  const lst = [];
  if (plan.listedSerial) low.add(serial & ((1n << 128n) - 1n));
  for (const v of out) {
    if (v === serial && plan.listedSerial) { lst.push(v); continue; }
    const l = v & ((1n << 128n) - 1n);
    if (v === 0n || low.has(l) || v === serial) continue;
    low.add(l);
    lst.push(v);
  }
  return lst;
}

function noirSmt(p) {
  return { smt_root: hex(p.root), smt_siblings: p.siblings.map(hex), smt_old_key: hex(p.oldKey), smt_old_value: hex(p.oldValue), smt_is_old0: p.isOld0 };
}
// ---------------------------------------------------------------- chain
/**
 * Everything a certificate case needs on both sides: the Noir certificate
 * inputs, the circom side's revocation proof (the same plan over Poseidon
 * x^7), and the reference verdict. `tbsBytes` is the 1536-byte array both
 * circuits get, `tbsLen` the length the Noir circuit is told; `signed` is
 * what that length covers.
 */
export function prepareChain(rn, c, pool, { tbsBytes, tbsLen, issuerRedcOverride } = {}) {
  const K = c.bits === 2048 ? 18 : 35;
  const signed = tbsBytes ? Buffer.from(tbsBytes.subarray(0, tbsLen)) : c.tbs;
  const serial = serialAt(signed);
  c.smtPlan.revoked = revokedList(c, serial);
  const proofN = buildProof(rn.p2, serial, c.smtPlan);
  const smtCircom = buildProof(rn.p7, serial, c.smtPlan);
  const honest = buildProof(rn.p2, serial, { ...c.smtPlan, mut: "none", revoked: c.smtPlan.revoked.filter((k) => k !== serial) });
  const smtOk = smtExpect(serial, c.smtPlan, honest);

  const ref = walk(signed, c.now);
  const sigCanon = !c.sigLimbsMut;
  const sigOk = rsaVerify(c.issuerModulus, c.signature, signed);
  const certOk = ref.ok && sigOk && smtOk && sigCanon;
  const reason = !ref.ok ? `walk: ${ref.reason}` : !sigOk ? "issuer signature" : !sigCanon ? "non-canonical signature limbs" : !smtOk ? "revocation" : "ok";

  let noir = null;
  if (signed.length <= MAX_TBS_LEN || tbsBytes) {
    let arr = tbsBytes;
    if (!arr) {
      arr = Buffer.alloc(MAX_TBS_LEN);
      if (c.tbs.length <= MAX_TBS_LEN) c.tbs.copy(arr);
      if (c.garbage) {
        const g = rngFor(c.seed, c.index, "garbage").bytes(MAX_TBS_LEN);
        g.copy(arr, c.tbs.length, c.tbs.length);
      }
    }
    const sigL = sigLimbs(c.signature, 120, K, c.sigLimbsMut);
    noir = {
      tbs: Array.from(arr),
      tbs_len: tbsLen ?? c.tbs.length,
      issuer_modulus: limbs(c.issuerModulus, 120, K).map(hex),
      issuer_redc: (issuerRedcOverride ?? limbs(redc(c.issuerModulus, c.bits), 120, K)).map(hex),
      issuer_signature: sigL.map(hex),
      ...noirSmt(proofN),
      current_time: hex(c.now),
    };
  }
  return { noir, smtCircom, ref, certOk, reason, serial, signed, smtOk };
}

/** The card's two messages and signatures for a certificate case. */
function cardParts(c, pool, ref, r) {
  const keyUsable = c.subjectKey && ["user2048", "user2047"].includes(c.subjectKey.group);
  const key = keyUsable ? pool[c.subjectKey.group][c.subjectKey.idx] : pool.user2048[0];
  const scope = genMessage(r, "scope");
  const code = genMessage(r, "code");
  const readModulus = ref.ok ? BigInt("0x" + ref.modulus.toString("hex")) : key.modulus;
  return { key, scope, code, scopeSig: signStd(key, scope), codeSig: signStd(key, code), readModulus };
}

function cardInputs(chainNoir, parts, over = {}) {
  const m = parts.readModulus;
  return {
    ...chainNoir,
    card_redc: (over.cardRedc ?? limbs(redc(m, 2048), 120, 18)).map(hex),
    scope: Array.from(over.scope ?? parts.scope),
    scope_signature: (over.scopeSigLimbs ?? sigLimbs(over.scopeSig ?? parts.scopeSig, 120, 18)).map(hex),
    declaration_code: Array.from(over.code ?? parts.code),
    declaration_code_signature: (over.codeSigLimbs ?? sigLimbs(over.codeSig ?? parts.codeSig, 120, 18)).map(hex),
  };
}

function cardExpect(certOk, m, scope, scopeSig, code, codeSig, canon = true) {
  const checks = [
    [certOk, "certificate"], [is2048(m), "card key not 2048 bits"], [isScopeKind(scope[0]), "scope kind"],
    [rsaVerify(m, scopeSig, scope), "scope signature"], [isCodeKind(code[0]), "code kind"],
    [rsaVerify(m, codeSig, code), "code signature"], [canon, "non-canonical signature limbs"],
  ];
  const bad = checks.find(([ok]) => !ok);
  return { ok: !bad, reason: bad ? bad[1] : "ok" };
}

// ---------------------------------------------------------------- one card proof per case
/**
 * The card proof a case is turned into: the Noir inputs, what the circom
 * side needs besides (serial, revocation proof; null when the case cannot be
 * put to circom), the reference verdict, and what Noir must output.
 * `noirOnly`: a run on Noir alone, for an input circom does not have.
 */
async function cardOfChain(rn, c, pool) {
  const p = prepareChain(rn, c, pool);
  if (!p.noir) return { why: "TBS longer than the buffer: no card proof" };
  const parts = cardParts(c, pool, p.ref, rngFor(c.seed, c.index, "card"));
  const ce = cardExpect(p.certOk, parts.readModulus, parts.scope, parts.scopeSig, parts.code, parts.codeSig);
  return {
    bits: c.bits, noir: cardInputs(p.noir, parts), circom: { serial: p.serial, smt: p.smtCircom },
    ok: ce.ok, why: `${ce.reason}; cert: ${p.reason}`, out: [parts.scope, parts.scopeSig, parts.code], serial: p.serial,
  };
}

async function cardOfSig(rn, c, pool) {
  const canon = !c.sigLimbsMut;
  // Only a 31-byte message, under a key that fits the 256 modulus bytes of
  // a certificate, can be part of a card proof.
  if (c.message.length !== 31 || !fits(c.modulus, 2048)) return { why: "not expressible: message length or key size" };
  const L = sigLimbs(c.signature, 120, 18, c.sigLimbsMut);
  const chain = genChain(rngFor(c.seed, c.index, "chain"), pool, "none", { spki: manualSpki(bigToBytes(c.modulus, 256)), subjectKey: c.keyRef });
  const pc = prepareChain(rn, chain, pool);
  if (!pc.noir) return { why: "not expressible: certificate longer than the buffer" };
  const key = pool[c.keyRef.group][c.keyRef.idx];
  const other = genMessage(rngFor(c.seed, c.index, "other"), c.position === "scope" ? "code" : "scope");
  const otherSig = signStd(key, other);
  const over = c.position === "scope"
    ? { scope: c.message, scopeSigLimbs: L, code: other, codeSig: otherSig }
    : { scope: other, scopeSig: otherSig, code: c.message, codeSigLimbs: L };
  const sc = c.position === "scope" ? [c.message, c.signature, other, otherSig] : [other, otherSig, c.message, c.signature];
  const ce = cardExpect(pc.certOk, c.modulus, sc[0], sc[1], sc[2], sc[3], canon);
  return {
    bits: chain.bits, noir: cardInputs(pc.noir, { readModulus: c.modulus }, over), circom: { serial: pc.serial, smt: pc.smtCircom },
    ok: ce.ok, why: `${ce.reason}; cert: ${pc.reason}`, out: [sc[0], sc[1], sc[2]], serial: pc.serial,
  };
}

async function cardOfCard(rn, c, pool) {
  const ch = c.chain;
  const r = rngFor(c.seed, c.index, "cardmut");
  let tbsBytes = null, tbsLen = null, issuerRedcOverride = null;
  // The Noir circuit is told the signed length (tbs_len); the circom circuit
  // reads it from the DER header. Lying about tbs_len has no circom input.
  const circomExpressible = c.mutation !== "tbs-len-short" && c.mutation !== "tbs-len-long";
  if (c.mutation === "tbs-len-short" || c.mutation === "tbs-len-long" || c.mutation === "garbage-after-len") {
    tbsBytes = Buffer.alloc(MAX_TBS_LEN);
    if (ch.tbs.length <= MAX_TBS_LEN) ch.tbs.copy(tbsBytes);
    const g = r.bytes(MAX_TBS_LEN);
    g.copy(tbsBytes, Math.min(ch.tbs.length, MAX_TBS_LEN), Math.min(ch.tbs.length, MAX_TBS_LEN));
    tbsLen = Math.min(ch.tbs.length, MAX_TBS_LEN);
    if (c.mutation === "tbs-len-short") tbsLen = Math.max(0, tbsLen - r.int(1, 200));
    if (c.mutation === "tbs-len-long") tbsLen = Math.min(MAX_TBS_LEN, tbsLen + r.int(1, 20));
  }
  if (c.mutation === "truncate-keep-tail" && ch.tbs.length <= MAX_TBS_LEN) {
    // A prover who truncates the signed TBS but leaves the original bytes after
    // tbs_len in the array: the CA signs the truncated, length-fixed prefix.
    const w0 = walk(ch.tbs, ch.now);
    const end = w0.at.end ?? ch.tbs.length;
    const cut = r.bool(0.7) ? r.int(Math.max(4, end - 8), end - 1) : r.int(4, ch.tbs.length - 1);
    const signed = Buffer.from(ch.tbs.subarray(0, cut));
    signed.writeUInt16BE(cut - 4, 2);
    tbsBytes = Buffer.alloc(MAX_TBS_LEN);
    ch.tbs.copy(tbsBytes);
    signed.copy(tbsBytes);
    tbsLen = cut;
    ch.signature = signStd(pool[ch.caRef.group][ch.caRef.idx], signed);
  }
  if (c.mutation === "issuer-redc") issuerRedcOverride = limbs(r.big(ch.bits + 6), 120, ch.bits === 2048 ? 18 : 35);
  const p = prepareChain(rn, ch, pool, { tbsBytes, tbsLen, issuerRedcOverride });
  if (!p.noir) return { why: "not expressible" };
  const parts = cardParts(ch, pool, p.ref, rngFor(c.seed, c.index, "card"));
  const key = parts.key;
  let { scope, code, scopeSig, codeSig } = parts;
  const over = {};
  let canon = true;
  switch (c.mutation) {
    case "swap-sigs": [scopeSig, codeSig] = [codeSig, scopeSig]; break;
    case "same-message": code = scope; codeSig = scopeSig; break;
    case "scope-noncanon": over.scopeSigLimbs = sigLimbs(scopeSig, 120, 18, { i: r.int(0, 16), m: 1n }); canon = false; break;
    case "other-key-sigs": { const k2 = pool.user2048[(pool.user2048.indexOf(key) + 1) % pool.user2048.length]; scopeSig = signStd(k2, scope); codeSig = signStd(k2, code); break; }
    case "card-redc": over.cardRedc = limbs(r.big(2054), 120, 18); break;
    case "scope-plus-n": scopeSig += parts.readModulus; break;
    case "code-other-challenge": code = genMessage(r, "code"); break;
    case "kind-swap": [scope, code, scopeSig, codeSig] = [code, scope, codeSig, scopeSig]; break;
    case "scope-uppercase": {
      scope = Buffer.from(scope);
      scope[0] = 0x41 + r.int(0, 25); // `S` (1 in 26) is a scope string: those must be accepted
      scopeSig = signStd(key, scope);
      break;
    }
  }
  Object.assign(over, { scope, code, scopeSig, codeSig });
  const ce = cardExpect(p.certOk, parts.readModulus, scope, scopeSig, code, codeSig, canon);
  const noir = cardInputs(p.noir, parts, over);
  // redc is an input of the Noir circuit alone: it only feeds the Noir
  // library's unconstrained computation, and circom has none. A case that
  // changes it runs on Noir as generated (any verdict when the rest is
  // valid), and is compared with circom on the same inputs with the right
  // redc.
  const redcCase = c.mutation === "card-redc" || c.mutation === "issuer-redc";
  const K = ch.bits === 2048 ? 18 : 35;
  return {
    bits: ch.bits, circom: circomExpressible ? { serial: p.serial, smt: p.smtCircom } : null,
    noir: redcCase
      ? { ...noir, issuer_redc: limbs(redc(ch.issuerModulus, ch.bits), 120, K).map(hex), card_redc: limbs(redc(parts.readModulus, 2048), 120, 18).map(hex) }
      : noir,
    noirOnly: redcCase ? { inputs: noir, expected: ce.ok ? "any" : "reject", what: "redc as generated" } : null,
    ok: ce.ok, why: `${ce.reason}; cert: ${p.reason}`, out: [scope, scopeSig, code], serial: p.serial,
  };
}

// ---------------------------------------------------------------- run one case
// One accepted case in SCOPED_ID_CONTROL is run on circom again with another
// scoped ID in the v2 range: it must be rejected, or circom would not be
// checking the public scoped ID against the scope signature.
const SCOPED_ID_CONTROL = 8;

/**
 * Runs `c` and returns { rows, issues, inputs, ref, pairCompared, compared }.
 * A row per run: circuit, expected, verdict ("accept", "reject", or "error"
 * for an executor error), layer, error. An issue is any verdict that
 * differs from the reference or from the other circuit's, any executor
 * error, or any Noir output that differs from the value computed outside
 * the circuits. `pairCompared`: both circuits gave a verdict on the same
 * inputs. `compared`: that, and every other run of the case (Noir alone
 * with a generated redc, circom with another scoped ID) gave one too.
 */
export async function runCase(rn, c, pool) {
  const rows = [];
  const issues = [];
  const inputs = {};
  const add = (circuit, expected, res, why) => {
    rows.push({ circuit, expected, verdict: res?.verdict ?? "n/a", layer: res?.layer, error: res?.error, why });
    if (res?.verdict === "error") issues.push(`${circuit}: executor error ${res.error}`);
    else if (res && expected !== "any" && res.verdict !== expected) issues.push(`${circuit}: expected ${expected} (${why}), got ${res.verdict}${res.error ? ` [${res.error}]` : ""}`);
  };

  const card = await (c.family === "chain" ? cardOfChain : c.family === "sig" ? cardOfSig : cardOfCard)(rn, c, pool);
  if (!card.noir) return { rows, issues, inputs, ref: { reason: card.why }, pairCompared: false, compared: false };
  const expected = card.ok ? "accept" : "reject";
  const name = `card_proof_rs${card.bits}`;

  if (card.noirOnly) {
    const label = `${name} (${card.noirOnly.what})`;
    inputs[label] = card.noirOnly.inputs;
    add(label, card.noirOnly.expected, await rn.runNoir(name, card.noirOnly.inputs), card.why);
  }
  inputs[name] = card.noir;
  const resNoir = await rn.runNoir(name, card.noir);
  add(name, expected, resNoir, card.why);
  if (resNoir.verdict === "accept") checkCardOutputs(rn, resNoir, ...card.out, issues, name);

  let resCircom = null;
  if (rn.useCircom && card.circom) {
    const circomName = `circom ${name}`;
    inputs[circomName] = circomCardInputs(card.noir, card.circom);
    resCircom = await rn.runCircom(card.bits, inputs[circomName]);
    add(circomName, expected, resCircom, card.why);
    if (resCircom.verdict === "accept" && c.index % SCOPED_ID_CONTROL === 0) {
      const label = `circom ${name} (another scoped ID)`;
      const nullifier = BigInt(inputs[circomName].nullifier);
      inputs[label] = { ...inputs[circomName], nullifier: ((nullifier + 1n) % (1n << 248n)).toString() };
      add(label, "reject", await rn.runCircom(card.bits, inputs[label]), "the scoped ID of another signature");
    }
  } else if (rn.useCircom) {
    rows.push({ circuit: "circom", expected, verdict: "n/a", why: "no circom input: tbs_len" });
  }
  const judged = (v) => v === "accept" || v === "reject";
  const pairCompared = resCircom !== null && judged(resNoir.verdict) && judged(resCircom.verdict);
  if (pairCompared && resNoir.verdict !== resCircom.verdict) {
    issues.push(`Noir and circom disagree: ${resNoir.verdict} vs ${resCircom.verdict}`);
  }
  const compared = pairCompared && rows.every((r) => r.verdict === "n/a" || judged(r.verdict));
  return { rows, issues, inputs, ref: { reason: card.why, serial: String(card.serial) }, pairCompared, compared };
}

/** Noir returns its scoped ID (Poseidon2 over BN254) and the two packed messages. */
function checkCardOutputs(rn, res, scope, scopeSig, code, issues, name) {
  const rv = res.returnValue;
  if (BigInt(rv.nullifier) !== chunked(rn.p2, limbs(scopeSig, 120, 18))) issues.push(`${name}: nullifier is not the hash of the canonical scope signature`);
  if (BigInt(rv.scope_packed) !== pack31(scope)) issues.push(`${name}: scope_packed`);
  if (BigInt(rv.declaration_code_packed) !== pack31(code)) issues.push(`${name}: declaration_code_packed`);
}
