// Loads the wasm build and holds one verifier. No dependency: runs in Node
// and in workerd. ../README.md states the rules this file keeps.

// The few WASI calls the module imports. None of them reaches the outside:
// what the module writes (panic messages) is dropped.
function wasi(memory) {
  const view = () => new DataView(memory().buffer);
  return {
    // Spartan2 times its steps for its own tracing.
    clock_time_get(_id, _precision, out) {
      view().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true);
      return 0;
    },
    environ_sizes_get(count, size) {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    fd_write(_fd, iovs, count, written) {
      let total = 0;
      for (let i = 0; i < count; i++) total += view().getUint32(iovs + i * 8 + 4, true);
      view().setUint32(written, total, true);
      return 0;
    },
    proc_exit(code) {
      throw new Error(`wasm exited with ${code}`);
    },
    sched_yield: () => 0,
  };
}

/** The verifier gave no verdict and must not be used again. */
export class VerifierFault extends Error {}

const FIELD_BYTES = 32;

/**
 * Opens the verifier of one circuit in a new instance of `module`.
 *
 * @param {WebAssembly.Module} module the wasm build of this package
 * @param {string} circuit the published key's SHA-256, lowercase hexadecimal
 * @param {Uint8Array | Iterable<Uint8Array> | AsyncIterable<Uint8Array>} key
 *   the compact key's bytes, whole or in pieces
 * @returns {Promise<Verifier>} rejects unless the bytes are the pinned
 *   compact key of that circuit; there is no verifier then
 */
export async function openVerifier(module, circuit, key) {
  return (await open(module, circuit, key, "sv_key_open")).verifier;
}

/**
 * For this package's tests, with the module built with --test-entries:
 * opens through another entry and also returns the instance's exports.
 * The module to ship has no such entry.
 */
export async function openForTests(module, circuit, key, entry = "sv_key_open") {
  return open(module, circuit, key, entry);
}

async function open(module, circuit, key, entry) {
  if (!/^[0-9a-f]{64}$/.test(circuit)) throw new Error("expected a lowercase SHA-256 digest");
  let instance;
  const imports = { wasi_snapshot_preview1: wasi(() => instance.exports.memory) };
  for (const { module: from, name } of WebAssembly.Module.imports(module)) {
    if (!(name in (imports[from] ?? {}))) throw new Error(`unexpected import ${from}.${name}`);
  }
  instance = await WebAssembly.instantiate(module, imports);
  const entries = instance.exports;
  const bytes = (ptr, len) => new Uint8Array(entries.memory.buffer, ptr, len);

  const circuitAt = entries.sv_alloc(FIELD_BYTES);
  if (circuitAt === 0) throw new Error("out of memory");
  bytes(circuitAt, FIELD_BYTES).set(circuit.match(/../g).map((pair) => parseInt(pair, 16)));
  const length = entries.sv_key_len(circuitAt);
  if (length === 0) throw new Error("no pinned key for this circuit");
  const keyAt = entries.sv_alloc(length);
  if (keyAt === 0) throw new Error("out of memory");
  let written = 0;
  for await (const chunk of key instanceof Uint8Array ? [key] : key) {
    if (written + chunk.length > length) throw new Error("compact key is longer than pinned");
    bytes(keyAt + written, chunk.length).set(chunk);
    written += chunk.length;
  }
  if (written !== length) throw new Error("compact key is shorter than pinned");
  // The module hashes what is now in its memory and compares it with its
  // own constants. It takes the bytes whatever the outcome.
  const handle = entries[entry](circuitAt, keyAt, length);
  entries.sv_free(circuitAt, FIELD_BYTES);
  if (handle === 0) throw new Error("compact key is not the pinned one");
  return { verifier: new Verifier(entries, handle), entries };
}

class Verifier {
  #entries;
  #handle;
  #fault;

  constructor(entries, handle) {
    this.#entries = entries;
    this.#handle = handle;
  }

  /** The size of the instance's memory, which only grows. */
  get memoryBytes() {
    return this.#entries.memory.buffer.byteLength;
  }

  /**
   * @param {Uint8Array} proof
   * @param {Uint8Array} inputs the public inputs, 32 bytes each
   * @returns {"valid" | "invalid"}
   * @throws {VerifierFault} when the module trapped or could not read its
   *   key, now or in an earlier call. That is not a verdict on the proof.
   */
  verify(proof, inputs) {
    if (this.#fault) throw new VerifierFault("the verifier was discarded", { cause: this.#fault });
    try {
      const entries = this.#entries;
      const size = proof.length + inputs.length;
      const at = entries.sv_alloc(size);
      if (at === 0) throw new Error("out of memory");
      new Uint8Array(entries.memory.buffer, at, size).set(proof);
      new Uint8Array(entries.memory.buffer, at + proof.length, inputs.length).set(inputs);
      const verdict = entries.sv_verify(this.#handle, at, proof.length, at + proof.length, inputs.length);
      if (verdict !== 0 && verdict !== 1) throw new Error("the key could not be read");
      entries.sv_free(at, size);
      return verdict === 1 ? "valid" : "invalid";
    } catch (error) {
      // A trap leaves the instance's memory in an unknown state.
      this.#fault = error;
      throw new VerifierFault("the verifier gave no verdict", { cause: error });
    }
  }
}
