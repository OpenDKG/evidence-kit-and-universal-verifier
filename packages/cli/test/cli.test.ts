import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, "../dist/index.js");
const fixture = JSON.parse(
  readFileSync(resolve(here, "../../core/test/fixtures/real/labstrail-ka-58.json"), "utf8"),
) as {
  ual: string;
  nquads: string;
  expected_root: string;
  expected_leaf_count: number;
};
const samplePack = resolve(
  here,
  "../../../apps/demo/public/fixtures/labstrail-ka-58.pack.zip",
);

function run(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
}

function tempPayload(): string {
  const dir = mkdtempSync(resolve(tmpdir(), "dkg-verify-cli-"));
  const path = resolve(dir, "public.nq");
  writeFileSync(path, fixture.nquads, "utf8");
  return path;
}

describe("dkg-verify CLI", () => {
  it("prints help", () => {
    const result = run(["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("inspect-ual");
    expect(result.stdout).toContain("verify-pack");
  });

  it("rejects verify-ual without rpc or expected-root", () => {
    const result = run([
      "verify-ual",
      fixture.ual,
      "--payload", tempPayload(),
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("requires --rpc");
  });

  it("verifies a payload offline against an expected root", () => {
    const result = run([
      "verify-ual",
      fixture.ual,
      "--payload", tempPayload(),
      "--expected-root", fixture.expected_root,
      "--json",
    ]);
    expect(result.status).toBe(0);
    const verdict = JSON.parse(result.stdout) as {
      status: string;
      verification_mode: string;
      computed_root: string;
      computed_leaf_count: number;
    };
    expect(verdict.status).toBe("local_root_match_offline");
    expect(verdict.verification_mode).toBe("offline_expected_root");
    expect(verdict.computed_root).toBe(fixture.expected_root);
    expect(verdict.computed_leaf_count).toBe(fixture.expected_leaf_count);
  });

  it("verifies a pack offline", () => {
    const result = run([
      "verify-pack", samplePack,
      "--json",
    ]);
    expect(result.status).toBe(0);
    const verdict = JSON.parse(result.stdout) as {
      status: string;
      verification_mode: string;
      checks: { on_chain_root: { ok: boolean | null } };
    };
    expect(verdict.status).toBe("pack_consistent_offline");
    expect(verdict.verification_mode).toBe("offline_pack");
    expect(verdict.checks.on_chain_root.ok).toBeNull();
  });

  it("rejects a state-index conflict with the manifest", () => {
    const result = run([
      "verify-pack", samplePack,
      "--state-index", "1",
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("conflicts with manifest.state_index");
  });

  it("rejects an invalid UAL", () => {
    const result = run([
      "inspect-ual",
      "not-a-ual",
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Invalid UAL");
  });

  it("rejects a missing pack file", () => {
    const result = run([
      "verify-pack",
      resolve(here, "does-not-exist.zip"),
    ]);
    expect(result.status).toBe(1);
  });
});
