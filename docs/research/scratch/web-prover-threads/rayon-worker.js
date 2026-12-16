import init, { run_thread } from "/threaded.js";

self.onmessage = async ({ data: { module, memory, index } }) => {
  if (index !== undefined) {
    run_thread(index);
    return;
  }
  try {
    await init({ module_or_path: module, memory });
    postMessage({ ready: true });
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
