import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

if (failed) {
  console.error("FAIL: package contents are incomplete or leak source/test files.");
  process.exit(1);
}
console.log("PASS: package contents are release-ready.");
