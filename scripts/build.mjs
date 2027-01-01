// Builds the deployable static site into dist/, and the sample neighbour into dist-neighbour/.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...parts) => path.join(root, ...parts);
const run = (args) => execFileSync(process.execPath, args, { cwd: root, stdio: ["ignore", "pipe", "inherit"] }).toString();
const tsc = at("node_modules", "typescript", "bin", "tsc");
const agentify = at("tools", "agentify", "scripts", "build_network.mjs");

await rm(at("dist"), { recursive: true, force: true });
await rm(at("dist-neighbour"), { recursive: true, force: true });
await cp(at("site"), at("dist"), { recursive: true });

const fonts = at("node_modules", "@fontsource-variable", "piazzolla");
await mkdir(at("dist", "fonts"), { recursive: true });
for (const style of ["normal", "italic"]) {
  await cp(path.join(fonts, "files", `piazzolla-latin-standard-${style}.woff2`), at("dist", "fonts", `piazzolla-${style}.woff2`));
}
await cp(path.join(fonts, "LICENSE"), at("dist", "fonts", "OFL.txt"));

run([tsc, "-p", "tsconfig.build.json"]);

// The official build script of the agentify-website skill: it writes the network JSON,
// the discovery files and the action bridge, and fails on anything it finds wrong.
process.stdout.write(run([agentify, "dist/doorbell_desk.hocon", "--manifest", "dist/agent-manifest.json"]));
// The second network, which holds the one partner call. The manifest is checked against the first.
process.stdout.write(run([agentify, "dist/doorbell_languages.hocon"]));

// The neighbour: a second site whose assistant rings this desk, to show the cross-site path.
await cp(at("examples", "neighbour"), at("dist-neighbour"), { recursive: true });
await cp(at("site", "runtime"), at("dist-neighbour", "runtime"), { recursive: true });
await cp(at("dist", "js", "src", "demo-model.js"), at("dist-neighbour", "js", "demo-model.js"));
await cp(at("dist", "js", "src", "demo-router.js"), at("dist-neighbour", "js", "demo-router.js"));
const desk = process.env.DOORBELL_ORIGIN ?? "http://127.0.0.1:4173";
for (const file of ["neighbour.hocon", "agent-manifest.json", "index.html"]) {
  const target = at("dist-neighbour", file);
  await writeFile(target, (await readFile(target, "utf8")).replaceAll("http://127.0.0.1:4173", desk));
}
run([agentify, "dist-neighbour/neighbour.hocon", "--manifest", "dist-neighbour/agent-manifest.json"]);
console.log("Built dist/ (the site) and dist-neighbour/ (the sample second site).");
