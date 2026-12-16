async function get(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

function call(path, input, transfer = []) {
  const worker = new Worker(path, { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
    worker.onerror = event => reject(new Error(event.message));
    worker.postMessage(input, transfer);
  }).finally(() => worker.terminate());
}

async function run() {
  const args = await (await get("/case")).json();
  if (crossOriginIsolated !== (args.isolated ?? Boolean(args.threads))) throw new Error("Unexpected isolation policy");
  const { wires, metrics: witness } = await call("/witness-worker.js", { bulk: args.bulk });
  const expected = new Uint8Array(await (await get("/expected")).arrayBuffer());
  const { proof, metrics: prover } = await call("/proof-worker.js",
    { ...args, wires, expected }, [wires.buffer, expected.buffer]);
  await fetch("/result", {
    method: "POST",
    headers: { "X-Bench-Metrics": JSON.stringify({ ...witness, ...prover }) },
    body: proof,
  });
}

run().catch(error => fetch("/failure", { method: "POST", body: String(error) }));
