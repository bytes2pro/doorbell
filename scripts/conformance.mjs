// Runs the organisers' Stage 1 check against this site.
//   AGENTIC_WEB=/path/to/agentic-web node scripts/conformance.mjs                 local build
//   AGENTIC_WEB=/path/to/agentic-web node scripts/conformance.mjs https://site/   published
// Set CHROME to a Chrome or Chromium binary. Clone the repository from
// https://github.com/cognizant-ai-labs/agentic-web
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./serve.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checker = path.join(process.env.AGENTIC_WEB ?? path.join(root, "..", "agentic-web"), "conformance", "check_site.mjs");
if (!existsSync(checker)) {
  console.error(`No check_site.mjs at ${checker}. Set AGENTIC_WEB to a clone of cognizant-ai-labs/agentic-web.`);
  process.exit(2);
}

const [url] = process.argv.slice(2);
const server = url ? null : await serve(path.join(root, "dist"), 4173);
const args = url ? [checker, url] : [checker, "http://127.0.0.1:4173/", "--local-site"];
const child = spawn(process.execPath, args, { stdio: "inherit" });
child.on("exit", (code) => {
  server?.close();
  process.exitCode = code ?? 1;
});
