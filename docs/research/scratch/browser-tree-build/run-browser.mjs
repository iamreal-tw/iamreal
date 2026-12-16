import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { Browser } from "./web/test/e2e/cdp.ts";

const directory = resolve(process.argv[2]);
const mime = { ".js": "text/javascript", ".html": "text/html", ".wasm": "application/wasm", ".json": "application/json" };
const server = createServer((req, res) => {
  const pathname = new URL(req.url, "http://127.0.0.1").pathname;
  const file = resolve(directory, "." + (pathname === "/" ? "/bench.html" : pathname));
  if (!file.startsWith(directory + "/") || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader("Content-Type", mime[extname(file)] || "application/octet-stream");
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
try {
  const browser = await Browser.launch({
    dir: directory,
    args: ["--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const page = await browser.newPage();
    const workers = [];
    browser.on((method, params) => {
      if (method === "Target.attachedToTarget" && params.targetInfo.type === "worker") {
        workers.push(params.targetInfo.url);
      }
      if (method === "Runtime.consoleAPICalled") console.log(JSON.stringify(params.args.map((arg) => arg.value)));
    });
    await page.send("Runtime.enable");
    browser.on((method, params) => {
      if (method === "Runtime.exceptionThrown") console.error(JSON.stringify(params.exceptionDetails));
    });
    browser.on((method, params) => {
      if (method === "Target.attachedToTarget" && params.targetInfo.type === "worker") {
        const session = params.sessionId;
        void browser.send("Runtime.enable", {}, session).catch(() => {});
      }
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    for (let i = 0; i < 300 && !await page.eval("typeof bench === 'function'"); i++) {
      await new Promise((done) => setTimeout(done, 100));
    }
    if (!await page.eval("typeof bench === 'function'")) {
      const local = ({ url }) => url.startsWith("http://127.0.0.1:");
      throw new Error(JSON.stringify({ requests: browser.requests.filter(local), responses: browser.responses.filter(local), logs: browser.logs }));
    }
    const validation = [await page.eval(process.env.VALIDATE ?? "validate()")].flat();
    if (!validation.length || !validation.every((status) => status === "pass")) {
      throw new Error(`validation did not pass: ${JSON.stringify(validation)}`);
    }
    console.log("validation", validation.join(", "));
    for (const expression of process.argv.slice(3)) {
      workers.length = 0;
      const cpuBefore = process.env.CPU ? await rendererCPU(browser) : undefined;
      const result = process.env.TRACE && expression === process.env.TRACE
        ? await trace(browser, () => page.eval(expression))
        : await page.eval(expression);
      let rendererCPUSeconds;
      if (cpuBefore) {
        const after = await rendererCPU(browser);
        rendererCPUSeconds = [...after].reduce((sum, [id, cpu]) => sum + Math.max(0, cpu - (cpuBefore.get(id) ?? 0)), 0);
      }
      console.log(JSON.stringify({ expression, workers: [...workers], ...result, rendererCPUSeconds }));
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}

async function trace(browser, run) {
  const threads = new Map();
  const tasks = [];
  const complete = new Promise((done) => {
    browser.on((method, params) => {
      if (method === "Tracing.tracingComplete") done();
      if (method !== "Tracing.dataCollected") return;
      for (const event of params.value) {
        const key = event.pid + ":" + event.tid;
        if (event.name === "thread_name" && event.ph === "M") threads.set(key, event.args.name);
        if (event.ph === "X" && event.dur > 1_000_000) {
          tasks.push({ key, event: event.name, start: event.ts, duration: event.dur, cpu: event.tdur });
        }
      }
    });
  });
  await browser.send("Tracing.start", { categories: "toplevel,devtools.timeline,disabled-by-default-devtools.timeline,v8.execute" });
  const result = await run();
  await browser.send("Tracing.end");
  await complete;
  const tracedTasks = tasks.map((task) => ({ ...task, name: threads.get(task.key) }))
    .filter((task) => task.name?.includes("Worker")
      || ["RunTask", "ThreadControllerImpl::RunTask", "FunctionCall"].includes(task.event));
  return { ...result, tracedTasks };
}

async function rendererCPU(browser) {
  const { processInfo } = await browser.send("SystemInfo.getProcessInfo");
  return new Map(processInfo.filter(({ type }) => type.toLowerCase() === "renderer")
    .map(({ id, cpuTime }) => [id, cpuTime]));
}
