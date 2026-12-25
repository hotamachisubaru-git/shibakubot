import { expect, test } from "bun:test";
import path from "node:path";

test("ephemeral menus and panels use their interaction webhook for cleanup", () => {
  // Isolate module mocks from the other runtime tests.
  const result = Bun.spawnSync([
    process.execPath,
    path.join(import.meta.dir, "fixtures", "menu-cleanup-probe.ts"),
  ], { cwd: path.join(import.meta.dir, "..") });
  expect(result.stderr.toString()).toBe("");
  expect(result.stdout.toString()).toContain("menu cleanup checks passed");
  expect(result.exitCode).toBe(0);
});
