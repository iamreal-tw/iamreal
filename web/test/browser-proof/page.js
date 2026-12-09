// This script runs only on the benchmark's loopback origin.
async function get(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

async function phase(name) {
  await fetch(`/phase/${name}`, { method: "POST" });
}

async function run() {
  const { bits, keyBytes, proofBytes } = await (await get("/case")).json();
  const start = performance.now();
  let memory;
  const wasi = {
    environ_get() { return 0; }, // The reactor receives an empty environment.
    environ_sizes_get(count, size) {
      const view = new DataView(memory.buffer);
      view.setUint32(count >>> 0, 0, true);
      view.setUint32(size >>> 0, 0, true);
      return 0;
    },
    clock_time_get(clock, _precision, out) {
      if (clock !== 0 && clock !== 1) return 28; // EINVAL
      const ms = clock === 0 ? Date.now() : performance.now();
      new DataView(memory.buffer).setBigUint64(out >>> 0, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
    random_get(ptr, len) {
      // Web Crypto limits each call to 65,536 bytes.
      const bytes = new Uint8Array(memory.buffer, ptr >>> 0, len);
      for (let start = 0; start < bytes.length; start += 65536) {
        crypto.getRandomValues(bytes.subarray(start, start + 65536));
      }
      return 0;
    },
    fd_write() { return 8; }, // EBADF. This reactor has no file descriptors.
    proc_exit(status) { throw new Error(`WASI exited with status ${status}`); },
    sched_yield() { return 0; }, // This target has a single execution thread.
  };
  const { instance } = await WebAssembly.instantiateStreaming(get("/prover"), {
    wasi_snapshot_preview1: wasi,
  });
  const { alloc, prove } = instance.exports;
  memory = instance.exports.memory;
  instance.exports._initialize?.();

  const input = await (await get("/input")).json();
  const expected = new Uint8Array(await (await get("/expected")).arrayBuffer());
  const calculator = await module.exports(await (await get("/witness")).arrayBuffer());
  await phase("witness");
  const witnessStart = performance.now();
  const wires = await calculator.calculateBinWitness(input, 1);
  const witnessMs = performance.now() - witnessStart;
  if (wires.length % 32 || expected.length % 32) throw new Error("Incomplete field element");
  const witnessBytes = calculator.instance.exports.memory.buffer.byteLength;

  // Stream the key into the prover's memory to avoid a second key-sized
  // ArrayBuffer in JS. The runner checks the complete file digest first.
  await phase("key");
  const keyStart = performance.now();
  const keyPtr = alloc(keyBytes) >>> 0;
  const reader = (await get("/key")).body.getReader();
  let received = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (received + value.length > keyBytes) throw new Error("Oversized proving key");
    new Uint8Array(memory.buffer, keyPtr + received, value.length).set(value);
    received += value.length;
  }
  if (received !== keyBytes) throw new Error("Truncated proving key");
  const keyMs = performance.now() - keyStart;

  const witnessPtr = alloc(wires.length) >>> 0;
  new Uint8Array(memory.buffer, witnessPtr, wires.length).set(wires);
  const expectedPtr = alloc(expected.length) >>> 0;
  new Uint8Array(memory.buffer, expectedPtr, expected.length).set(expected);
  await phase("proof");
  const proveStart = performance.now();
  const proofPtr = prove(bits, keyPtr, keyBytes, witnessPtr, wires.length / 32,
    expectedPtr, expected.length / 32) >>> 0;
  if (!proofPtr) throw new Error("Prover rejected the benchmark inputs");
  const end = performance.now();
  await fetch("/result", {
    method: "POST",
    headers: { "X-Bench-Metrics": JSON.stringify({
      witnessMs, keyMs, proveMs: end - proveStart, totalMs: end - start,
      proverBytes: memory.buffer.byteLength, witnessBytes,
    }) },
    body: new Uint8Array(memory.buffer, proofPtr, proofBytes),
  });
}

run().catch(error => fetch("/failure", { method: "POST", body: String(error) }));
