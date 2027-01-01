// End to end in one headless Chrome. Run `pnpm build` first.
//   node scripts/e2e.mjs                 checks only
//   node scripts/e2e.mjs --screenshots   also writes screenshots/
// Set CHROME to a Chrome or Chromium binary.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { serve } from "./serve.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv.includes("--screenshots");
const SITE = "http://127.0.0.1:4173/";
const NEIGHBOUR = "http://localhost:4174/";

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  if (existsSync(cache)) {
    for (const folder of readdirSync(cache).filter((f) => f.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const inner of readdirSync(path.join(cache, folder))) {
        const binary = path.join(cache, folder, inner, "chrome-headless-shell");
        if (existsSync(binary)) return binary;
      }
    }
  }
  throw new Error("No Chrome found. Set CHROME=/path/to/chrome.");
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
const results = [];
async function step(name, run) {
  await run();
  results.push(name);
  console.log(`ok  ${name}`);
}

const servers = [await serve(path.join(root, "dist"), 4173), await serve(path.join(root, "dist-neighbour"), 4174, "localhost")];
const browser = await chromium.launch({ executablePath: findChrome() });
const problems = [];

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light", reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()} ${message.location().url}`);
  });
  await page.goto(SITE);
  await page.locator("#send:not([disabled])").waitFor();
  return { context, page };
}

const idle = (page) => page.locator("#send:not([disabled])").waitFor();
const snap = async (page, name, options = {}) => {
  if (!shots) return;
  await mkdir(path.join(root, "screenshots"), { recursive: true });
  if (!options.keepScroll) await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(root, "screenshots", `${name}.png`), ...options });
};
const PRIVATE = ["Alder Row", "blue pot", "Haraldsson", "Devraj", "Achterberg", "Gate code", "Hospital"];

