import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { inject } from "vitest";

const root = join(import.meta.dirname, "..", "..");

/** The longest the build may take. Every hook that awaits `sharedBuild` allows at least 120 s. */
const BUILD_BUDGET = 110_000;
/** The longest a file waits for another file's build: past the budget, its worker has died. */
const WAIT_BUDGET = BUILD_BUDGET + 5_000;

/** Start `pnpm build` and return why it failed, or an empty string when it did not. */
function build(): string {
  // Through a shell on Windows only, where `pnpm` is a `.cmd` file a process cannot start without
  // one. The command and its arguments are fixed here, so the shell reads nothing from outside.
  const run = spawnSync("pnpm", ["build"], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: BUILD_BUDGET,
  });
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  process.stdout.write(output);
  if (run.status === 0) return "";
  const reason = run.error?.message ?? `exit code ${String(run.status)}`;
  return `\`pnpm build\` failed (${reason}), so no test can read the built package.\n${output}`;
}

/**
 * Build the package into `dist/` once per test run, and wait until that build is done.
 *
 * Call it in a `beforeAll` of every test file that reads `dist/`. The first file to call builds and
 * the others wait for it, so two workers never write to `dist/` at once. The build always runs: a
 * `dist/` left by an earlier run is replaced, never trusted. When the build fails, every file that
 * calls this fails with the build's output.
 *
 * A test that needs another build, or that changes what was built, makes its own copy in a folder
 * of its own.
 */
export async function sharedBuild(): Promise<void> {
  const record = inject("sharedBuildRecord");
  const result = join(record, "result.txt");
  // Creating a folder succeeds for one caller only, on every system, so it picks the builder.
  let first = true;
  try {
    mkdirSync(join(record, "claimed"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    first = false;
  }
  if (first) {
    // Renamed into place, so a waiting file never reads half a result.
    writeFileSync(`${result}.part`, build());
    renameSync(`${result}.part`, result);
  }
  const deadline = Date.now() + WAIT_BUDGET;
  while (!existsSync(result)) {
    if (Date.now() > deadline) {
      throw new Error("The test file that was building the package stopped before it finished.");
    }
    await sleep(50);
  }
  const failure = readFileSync(result, "utf8");
  if (failure !== "") throw new Error(failure);
}
