// Error handling at the CRL mirror's Poseidon2 boundary.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { Engine, EngineError, type Instance } from "../src/engine.ts";
import { poseidon2On } from "../src/poseidon2.ts";

/** What a stand-in instance does with one command: the answer it gives, or it throws. */
type Behaviour = (command: string) => unknown;

/** An engine whose instances behave as `behaviours` say, the n-th instance as the n-th says (the last one for the rest). */
function engineOf(...behaviours: (Behaviour | "does not start")[]): { engine: Engine; started: () => number; calls: () => number } {
  let started = 0;
  let calls = 0;
  const engine = new Engine((): Instance => {
    const behaviour = behaviours[Math.min(started, behaviours.length - 1)]!;
    started++;
    if (behaviour === "does not start") throw new Error("the stand-in does not start");
    return {
      call(command) {
        calls++;
        return behaviour(command);
      },
    };
  });
  return { engine, started: () => started, calls: () => calls };
}

const one = bytesOfBigint(1n, 32);
const hash = bytesOfBigint(7n, 32);
const working: Behaviour = () => ["Poseidon2HashResponse", { hash }];

test("Poseidon2: an answer that is not a hash is an EngineError, and the instance that gave it is not used again", () => {
  const answers: [string, unknown][] = [
    ["nothing", undefined],
    ["no fields", ["Poseidon2HashResponse", undefined]],
    ["fields that are null", ["Poseidon2HashResponse", null]],
    ["no hash", ["Poseidon2HashResponse", {}]],
    ["a hash of 31 bytes", ["Poseidon2HashResponse", { hash: hash.slice(1) }]],
    ["a hash that is a string", ["Poseidon2HashResponse", { hash: "07" }]],
    ["a hash under another kind", ["WrongResponse", { hash }]],
    ["an error", ["ErrorResponse", { message: "no" }]],
  ];
  for (const [name, answer] of answers) {
    const { engine, started } = engineOf(() => answer, working);
    const poseidon2Hash = poseidon2On(engine);
    assert.throws(() => poseidon2Hash([one, one]), (e) => e instanceof EngineError && !e.notStarted, name);
    assert.deepEqual(poseidon2Hash([one, one]), hash, `${name}: the next hash`);
    assert.equal(started(), 2, name);
  }
});

test("Poseidon2: an instance that throws or does not start is an EngineError", () => {
  const throwing = engineOf(() => {
    throw new Error("the stand-in throws");
  }, working);
  assert.throws(() => poseidon2On(throwing.engine)([one]), (e) => e instanceof EngineError && !e.notStarted);
  assert.deepEqual(poseidon2On(throwing.engine)([one]), hash);
  const stopped = engineOf("does not start");
  assert.throws(() => poseidon2On(stopped.engine)([one]), (e) => e instanceof EngineError && e.notStarted);
});
