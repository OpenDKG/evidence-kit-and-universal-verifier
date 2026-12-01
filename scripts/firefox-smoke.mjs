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
const payloadPath = resolve(here, "../apps/demo/public/fixtures/labstrail-ka-58.nq");
const privatePackPath = resolve(here, "../apps/demo/public/fixtures/synthetic-private.pack.zip");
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
  console.log("PASS: Firefox pack mode verified on-chain.");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#pack-file").setInputFiles(privatePackPath);
  await page.locator("#pack-rpc").fill("");
  await page.locator("#verify-pack").click();
  await page.locator(".verdict.blue").waitFor({ state: "visible", timeout: 30_000 });
  const privateVerdictText = await page.locator(".verdict").innerText();
  if (!privateVerdictText.includes("Consistent with the offline pack")) {
    throw new Error(`Firefox private pack verdict was not offline:\n${privateVerdictText}`);
  }
  if (!privateVerdictText.includes("Private roots match the commitment")) {
    throw new Error(`Firefox private pack did not report inspected private roots:\n${privateVerdictText}`);
  }
  console.log("PASS: Firefox private-root pack verified offline.");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#tab-ual").click();
  await page.locator("#ual").fill("did:dkg:base:84532/0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/58");
  await page.locator("#payload-file").setInputFiles(payloadPath);
  await page.locator("#verify-ual").click();
  await page.locator(".verdict").waitFor({ state: "visible", timeout: 30_000 });
  const ualVerdictText = await page.locator(".verdict").innerText();
  if (!ualVerdictText.includes("Verified against on-chain state")) {
    throw new Error(`Firefox UAL verdict was not green:\n${ualVerdictText}`);
  }
  console.log("PASS: Firefox UAL + payload mode verified on-chain.");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#tab-fingerprint").click();
  await page.locator("#fp-ual").fill("did:dkg:base:84532/0xd701ed157232ad5e14bc4134a8d10d64d86f13b3/58");
  await page.locator("#fp-file").setInputFiles(resolve(here, "../README.md"));
  await page.locator("#fp-payload-file").setInputFiles(payloadPath);
  await page.locator("#run-fingerprint").click();
  await page.locator(".verdict.amber").waitFor({ state: "visible", timeout: 30_000 });
  const fingerprintText = await page.locator(".verdict").innerText();
  if (!fingerprintText.includes("No digest literal in the verified KA")) {
    throw new Error(`Firefox fingerprint UI did not report a negative result:\n${fingerprintText}`);
  }
  console.log("PASS: Firefox fingerprint tab verified the KA and reported no digest.");

  await page.goto(new URL("component.html", base).toString(), { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => document.querySelector("verify-proof")?.shadowRoot?.textContent?.includes("Verified against on-chain state"),
    undefined,
    { timeout: 30_000 },
  );
  console.log("PASS: Firefox <verify-proof> verified on-chain.");

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(base, { waitUntil: "networkidle" });
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  if (overflow) throw new Error("Mobile layout has horizontal overflow.");
  await mobile.locator("#dropzone").waitFor({ state: "visible" });
  await mobile.screenshot({ path: resolve(mediaDir, "demo-mobile.png"), fullPage: true });
  await mobile.close();
  console.log("PASS: mobile viewport has no horizontal overflow.");
} finally {
  await browser.close();
}
