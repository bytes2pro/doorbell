// The reference runtime's own chat panel, with the scripted demo model when no key is set.
import { installModelTap } from "./js/demo-router.js";
import { boot } from "./runtime/index.js";

installModelTap({ delayMs: 250 });
const base = new URL("./", import.meta.url).href;
await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
