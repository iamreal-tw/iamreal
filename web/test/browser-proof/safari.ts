import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

export class SafariSessionError extends Error {}

export function watchSafariRss(sample: (rss: number) => void, fail: (error: Error) => void) {
  const process = spawn("python3", [join(import.meta.dirname, "safari-rss.py")], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const lines = createInterface({ input: process.stdout });
  let stopping = false;
  lines.on("line", line => {
    const rss = Number(line);
    if (!Number.isSafeInteger(rss) || rss <= 0) {
      fail(new Error(`Invalid Safari RSS sample: ${line}`));
    } else {
      sample(rss);
    }
  });
  process.on("error", fail);
  process.on("exit", (code, signal) => {
    if (!stopping) fail(new Error(`Safari RSS sampler exited: ${signal ?? code}`));
  });
  return async () => {
    stopping = true;
    lines.close();
    await stopProcess(process);
  };
}

async function loopbackPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Missing WebDriver port");
  return address.port;
}

async function stopProcess(process: ChildProcess) {
  if (process.pid === undefined || process.exitCode !== null || process.signalCode !== null) return;
  const exited = once(process, "exit");
  process.kill();
  if (!(await Promise.race([exited.then(() => true), delay(2000, false, { ref: false })]))) {
    process.kill("SIGKILL");
    await exited;
  }
}

export async function launchSafari() {
  const port = await loopbackPort();
  const driver = spawn("/usr/bin/safaridriver", ["--port", String(port)], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  let driverError = "";
  driver.stderr?.setEncoding("utf8").on("data", chunk => { driverError += chunk; });
  driver.on("error", error => { driverError += String(error); });

  async function command(path: string, method = "GET", body?: object, timeout = 5000) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`WebDriver ${value.error}: ${value.message}`);
    return value;
  }

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      if (driverError || driver.exitCode !== null || driver.signalCode !== null) {
        throw new Error(driverError.trim() || `safaridriver exited: ${driver.signalCode ?? driver.exitCode}`);
      }
      try {
        ready = (await command("/status", "GET", undefined, 500)).ready === true;
      } catch {
        // Allow the child time to start listening.
      }
      if (ready) break;
      await delay(100);
    }
    if (!ready) throw new Error("safaridriver did not become ready");
    const { sessionId, capabilities } = await command("/session", "POST", {
      capabilities: { alwaysMatch: { browserName: "safari" } },
    }, 20_000);
    const session = `/session/${encodeURIComponent(sessionId)}`;
    return {
      version: String(capabilities.browserVersion),
      navigate: (url: string) => command(`${session}/url`, "POST", { url }, 15_000),
      async close() {
        try {
          // Deleting this session closes its isolated automation window.
          await command(session, "DELETE");
          console.error("Safari automation session closed");
        } finally {
          await stopProcess(driver);
        }
      },
    };
  } catch (error) {
    await stopProcess(driver);
    throw new SafariSessionError(`starting Safari WebDriver session: ${String(error)}`);
  }
}
