// Browser-only contract checks for the real tree workers and WASI reactor.
import poseidon from "../../../spec/vectors/poseidon7.json" with { type: "json" };
import crls from "../../../spec/vectors/revocation-tree.json" with { type: "json" };
import paths from "../../../spec/vectors/revocation-tree-poseidon7.json" with { type: "json" };
import goCrls from "../../../crl/testdata/expected.json" with { type: "json" };
import duplicateCrl from "../../../crl/testdata/duplicate.crl?url&inline";
import duplicateIssuer from "../../../crl/testdata/issuer-public-key.der?url&inline";
import { bytesOfBigint, bytesOfHex, concatBytes, hexOf } from "iamreal-protocol/bytes.ts";
import type { Fetch } from "../../src/api.ts";
import { KEY_WORDS, keyAt, parseCrl, usableCrl, wordsOfKey } from "../../src/crl/crl.ts";
import { TREE_DEPTH, type TreeResult } from "../../src/crl/tree.ts";
import { createTreeBuilder } from "../../src/crl/wasm-tree.ts";
import { importRsaKey } from "../../src/issuers.ts";
import { reactorModule } from "../../src/prover/engine.ts";

function pack(serials: bigint[]): Uint32Array {
  const keys = new Uint32Array(serials.length * KEY_WORDS);
  serials.forEach((serial, i) => keys.set(wordsOfKey(serial), i * KEY_WORDS));
  return keys;
}

function encoded(result: TreeResult): string {
  if (result.inTree) return hexOf(concatBytes(Uint8Array.of(2), bytesOfBigint(result.root, 32)));
  const { root, siblings, oldKey, oldValue, isOld0 } = result.proof;
  return hexOf(concatBytes(
    Uint8Array.of(1),
    ...[root, ...siblings, oldKey, oldValue, BigInt(isOld0)].map((value) => bytesOfBigint(value, 32)),
  ));
}

function check(actual: TreeResult, expected: TreeResult, label: string) {
  if (encoded(actual) !== encoded(expected)) throw new Error(`revocation tree mismatch: ${label}`);
}

function fixtureBytes(url: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
}

export async function verifyTreeWorkers(fetch: Fetch) {
  const module = await reactorModule(fetch);
  const builders = ([0, 1, 2, 3] as const).map((split) => createTreeBuilder(module, () => split));
  const build = (keys: Uint32Array, target: bigint) =>
    Promise.all(builders.map((builder) => builder.build(keys.slice(), keys.length / KEY_WORDS, target)));
  const compare = async (keys: Uint32Array, target: bigint, expected: TreeResult, label: string) => {
    for (const result of await build(keys, target)) check(result, expected, label);
  };
  try {
    for (const fixture of poseidon.revocation_tree.cases) {
      const keys = pack(fixture.serials.map(BigInt));
      const root = BigInt(fixture.root);
      for (const a of fixture.absent) {
        const siblings = Array.from({ length: TREE_DEPTH }, (_, i) => BigInt(a.siblings[i] ?? 0));
        await compare(keys, BigInt(a.serial), { inTree: false, proof: {
          root, siblings, oldKey: BigInt(a.old_key), oldValue: BigInt(a.old_value), isOld0: a.is_old0,
        } }, a.serial);
      }
      if (fixture.serials[0] !== undefined) {
        await compare(keys, BigInt(fixture.serials[0]), { inTree: true, root }, "present key");
      }
    }
    for (const pair of poseidon.revocation_tree.collisions) {
      const keys = pack(pair.map(BigInt));
      const results = await Promise.allSettled(builders.map((builder) => builder.build(keys.slice(), keys.length / KEY_WORDS, 0n)));
      if (results.some(({ status }) => status !== "rejected")) throw new Error("tree accepted a collision");
    }

    for (const fixture of crls.crls) {
      const issuer = crls.issuers.find(({ issuer }) => issuer === fixture.issuer)!;
      const bits = issuer.modulus_bits as 2048 | 4096;
      const key = await importRsaKey(BigInt(issuer.modulus), bits);
      const { keys } = await usableCrl(bytesOfHex(fixture.crl), key, bits);
      const root = BigInt(paths.crls.find(({ name }) => name === fixture.name)!.root);
      for (const a of paths.cases.filter(({ crl }) => crl === fixture.name)) {
        if (a.in_tree) {
          await compare(keys, BigInt(a.serial), { inTree: true, root }, a.label);
        } else {
          const p = a.path!;
          await compare(keys, BigInt(a.serial), { inTree: false, proof: {
            root, siblings: p.smt_siblings.map(BigInt), oldKey: BigInt(p.smt_old_key),
            oldValue: BigInt(p.smt_old_value), isOld0: p.smt_is_old0,
          } }, a.label);
        }
      }
    }

    // Reuse the signed Go fixture and its expected root. The DER has three
    // entries, including one duplicate, and only two distinct tree keys.
    const duplicate = goCrls.find(({ name }) => name === "duplicate")!;
    const der = fixtureBytes(duplicateCrl);
    const issuer = await crypto.subtle.importKey(
      "spki", fixtureBytes(duplicateIssuer), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
    );
    const { keys, count } = await usableCrl(der, issuer, (issuer.algorithm as RsaHashedKeyAlgorithm).modulusLength);
    if (parseCrl(der).entryCount !== duplicate.entries || count !== 2) {
      throw new Error("signed duplicate CRL did not yield two unique keys");
    }
    const root = BigInt(`0x${duplicate.root}`);
    for (let i = 0; i < count; i++) {
      await compare(keys, keyAt(keys, i), { inTree: true, root }, "duplicate CRL member");
    }
    const [absent, ...parallel] = await build(keys, 0xabcdefn);
    if (!absent || absent.inTree || absent.proof.root !== root) throw new Error("unexpected duplicate CRL absence result");
    for (const result of parallel) check(result, absent, "duplicate CRL absence");

    // A fixed seed makes mismatches reproducible. Include a tree whose keys
    // all use the same low three bits, as well as well-distributed inputs.
    let seed = 0xf82f6161;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return BigInt(seed >>> 0);
    };
    for (const shift of [0n, 3n]) {
      const serials = Array.from({ length: 400 }, () => ((next() << 32n) | next()) << shift);
      for (const target of [serials[20]!, (next() << 32n) | next()]) {
        const [single, ...parallel] = await build(pack(serials), target);
        for (const result of parallel) check(result, single!, "fixed-seed tree");
      }
    }
  } finally {
    builders.forEach((builder) => builder.close());
  }
}
