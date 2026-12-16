// A patrol run against the local Worker's own files, with a fake service:
// what the hourly job (src/admin/face-patrol.ts, runPatrol) writes, put in
// the Worker's private bucket so that its admin reads the cases. No real
// service is called; the fake says which parts of each work it flags.
import { runPatrol } from "../src/admin/face-patrol.ts";
import type { TestWorker } from "./harness.ts";

type Part = "image" | "name";

/** Runs one patrol round at `now` over the faces listed now; `flag` says the parts flagged in a work by its name, or `"offline"` to fail. */
export async function patrol(worker: TestWorker, now: Date, flag: (name: string) => readonly Part[] | "offline"): Promise<void> {
  const files = await worker.files();
  const data = {
    listed: worker.faces.patrolWorks,
    async get(key: string) {
      const file = files.find(f => f.key === key);
      return file ? new Response(new Uint8Array(file.bytes)) : null;
    },
  };
  const store = {
    async get(key: string) {
      const file = (await worker.connectionLog()).find(f => f.key === key);
      return file ? { etag: file.etag, text: async () => file.text } : null;
    },
    async put(key: string, text: string) { await worker.putInConnectionLogBucket(key, text); },
  };
  await runPatrol(data, store, () => now, {
    authorized: () => true,
    async inspect({ name }) {
      const parts = flag(name);
      if (parts === "offline") throw new Error("offline");
      return parts;
    },
  });
}
