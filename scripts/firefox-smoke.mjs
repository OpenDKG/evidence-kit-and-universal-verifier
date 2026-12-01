/**
 * Optional Firefox smoke test for the demo and <verify-proof> component.
 *
 * Requires a running demo (`pnpm dev:demo`) and Playwright's Firefox browser.
 * Set PLAYWRIGHT_MODULE if playwright is installed globally.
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
  console.error("Install it with `npm i -g playwright && playwright install firefox` or set PLAYWRIGHT_MODULE.");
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
  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#load-sample").click();
  await page.locator("#verify-pack").click();
  await page.locator(".verdict").waitFor({ state: "visible", timeout: 30_000 });
  const verdictText = await page.locator(".verdict").innerText();
  if (!verdictText.includes("Verified against on-chain state")) {
    throw new Error(`Firefox demo verdict was not green:\n${verdictText}`);
  }
  await page.screenshot({ path: resolve(mediaDir, "demo-firefox.png"), fullPage: true });
  console.log("PASS: Firefox demo verified on-chain.");

  await page.goto(new URL("component.html", base).toString(), { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => document.querySelector("verify-proof")?.shadowRoot?.textContent?.includes("Verified against on-chain state"),
    undefined,
    { timeout: 30_000 },
  );
  console.log("PASS: Firefox <verify-proof> verified on-chain.");
} finally {
  await browser.close();
}
