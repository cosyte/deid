# AGENTS.md

`@cosyte/deid` is our de-identification library for Node.js and TypeScript, published to npm under
MIT. It takes a document parsed by one of the `@cosyte/*` parsers (HL7 v2, C-CDA, FHIR R4, X12,
NCPDP Telecom, and DICOM) and returns a copy transformed per the configured policy, plus a value-free
manifest of what was done where. It has zero runtime dependencies.

## Build and test

Use Node.js 22.22.2 or later (the floor `@cosyte/process` sets for the dev tools; the package itself
runs on any Node 22) and the pnpm version that `packageManager` in `package.json` pins: run
`corepack enable pnpm --install-directory <dir>` and put `<dir>` first on `PATH`. A newer pnpm
refuses the frozen install, and the tests start a bare `pnpm` for their one build.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## The gate

Run these from the repository root before you push, in the order CI runs them: the `ci / verify`
job first, then the jobs beside it, then the other workflows. The comment above each group names
the job. CI also runs `verify` on Node 22, 24, and 26 on Linux, Windows, and macOS, and the suite
under Bun and Deno (`bun --bun run test` and `deno task test`, local only if you have them). The
`peers (lowest)` job, CI only, installs the lowest release each parser peer range admits and runs
`pnpm test` on it. Read which checks are required with
`gh api repos/cosyte/deid/rules/branches/main`.

```sh
# ci / verify
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm phi-scan
pnpm test
pnpm test:coverage
pnpm build
pnpm attw
# ci / coverage-ratchet (after test:coverage)
pnpm quality:check --base origin/main
# ci / mutation (pull requests only)
pnpm mutate changed --base origin/main
pnpm quality:mutation --base origin/main
# ci / scaling-gate
pnpm test:perf
# examples (after build)
pnpm examples
# documents
pnpm check:readme
pnpm check:claude-card
pnpm check:catalog
pnpm check:process
pnpm check:docs-content
pnpm check:docs-reference
# smoke (after build)
pnpm smoke
# test-selection
pnpm check:test-selection
# no-emdash and no-internal-refs (run the dash gate after git add: it reads tracked files)
pnpm check:no-emdash
pnpm check:no-internal-refs
```

## Rules

- Synthetic data only. Every document this library handles carries a patient's identity: never put
  a real patient's data in a test, a fixture, an example, an issue, or a log. `pnpm phi-scan` runs
  on every commit and in CI, and it is a floor, not proof.
- `docs-content/api/` is generated from the TSDoc of every entry point in `exports`. After a change
  to a public export or its comment, run `pnpm docs:reference` and commit the pages.
- `release/public-api.json` and `release/public-api-<subpath>.json` record the export surface of
  the root and each of the six format subpaths, and `test/scripts/api-surface.test.ts` fails when a
  fresh build differs. After an intended change, run `pnpm build`, then
  `pnpm api-surface --all --write`, and review the diff.
- A change to anything in the npm tarball (`src/`, `README.md`, or a `package.json` field npm
  shows) adds a changeset (`pnpm changeset`). `.changeset/README.md` says how to write one.
- A floor in `quality-floor.json` only rises. Raise it with `pnpm quality:raise` after a full
  mutation run (`pnpm mutate:full`), in a pull request of its own.
- Every property runs through `test/_helpers/property.ts` and passes no case count of its own.
- No em or en dashes anywhere, commit messages included.
- Explanation of how something works belongs in `docs-content/`, not in this file or in
  `CLAUDE.md`: they hold commands and rules. How we test is `docs-content/testing-and-quality.md`,
  and how we measure speed is `docs-content/performance.md`.

## Contributing

`CLAUDE.md` holds the rules that bind changes here and the failure behind each. The organization's
[contributing guide](https://github.com/cosyte/.github/blob/main/CONTRIBUTING.md) covers the rest.
