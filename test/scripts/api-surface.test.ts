/**
 * The export-surface records under `release/` agree with a fresh build of the declarations, one
 * record per entry point, and the check names a drift without rewriting anything.
 *
 * The check is `cosyte-api-surface` from `@cosyte/script-utils`, the package script `api-surface`
 * runs. The declarations are built by the real `tsup` with this repository's config into a
 * throwaway directory, so the test never reads a `dist/` left over from another run and never
 * clobbers one.
 *
 * SECURITY: every subprocess call uses spawnSync with array args. No exec, no shell form.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "..", "..");
/** The bin, read from the package's own `bin` map and run with this Node, never a shell shim. */
const BIN = sharedBin("cosyte-api-surface");
/** A build plus a script run are well over the suite's default timeout. */
const TIMEOUT = 180_000;

/** The six format subpaths, each built to `<name>/index.d.ts` and recorded on its own. */
const SUBPATHS = ["hl7", "ccda", "fhir", "x12", "ncpdp", "dicom"] as const;

/** Each entry point, with the declarations it builds and the record that holds them. */
const ENTRIES = [
  {
    entry: "index",
    declarations: "index.d.ts",
    record: join(REPO_ROOT, "release", "public-api.json"),
  },
  ...SUBPATHS.map((name) => ({
    entry: name,
    declarations: join(name, "index.d.ts"),
    record: join(REPO_ROOT, "release", `public-api-${name}.json`),
  })),
];

/**
 * The `tsup` that `pnpm build` runs, from `@cosyte/process`, which owns the build tool, read from
 * tsup's own `bin` field rather than a shell shim.
 */
function tsupBin(): string {
  const fromProcess = createRequire(
    createRequire(import.meta.url).resolve("@cosyte/process/package.json"),
  );
  const manifestPath = fromProcess.resolve("tsup/package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { bin?: { tsup?: string } };
  const entry = manifest.bin?.tsup;
  if (entry === undefined) throw new Error(`${manifestPath} declares no tsup bin`);
  return join(dirname(manifestPath), entry);
}

/** A bin of `@cosyte/script-utils`, as its manifest names it. */
function sharedBin(name: string): string {
  // The package exports no `./package.json`, so its manifest is found beside its main entry.
  const manifestPath = join(
    dirname(createRequire(import.meta.url).resolve("@cosyte/script-utils")),
    "package.json",
  );
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    bin?: Record<string, string>;
  };
  const entry = manifest.bin?.[name];
  if (entry === undefined) throw new Error(`${manifestPath} declares no ${name} bin`);
  return join(dirname(manifestPath), entry);
}

let out: string;

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "api-surface-"));
  const build = spawnSync(process.execPath, [tsupBin(), "--out-dir", out], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: TIMEOUT,
  });
  expect(build.status, `${build.stdout ?? ""}${build.stderr ?? ""}`).toBe(0);
}, TIMEOUT);

afterAll(() => {
  rmSync(out, { recursive: true, force: true });
});

/** Run the check for one entry point against the fresh build, with a record of its own choice. */
function check(
  entry: string,
  declarations: string,
  record: string,
): { status: number | null; output: string } {
  const r = spawnSync(
    process.execPath,
    [BIN, "--entry", entry, "--declarations", join(out, declarations), "--inventory", record],
    { cwd: REPO_ROOT, encoding: "utf8", timeout: TIMEOUT },
  );
  return { status: r.status, output: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

describe("the export-surface records", () => {
  it("cover every entry point `package.json` exports", () => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
    };
    const exported = Object.keys(manifest.exports)
      .filter((key) => key !== "./package.json")
      .map((key) => (key === "." ? "index" : key.slice(2)));
    expect(ENTRIES.map(({ entry }) => entry)).toEqual(exported);
  });

  for (const { entry, declarations, record } of ENTRIES) {
    it(`match a fresh build of the ${entry} entry point`, { timeout: TIMEOUT }, () => {
      const r = check(entry, declarations, record);
      expect(r.status, r.output).toBe(0);
    });
  }

  it("NEGATIVE CONTROL: name a drift and rewrite nothing", { timeout: TIMEOUT }, () => {
    const first = ENTRIES[0];
    if (first === undefined) throw new Error("no entry point to drift");
    const { entry, declarations, record } = first;
    const parsed = JSON.parse(readFileSync(record, "utf8")) as {
      exports: { name: string }[];
      exportCount: number;
    };
    const [dropped, ...kept] = parsed.exports;
    const copy = join(out, "drifted.json");
    const drifted = `${JSON.stringify({ ...parsed, exports: kept, exportCount: kept.length }, null, 2)}\n`;
    writeFileSync(copy, drifted);
    const r = check(entry, declarations, copy);
    expect(r.status, r.output).toBe(1);
    expect(r.output).toContain(`added:   ${dropped?.name ?? ""}`);
    expect(readFileSync(copy, "utf8")).toBe(drifted);
  });
});
