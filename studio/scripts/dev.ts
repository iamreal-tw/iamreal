// `pnpm dev`: the studio on this computer, in the local workerd, with no
// Cloudflare account. It is the test build (test/harness.ts), told that its
// domain is `127.0.0.1`, so a browser opens it there; no mail is sent: each
// mail the studio would send is printed here, the code in it too. What it
// keeps starts empty each time.
//
// Ctrl-C stops.
import { VARS, startStudio } from "../test/harness.ts";

const studio = await startStudio();
await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: "127.0.0.1" } });
console.log(`The studio (test build): http://127.0.0.1:${studio.url.port}/`);
console.log("No mail is sent: each one is printed here. Ctrl-C: stop.");

const timer = setInterval(async () => {
  for (const mail of await studio.mails()) console.log(`\n--- a mail to ${mail.to}, from ${mail.from}\n${mail.subject}\n\n${mail.text}---`);
}, 1000);

const stop = async (): Promise<void> => {
  clearInterval(timer);
  await studio.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
