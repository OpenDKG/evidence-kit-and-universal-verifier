/**
 * Optional C2PA smoke test. Requires a running demo and Playwright Firefox.
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const modulePath = process.env.PLAYWRIGHT_MODULE ?? "playwright";
let firefox;
try {
  ({ firefox } = require(modulePath));
} catch (error) {
  console.error(`Could not load Playwright from ${modulePath}.`);
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const base = process.env.DEMO_URL ?? "http://127.0.0.1:5173/";
const here = dirname(fileURLToPath(import.meta.url));
const mediaDir = resolve(here, "../docs/media");
mkdirSync(mediaDir, { recursive: true });

const browser = await firefox.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#tab-c2pa").click();
  await page.locator("#load-c2pa-sample").click();
  await page.locator(".verdict").waitFor({ state: "visible", timeout: 90_000 });
  const text = await page.locator(".verdict").innerText();
  await page.screenshot({ path: resolve(mediaDir, "demo-c2pa.png"), fullPage: true });

  if (!text.includes("C2PA manifest found")) {
    throw new Error(`C2PA result did not report a manifest:\n${text}`);
  }
  if (!text.includes("Signature valid") && !text.includes("trust list not configured")) {
    throw new Error(`C2PA result did not report a valid signature state:\n${text}`);
  }
  console.log("PASS: C2PA manifest read in Firefox.");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#tab-c2pa").click();
  await page.locator("#c2pa-trust").check();
  await page.locator("#load-c2pa-sample").click();
  await page.locator(".verdict").waitFor({ state: "visible", timeout: 120_000 });
  const trustText = await page.locator(".verdict").innerText();
  await page.screenshot({ path: resolve(mediaDir, "demo-c2pa-trust.png"), fullPage: true });
  if (!trustText.includes("signer not in the configured trust list")) {
    throw new Error(`C2PA trust result did not report an untrusted signer:\n${trustText}`);
  }
  if (!trustText.includes("SIGNINGCREDENTIAL.UNTRUSTED")) {
    throw new Error(`C2PA trust result did not include the untrusted validation code:\n${trustText}`);
  }
  console.log("PASS: C2PA trust evaluation reports the untrusted signer.");

  if (errors.length > 0) console.log(`Console errors: ${errors.join(" | ")}`);
} finally {
  await browser.close();
}
