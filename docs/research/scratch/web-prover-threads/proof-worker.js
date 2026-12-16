async function get(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

async function startBaseline() {
  let memory;
  const wasi = {
    environ_get: () => 0,
    environ_sizes_get(count, size) {
      const view = new DataView(memory.buffer);
      view.setUint32(count >>> 0, 0, true);
      view.setUint32(size >>> 0, 0, true);
      return 0;
    },
    clock_time_get(clock, _precision, out) {
      if (clock !== 0 && clock !== 1) return 28;
      const ms = clock === 0 ? Date.now() : performance.now();
      new DataView(memory.buffer).setBigUint64(out >>> 0, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
    random_get(ptr, len) {
      const bytes = new Uint8Array(memory.buffer, ptr >>> 0, len);
      for (let offset = 0; offset < bytes.length; offset += 65536) {
        crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
      }
      return 0;
    },
    fd_write: () => 8,
    proc_exit(status) { throw new Error(`WASI exited with status ${status}`); },
    sched_yield: () => 0,
  };
  const { instance } = await WebAssembly.instantiateStreaming(get("/baseline.wasm"), { wasi_snapshot_preview1: wasi });
  memory = instance.exports.memory;
  instance.exports._initialize?.();
  return instance.exports;
}

async function startThreaded(count, workers) {
  const { default: init, scratch_alloc, scratch_prove, start_pool } = await import("/threaded.js");
  const module = await WebAssembly.compileStreaming(get("/threaded_bg.wasm"));
  const { memory } = await init({ module_or_path: module });
  if (count > 1 && (!crossOriginIsolated || !(memory.buffer instanceof SharedArrayBuffer))) {
    throw new Error("The threaded reactor needs isolated Workers and shared memory");
  }
  const poolStart = performance.now();
  await Promise.all(Array.from({ length: count - 1 }, () => new Promise((resolve, reject) => {
    const worker = new Worker("/rayon-worker.js", { type: "module" });
    workers.push(worker);
    worker.onerror = event => reject(new Error(event.message));
    worker.onmessage = ({ data }) => data.ready ? resolve() : reject(new Error(data.error));
    worker.postMessage({ module, memory });
  })));
  globalThis.startRayonWorker = index => workers[index - 1].postMessage({ index });
  start_pool(count);
  return { memory, alloc: scratch_alloc, prove: scratch_prove, poolMs: performance.now() - poolStart };
}

async function run({ threads, bits, keyBytes, proofBytes, wires, expected }, workers) {
  await fetch("/phase/setup", { method: "POST" });
  const start = performance.now();
  const reactor = threads ? await startThreaded(threads, workers) : await startBaseline();
  const { memory, alloc, prove } = reactor;
  const setupMs = performance.now() - start;

  await fetch("/phase/key", { method: "POST" });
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
  await fetch("/phase/proof", { method: "POST" });
  const beforeProofBytes = memory.buffer.byteLength;
  const proofStart = performance.now();
  const proofPtr = prove(bits, keyPtr, keyBytes, witnessPtr, wires.length / 32,
    expectedPtr, expected.length / 32) >>> 0;
  const proveMs = performance.now() - proofStart;
  if (!proofPtr) throw new Error("Prover rejected the benchmark inputs");
  const proof = new Uint8Array(memory.buffer, proofPtr, proofBytes).slice();
  const metrics = {
    setupMs, poolMs: reactor.poolMs ?? 0, keyMs, proveMs,
    beforeProofBytes, proverBytes: memory.buffer.byteLength,
    proverShared: Object.prototype.toString.call(memory.buffer) === "[object SharedArrayBuffer]",
  };
  postMessage({ proof, metrics }, [proof.buffer]);
}

self.onmessage = async ({ data }) => {
  const workers = [];
  try {
    await run(data, workers);
  } catch (error) {
    postMessage({ error: String(error) });
  } finally {
    for (const worker of workers) worker.terminate();
  }
};
