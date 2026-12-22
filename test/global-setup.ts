import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** This run's own folder, empty when the run starts, where its one build is recorded. */
    readonly sharedBuildRecord: string;
  }
}

/**
 * Give each run an empty folder in which `test/_helpers/shared-build.ts` records the run's one
 * build. Nothing is built here, so a run of files that read no build pays for none.
 *
 * The folder is new for each run and is emptied before a watch mode rerun, so a record always means
 * that `dist/` was built from the source as it is in this run.
 */
export default function setup(project: TestProject): () => void {
  const record = mkdtempSync(join(tmpdir(), "shared-build-"));
  const remove = (): void => {
    rmSync(record, { recursive: true, force: true });
  };
  project.provide("sharedBuildRecord", record);
  project.onTestsRerun(() => {
    remove();
    mkdirSync(record);
  });
  return remove;
}