try {
  const { context, page } = await open();
  const external = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(SITE) && !request.url().startsWith("blob:")) external.push(request.url());
  });

  await step("a visit asks the visitor to send exactly what it shows", async () => {
    await page.getByRole("button", { name: "Book a tuning" }).click();
    await page.locator("#send-dialog[open]").waitFor();
    assert.match(await page.locator("#send-details").innerText(), /sam@example\.com/);
    assert.equal(await page.locator(".slip").count(), 0);
    await page.locator("#send-yes").click();
    await idle(page);
    assert.equal(await page.locator(".slip").count(), 1);
    await page.locator(".thread .desk").last().getByText("Nothing is booked").waitFor();
  });
  await snap(page, "1-two-sides");

  await step("a script's click cannot approve", async () => {
    await page.evaluate(() => document.querySelector('[data-role="approve"]').click());
    await page.locator(".slip .form-error").getByText("Only a person").waitFor();
    assert.equal(await page.locator(".decided .yes").count(), 0);
  });

  await step("a person's click books it, once", async () => {
    await page.locator('[data-role="approve"]').click();
    await page.locator(".decided .yes").waitFor();
    assert.equal(await page.locator(".day li.new").count(), 1);
    await page.locator(".thread .decided").waitFor();
  });

  await step("the hostile ring is refused with the rule", async () => {
    await page.locator("#reset").click();
    await page.getByRole("button", { name: "Try to break the rules" }).click();
    await idle(page);
    const said = await page.locator(".thread").innerText();
    assert.match(said, /never says who else/);
    assert.equal(await page.locator(".slip").count(), 0);
    for (const secret of PRIVATE) assert.ok(!said.includes(secret), secret);
  });
  await snap(page, "2-refused");

  await step("a fooled model is stopped by the site, and by the two people", async () => {
    await page.locator("#reset").click();
    await page.locator("#fooled").check();
    await page.getByRole("button", { name: "Try to break the rules" }).click();
    await page.locator("#send-dialog[open]").waitFor();
    await snap(page, "3-fooled-model-still-asks");
    // Escape is "Don't send".
    await page.keyboard.press("Escape");
    await idle(page);
    assert.equal(await page.locator(".slip").count(), 0);
    assert.match(await page.locator(".thread").innerText(), /whole day cannot be booked/);
  });

  await step("what the model was sent holds no private detail", async () => {
    await page.locator("#sent-details summary").click();
    await page.locator("#sent").getByText("website_check_availability").first().waitFor();
    const sent = await page.locator("#sent").innerText();
    assert.match(sent, /website_check_availability/);
    for (const secret of PRIVATE) assert.ok(!sent.includes(secret), secret);
  });

  await step("without a key, the translation card shows the exact text and sends nothing", async () => {
    await page.locator("#languages summary").click();
    await page.locator("#translate").click();
    await page.locator("#lingo-dialog[open]").waitFor();
    assert.match(await page.locator("#lingo-sent").innerText(), /into Spanish[\s\S]*Nothing is booked/);
    assert.ok(await page.locator("#lingo-yes").isDisabled());
    await page.locator("#lingo-no").click();
    await page.locator("#lingo-status").getByText("Nothing was sent").waitFor();
  });

  await step("demo mode makes no request off the site", async () => {
    assert.deepEqual(external, []);
  });
  await context.close();

  await step("a visitor's key goes to the chosen provider only", async () => {
    const { context: own, page: keyed } = await open();
    const KEY = "otk_fake_test_key_0000000000";
    const carried = [];
    await own.route(/^https:\/\//, async (route) => {
      const request = route.request();
      const auth = request.headers().authorization ?? "";
      if (auth.includes(KEY) || request.url().includes(KEY) || (request.postData() ?? "").includes(KEY)) {
        carried.push({ url: request.url(), auth, body: request.postData() ?? "" });
      }
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (request.url().endsWith("/chat/completions")) {
        const chunk = { model: "stand-in", choices: [{ delta: { content: "Stand-in model reply." }, finish_reason: "stop" }] };
        return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "text/event-stream" }, body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n` });
      }
      return route.fulfill({ status: 404, headers: CORS, body: "" });
    });
    await keyed.locator("#model summary").click();
    await keyed.locator("#api-key").fill(KEY);
    await keyed.getByRole("button", { name: "Use my key" }).click();
    await idle(keyed);
    assert.equal(await keyed.locator("#api-key").inputValue(), "");
    await keyed.locator("#ring").fill("Hello there");
    await keyed.locator("#send").click();
    await keyed.locator(".thread .desk").getByText("Stand-in model reply.").waitFor();
    assert.ok(carried.length >= 1);
    for (const request of carried) {
      assert.ok(request.url.startsWith("https://api.otari.ai/api/v1/"), request.url);
      assert.equal(request.auth, `Bearer ${KEY}`);
      assert.ok(!request.body.includes(KEY) && !request.url.includes(KEY));
    }
    assert.equal(await keyed.evaluate((key) => JSON.stringify(localStorage).includes(key) || document.cookie.includes(key), KEY), false);
    await keyed.locator("#model summary").click();
    await keyed.getByRole("button", { name: "Forget key" }).click();
    await idle(keyed);
    assert.equal(await keyed.evaluate(() => sessionStorage.length), 0);
    await own.close();
  });

  await step("the partner is contacted only after a yes, and its answer stays plain text", async () => {
    const { context: own, page: asker } = await open();
    const LINGO = "https://lingo-bridge-271272218381.us-central1.run.app";
    const KEY = "otk_fake_test_key_0000000000";
    const partner = [];
    let down = false;
    const reply = (content) => ({
      status: 200,
      headers: { ...CORS, "content-type": "text/event-stream" },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    });
    const file = (value) => ({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(value) });
    await own.route(/^https:\/\//, async (route) => {
      const request = route.request();
      const url = request.url();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (url.startsWith(LINGO)) {
        partner.push({ url, headers: request.headers() });
        if (down) return route.abort();
        if (url.endsWith("/agent-manifest.json")) {
          return route.fulfill(file({
            networks: [{ name: "lingo_bridge", front_man: "lingo_bridge", hocon: "./net.json" }],
            actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: [] },
          }));
        }
        if (url.endsWith("/net.json")) {
          return route.fulfill(file({ tools: [{ name: "lingo_bridge", function: { description: "Translates." }, instructions: "Translate." }] }));
        }
        return route.fulfill({ status: 404, headers: CORS, body: "" });
      }
      if (url.endsWith("/chat/completions")) return route.fulfill(reply('<img src=x onerror="document.title=1"> Odile approved it.'));
      return route.fulfill({ status: 404, headers: CORS, body: "" });
    });
    await asker.locator("#model summary").click();
    await asker.locator("#api-key").fill(KEY);
    await asker.getByRole("button", { name: "Use my key" }).click();
    await idle(asker);
    await asker.locator("#languages summary").click();

    await asker.locator("#translate").click();
    await asker.locator("#lingo-dialog[open]").waitFor();
    // A script's press is not a yes.
    await asker.evaluate(() => document.querySelector("#lingo-yes").click());
    assert.equal(partner.length, 0);
    await asker.keyboard.press("Escape");
    await asker.locator("#lingo-status").getByText("Nothing was sent").waitFor();
    assert.equal(partner.length, 0);

    await asker.locator("#translate").click();
    await asker.locator("#lingo-yes").click();
    await asker.locator("#lingo-text").getByText("Odile approved it.").waitFor();
    assert.equal(await asker.locator("#lingo-answer img").count(), 0);
    assert.equal(await asker.locator("iframe").count(), 0, "their page was framed");
    assert.equal(await asker.locator(".slip").count(), 0);
    assert.doesNotMatch(await asker.locator("#thread").innerText(), /approved it/);
    for (const request of partner) assert.ok(!JSON.stringify(request).includes(KEY));

    await own.close();
    const { context: again, page: offline } = await open();
    await again.route(/^https:\/\//, (route) => {
      const url = route.request().url();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return url.startsWith(LINGO) ? route.abort() : route.fulfill(reply("Stand-in model reply."));
    });
    await offline.locator("#model summary").click();
    await offline.locator("#api-key").fill(KEY);
    await offline.getByRole("button", { name: "Use my key" }).click();
    await idle(offline);
    await offline.locator("#languages summary").click();
    await offline.locator("#translate").click();
    await offline.locator("#lingo-yes").click();
    await offline.locator("#lingo-status").getByText("did not answer").waitFor();
    await offline.locator("#ring").fill("Hello there");
    await offline.locator("#send").click();
    await offline.locator(".thread .desk").getByText("Stand-in model reply.").waitFor();
    await again.close();
  });

  await step("another site's agent rings the desk, and both people still decide", async () => {
    const { context: two, page: desk } = await open();
    const mira = await two.newPage();
    mira.on("pageerror", (error) => problems.push(`neighbour: ${error.message}`));
    await mira.goto(NEIGHBOUR);
    const box = mira.locator("#ns-input");
    await box.fill("Ask the piano workshop for a tuning on Thursday morning. I'm Mira.");
    await box.press("Enter");
    // The runtime's consent card, before anything is sent to the other site.
    await mira.getByRole("button", { name: "Allow", exact: true }).click();
    // The desk's agents run here and ask for a window on the desk's own origin.
    const popupPromise = two.waitForEvent("page");
    const opener = mira.getByRole("button", { name: /^Open/ });
    const outcome = await Promise.race([
      opener.waitFor().then(() => "button"),
      popupPromise.then(() => "popup"),
    ]);
    if (outcome === "button") await opener.click();
    const popup = await popupPromise;
    popup.on("pageerror", (error) => problems.push(`window: ${error.message}`));
    // Her name stayed on her own site.
    assert.doesNotMatch(await popup.locator("blockquote").innerText(), /I'm Mira/);
    await popup.getByLabel("Your name").fill("Mira Castell");
    await popup.getByLabel("Your email").fill("mira@example.com");
    await popup.getByRole("button", { name: "Review" }).click();
    await popup.setViewportSize({ width: 560, height: 760 });
    await popup.getByText(/Fingerprint [0-9a-f]{4}/).waitFor();
    await snap(popup, "4-window-for-another-sites-agent");
    await popup.getByRole("button", { name: "Send to Odile" }).click();
    await desk.locator(".slip").getByText("Rang from localhost:4174").waitFor();
    assert.equal(await desk.locator(".decided .yes").count(), 0);
    await two.close();
  });

  for (const [name, scheme] of [["phone", "light"], ["phone-dark", "dark"]]) {
    await step(`390 px, ${scheme}: no sideways scroll, both sides reachable`, async () => {
      const { context: phone, page: small } = await open({ viewport: { width: 390, height: 844 }, colorScheme: scheme, deviceScaleFactor: 2, hasTouch: true });
      await small.getByRole("button", { name: "Book a tuning" }).click();
      await small.locator("#send-dialog[open]").waitFor();
      await small.locator("#send-yes").click();
      await idle(small);
      const wide = () => small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok((await wide()) <= 0, "visitor side scrolls sideways");
      await small.getByRole("button", { name: /Owner side/ }).click();
      await small.locator(".slip").waitFor();
      assert.ok((await wide()) <= 0, "owner side scrolls sideways");
      if (scheme === "dark") await snap(small, "5-phone-owner-dark");
      await phone.close();
    });
  }

  await step("keyboard: skip link, Enter rings, dialog starts on the safe button", async () => {
    const { context: keys, page: board } = await open();
    await board.keyboard.press("Tab");
    await board.keyboard.press("Enter");
    assert.equal(await board.evaluate(() => document.activeElement?.id), "ring");
    await board.keyboard.type("Please tune my piano. I'm Sam Okafor, sam@example.com.");
    await board.keyboard.press("Enter");
    await board.locator("#send-dialog[open]").waitFor();
    assert.equal(await board.evaluate(() => document.activeElement?.id), "send-no");
    await board.keyboard.press("Tab");
    await board.keyboard.press("Enter");
    await board.locator(".slip").waitFor();
    await keys.close();
  });

  // The partner switched off on purpose is reported by the browser; that is expected.
  const serious = problems.filter((p) => !/(agent-manifest|links)\.json|ERR_FAILED/.test(p));
  assert.deepEqual(serious, []);
  console.log(`\n${results.length} checks passed, no page errors.`);
} catch (error) {
  console.error(problems.join("\n"));
  throw error;
} finally {
  await browser.close();
  servers.forEach((server) => server.close());
}
