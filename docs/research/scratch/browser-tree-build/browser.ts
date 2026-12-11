import { startTreeBuilder } from "./src/crl/wasm-tree.ts";
import { sameOriginFetch } from "./src/api.ts";

const input = await fetch("/input.bin").then((response) => response.arrayBuffer());
const vectors = await fetch("/poseidon7.json").then((response) => response.json());
const builder = await startTreeBuilder(sameOriginFetch);

function words(values: bigint[]) {
  return Uint32Array.from(values.flatMap((key) => Array.from({ length: 5 }, (_, i) => (
    Number(BigInt.asUintN(32, key >> BigInt(i * 32)))
  ))));
}

function check(condition: unknown) {
  if (!condition) throw new Error("tree vector mismatch");
}

async function validate(build = builder.build) {
  for (const fixture of vectors.revocation_tree.cases) {
    const keys = words(fixture.serials.map(BigInt));
    const root = BigInt(fixture.root);
    for (const a of fixture.absent) {
      const result = await build(keys.slice(), keys.length / 5, BigInt(a.serial));
      check(!result.inTree);
      if (result.inTree) throw new Error("unexpected member");
      const proof = result.proof;
      check(proof.root === root && proof.oldKey === BigInt(a.old_key)
        && proof.oldValue === BigInt(a.old_value) && proof.isOld0 === a.is_old0
        && proof.siblings.length === 128
        && proof.siblings.every((sibling, i) => sibling === BigInt(a.siblings[i] ?? "0")));
    }
    if (fixture.serials.length) {
      const result = await build(keys.slice(), keys.length / 5, BigInt(fixture.serials[0]));
      check(result.inTree && result.root === root);
    }
  }
  for (const pair of vectors.revocation_tree.collisions) {
    check(await build(words(pair.map(BigInt)), 2, 0n).then(() => false, () => true));
  }
  return "pass";
}

async function bench(count = input.byteLength / 20, build = builder.build, checkSample = true) {
  const keys = new Uint32Array(input.slice(0, count * 20));
  const start = performance.now();
  const result = await build(keys, count, 1n);
  const ms = performance.now() - start;
  if (result.inTree) throw new Error("unexpected member");
  const { root, siblings, oldKey, oldValue, isOld0 } = result.proof;
  const hex = (value: bigint) => value.toString(16).padStart(64, "0");
  const path = new TextEncoder().encode([root, ...siblings, oldKey, oldValue, BigInt(isOld0)].map(hex).join(""));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", path)).toHex();
  if (checkSample && input.byteLength === 339764 * 20) {
    if (count === 339764) {
      check(hex(root) === "bab764dcd5db981926041e69251008f5e94e10dda615c66edbaea01d788b20b6");
      check(digest === "510f5717cd108fb64e88b3abd38c081bb77131cc24aa22ec036df1ed6e467562");
    } else if (count === 20000) {
      check(digest === "58b67b932d227a77565ea2f0ae155f0460a366cbf38df19090c17998035f6ea9");
    }
  }
  return { count, ms, root: hex(root), pathSHA256: digest, crossOriginIsolated };
}

if ((await fetch("/shard.wasm", { method: "HEAD" })).ok) {
  const { loadExperiment, experimentBuild, parallelBuild, latestStats } = await import("./experiment.ts");
  await loadExperiment();
  Object.assign(window, {
    validateVariant: (mode: "profile" | "montgomery" | number) => validate(
      typeof mode === "number" ? parallelBuild(mode) : experimentBuild(mode),
    ),
    benchVariant: async (mode: "profile" | "skip" | "montgomery" | number, count?: number) => ({
      ...await bench(count, typeof mode === "number" ? parallelBuild(mode) : experimentBuild(mode), mode !== "skip"),
      stats: latestStats(),
    }),
  });
}

Object.assign(window, { bench, validate });
