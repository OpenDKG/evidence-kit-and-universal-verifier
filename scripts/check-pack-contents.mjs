import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const packages = [
  {
    dir: "packages/core",
    required: ["package.json", "README.md", "LICENSE", "dist/index.js", "dist/index.d.ts", "schema/dkg-verify-v1.json"],
  },
  {
    dir: "packages/cli",
    required: ["package.json", "README.md", "LICENSE", "dist/index.js"],
  },
  {
    dir: "packages/verify-proof",
    required: ["package.json", "README.md", "LICENSE", "dist/verify-proof.js", "dist/index.d.ts"],
  },
];

let failed = false;

for (const pkg of packages) {
  const directory = resolve(root, pkg.dir);
  const command = process.platform === "win32" ? "cmd.exe" : "npm";
  const args = process.platform === "win32"
    ? ["/c", "npm", "pack", "--dry-run", "--json"]
    : ["pack", "--dry-run", "--json"];
  const output = execFileSync(command, args, {
    cwd: directory,
    encoding: "utf8",
  });
  const info = JSON.parse(output)[0];
  const paths = new Set(info.files.map((file) => file.path));

  console.log(`${info.id}: ${info.files.length} files, ${(info.size / 1024).toFixed(1)} KB tarball`);
  for (const file of pkg.required) {
    if (!paths.has(file)) {
      console.error(`  MISSING ${file}`);
      failed = true;
    }
  }

  const forbidden = [...paths].filter((path) =>
    path.startsWith("src/") || path.startsWith("test/") || path.startsWith("scripts/")
  );
  if (forbidden.length > 0) {
    console.error(`  FORBIDDEN ${forbidden.join(", ")}`);
    failed = true;
  }
}

const verifyProofBundlePath = resolve(root, "packages/verify-proof/dist/verify-proof.js");
const verifyProofBytes = readFileSync(verifyProofBundlePath);
const verifyProofGzipBytes = gzipSync(verifyProofBytes).byteLength;
const maxVerifyProofGzipBytes = 200 * 1024;
console.log(
  `<verify-proof> bundle: ${(verifyProofBytes.byteLength / 1024).toFixed(1)} KB raw, ${(verifyProofGzipBytes / 1024).toFixed(1)} KB gzip (limit 200.0 KB)`,
);
if (verifyProofGzipBytes >= maxVerifyProofGzipBytes) {
  console.error(`  FAIL: verify-proof.js gzipped size (${verifyProofGzipBytes} B) exceeds 200 KB`);
  failed = true;
}
if (/c2pa_bg|@contentauth\/c2pa/i.test(verifyProofBytes.toString("utf8"))) {
  console.error("  FAIL: C2PA leaked into packages/verify-proof/dist/verify-proof.js");
  failed = true;
}

const demoAssetsDir = resolve(root, "apps/demo/dist/assets");
try {
  const mainAssets = readdirSync(demoAssetsDir).filter((name) => /^main-.*\.js$/.test(name));
  for (const name of mainAssets) {
    const content = readFileSync(resolve(demoAssetsDir, name), "utf8");
    if (/c2pa_bg\.wasm/i.test(content)) {
      console.error(`  FAIL: C2PA WASM leaked into main demo bundle ${name}`);
      failed = true;
    }
  }
} catch {
  // apps/demo/dist may not exist if only packages were built
}

if (failed) {
  console.error("FAIL: package contents or bundle gates failed.");
  process.exit(1);
}
console.log("PASS: package contents and bundle gates are release-ready.");
