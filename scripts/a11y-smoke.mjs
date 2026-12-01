/**
 * Optional accessibility audit for the demo with axe-core.
 *
 * Requires a running demo and Playwright. Set PLAYWRIGHT_MODULE if Playwright
 * is installed globally.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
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

const here = dirname(fileURLToPath(import.meta.url));
const axePath = resolve(here, "../node_modules/axe-core/axe.min.js");
const axeSource = readFileSync(axePath, "utf8");
const base = process.env.DEMO_URL ?? "http://127.0.0.1:5173/";

const browser = await firefox.launch({ headless: true });
let failed = false;
try {
  for (const path of ["", "component.html"]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    await page.goto(new URL(path, base).toString(), { waitUntil: "networkidle" });
    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(async () => {
      return await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
      });
    });
    const violations = results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    );
    console.log(`${path || "index.html"}: ${violations.length} serious/critical violation(s)`);
    for (const violation of violations) {
      console.log(`  - [${violation.impact}] ${violation.id}: ${violation.help}`);
      for (const node of violation.nodes.slice(0, 3)) {
        console.log(`      ${node.target.join(" ")}`);
      }
    }
    if (violations.length > 0) failed = true;
    await page.close();
  }
} finally {
  await browser.close();
}

if (failed) {
  console.error("FAIL: accessibility violations found.");
  process.exit(1);
}
console.log("PASS: no serious/critical axe-core violations.");
