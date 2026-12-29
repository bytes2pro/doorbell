// A small static server that sends the CORS header on the public agent files, as a real
// host must. Usage: node scripts/serve.mjs [folder] [port] [host]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const PUBLIC = /^\/(agent-manifest\.json|links\.json|agent-mcp\.json|[\w-]+\.network\.json|\.well-known\/[\w-]+\.json)$/;

export function serve(folder, port, host = "127.0.0.1") {
  const root = path.resolve(folder);
  const server = createServer(async (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, "http://x").pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    let file = path.join(root, pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      const body = await readFile(file);
      response.writeHead(200, {
        "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...(PUBLIC.test(pathname) ? { "Access-Control-Allow-Origin": "*" } : {}),
      }).end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [folder = "dist", port = "4173", host = "127.0.0.1"] = process.argv.slice(2);
  await serve(folder, Number(port), host);
  console.log(`Serving ${folder} at http://${host}:${port}/  (Ctrl+C to stop)`);
}
