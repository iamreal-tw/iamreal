import factory from "/calculator.js";

async function bulkWitness(calculator, input) {
  await calculator._doCalculateWitness(input, 1);
  const wasm = calculator.instance.exports;
  const source = new Uint32Array(wasm.memory.buffer, wasm.getSharedRWMemoryStart(), calculator.n32);
  const output = new Uint32Array(calculator.witnessSize * calculator.n32);
  for (let index = 0; index < calculator.witnessSize; index++) {
    wasm.getWitness(index);
    output.set(source, index * calculator.n32);
  }
  return new Uint8Array(output.buffer);
}

self.onmessage = async ({ data: { bulk } }) => {
  try {
    const [input, wasm] = await Promise.all([
      fetch("/input").then(response => response.json()),
      fetch("/witness.wasm").then(response => response.arrayBuffer()),
    ]);
    const calculator = await factory(wasm);
    const calculate = calculator._doCalculateWitness;
    let evaluateMs;
    calculator._doCalculateWitness = async function (...args) {
      const start = performance.now();
      await calculate.apply(this, args);
      evaluateMs = performance.now() - start;
    };
    await fetch("/phase/witness", { method: "POST" });
    const start = performance.now();
    const wires = bulk ? await bulkWitness(calculator, input) : await calculator.calculateBinWitness(input, 1);
    const witnessMs = performance.now() - start;
    if (wires.length % 32) throw new Error("Incomplete witness");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", wires));
    const witnessSha256 = [...hash].map(byte => byte.toString(16).padStart(2, "0")).join("");
    postMessage({ wires, metrics: {
      witnessMs, evaluateMs, witnessSha256, witnessBytes: calculator.instance.exports.memory.buffer.byteLength,
      witnessShared: typeof SharedArrayBuffer === "function"
        && calculator.instance.exports.memory.buffer instanceof SharedArrayBuffer,
    } }, [wires.buffer]);
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
