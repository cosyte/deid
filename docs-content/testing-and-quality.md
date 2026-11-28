---
id: testing-and-quality
title: Testing and quality
sidebar_label: Testing and quality
description: "How we test @cosyte/deid: unit tests, the zero-leak and over-scrub corpus, property-based tests, fuzzing, doc samples and the PHI scan, and what each misses."
---

# Testing and quality

This page describes how we test `@cosyte/deid`, what each technique catches, and what it cannot.
The shared rules every Cosyte package follows (the coverage and mutation floors, the property-based
runners, what a pull request must prove) are written down in the testing standard in
[cosyte/config's decision records](https://github.com/cosyte/config/tree/main/documentation/decisions).
The numbers for the current release are in [Current numbers](#current-numbers) below.

A de-identifier fails in two directions, and we test both. An identifier that survives the pass, or
that the manifest never mentions, cannot be recalled once the output is shared. A clinical value
scrubbed by mistake destroys data a clinician relies on. So most of what follows checks what the
output holds, not only that the pass did not throw.

## What we run, and what each technique catches

| Technique                      | What it catches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | What it cannot catch                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit tests                     | each documented behavior and each failure path of the core and the six format adapters, run against the source                                                                                                                                                                                                                                                                                                                                                                                                                                                | an input nobody thought to write down                                                                                                                                    |
| The leak and over-scrub corpus | an identifier that survives a pass, in the serialized output or in the manifest, across all six adapters; and a clinical value the pass removed. Each seeded synthetic sentinel is first shown present in the input, and one injected back into the output is shown to be caught, so a green run is not an empty search                                                                                                                                                                                                                                       | an identifier at a position no fixture seeds; behavior on real traffic, since every fixture is synthetic                                                                 |
| The generated leak property    | a value in a shape a rule did not expect, kept verbatim: for each of the six adapters, a document built from generated parts (the HL7 v2 and X12 parsers' own arbitraries, and our generators for the other four) carries tagged synthetic values at generated positions and in generated shapes, and each must be removed from the output and the manifest, or counted on `unexaminedResiduals` at its own position. Each value is first shown present in the input, a run that places none fails, and one put back into a real output is shown to be caught | a shape the generators do not write; a value kept on purpose because it has its position's shape, which the [limitations](./limitations.md#generated-leak-property) list |
| Property-based tests           | a whole class of generated input breaking a stated rule: no seeded sentinel survives, the manifest carries no value, the input is never mutated, the same patient's date shifts to the same value in every pass and intervals are kept, the key never appears in the output                                                                                                                                                                                                                                                                                   | a rule nobody stated; a case outside the cases run; a gap in what the generators produce                                                                                 |
| Fuzzing                        | a leak or a hang on damaged input: random truncations of each of the HL7 v2, X12 and NCPDP fixtures, run through parse and de-identify, leak no full seeded sentinel, and random single-character replacements of each end in a result or a bounded refusal                                                                                                                                                                                                                                                                                                   | a wrong but plausible result, unless a property states what right is                                                                                                     |
| Coverage gate                  | code no test runs: lines, branches, functions and statements, held at a floor for the whole of `src/`, and on their own for the transforms and each of the six format adapters                                                                                                                                                                                                                                                                                                                                                                                | a test that runs code without checking what it returns                                                                                                                   |
| Test-selection check           | a change to the test configuration that silently stops a suite from running: it compares the test files that exist with the ones the runner selects, and reds on a shortfall                                                                                                                                                                                                                                                                                                                                                                                  | a test that runs and asserts nothing                                                                                                                                     |
| Mutation testing               | a test that runs code but would not notice it changing: StrykerJS changes the source one small edit (a mutant) at a time and the suite must fail on each                                                                                                                                                                                                                                                                                                                                                                                                      | a mutant that changes nothing a caller can see; code no test reaches, which the coverage gate catches instead                                                            |
| Doc samples                    | a documentation sample that no longer matches the code: every TypeScript sample on these pages is compiled against the built package's types and run against it, and its `// =>` values are checked                                                                                                                                                                                                                                                                                                                                                           | prose that is wrong beside a sample that is right                                                                                                                        |
| Examples and the smoke test    | an example program in `examples/` that no longer runs against the built package; a published subpath that fails to load in ESM or CommonJS                                                                                                                                                                                                                                                                                                                                                                                                                    | anything the examples and the smoke test do not call                                                                                                                     |
| PHI scan                       | a realistic patient identifier in a fixture or a staged file, checked against a declared allow-list of synthetic values                                                                                                                                                                                                                                                                                                                                                                                                                                       | an identifier in a format it does not know; it detects after a write, it does not prevent one                                                                            |

## How each one runs

- **Unit tests, the corpus, properties, fuzzing and doc samples** run in one Vitest suite on every
  pull request and on `main`, on Linux, Windows and macOS on Node 22, 24 and 26, and under Bun and Deno.
  Every property and fuzz target runs 100 cases there and 10,000 in a nightly workflow, and
  draws a new seed on every run, so a run can find a case an earlier run missed. Each prints its seed
  before it runs; `COSYTE_PROPERTY_RUNS` sets the case count, and a failure prints the
  `COSYTE_PROPERTY_SEED` and `COSYTE_PROPERTY_PATH` that replay it, already shrunk. Every property
  runs through `test/_helpers/property.ts`, which reads those settings, so no property passes a case
  count of its own. The nightly runs are `nightly-properties.yml` (`pnpm test:property`, every
  property but the generated leak property) and `leak-property.yml` (the generated leak property).
- **The generated leak property** runs about 100 cases per adapter in that suite, and 10,000 per
  adapter in a nightly workflow of its own. Its values come in a long form (11 capitals and digits) and
  three short letter-only forms shaped like a code, a surname and a hyphenated name, so a check that
  keeps any short run of letters is found too. Each value's position is read back from the parsed
  input, and each keep it pins is matched on the shape the input gives it, never on where the
  generator meant to put it.
- **The coverage gate** runs with the suite. Its floor is `quality-floor.json`: a floor that is not
  met fails the pull request, and a floor only rises: a line no input can reach carries a comment
  naming why, never a lower number. A pull request's changed lines must all have run.
- **Mutation testing** runs on every pull request over the source files it changes, and every
  mutant in its changed lines must be killed. The full run, over every source file, runs twice a
  week (`weekly-mutation.yml`, in eight shards) and holds the whole score to the floor in
  `quality-floor.json`, which only rises: a floor is raised with `pnpm quality:raise` after a full
  run. Mutation runs the suite of `vitest.mutation.config.ts`: the suite without the tests that
  build the package, compile the examples, or test this repository's own tooling, and every
  property in it runs from one fixed seed, so two runs of the same code give the same score.
- **The test-selection check, the examples and the smoke test** run as their own CI jobs on every
  pull request, against the built package.
- **Both ends of each parser range.** The suite above runs on the parser releases the lockfile pins.
  A separate job installs all six parsers at the lowest release each peer range admits, on every pull
  request, and at the highest published one as well on every change to `main` and each night, and
  runs the whole suite on each. Each range starts at a release that job passes on, and the latest
  end fails when the release npm installs today falls outside a range. The latest end does not run
  on a pull request, so a parser release cannot turn every open pull request red at once.
- **The PHI scan** runs on every commit (a pre-commit hook) and in CI.

## Run them yourself

```bash
pnpm install --frozen-lockfile
pnpm test                    # unit tests, the corpus, properties, fuzzing and doc samples
pnpm test:coverage           # the same suite with the coverage gate
pnpm exec vitest run test/corpus/leak-corpus.test.ts   # the leak and over-scrub corpus alone
COSYTE_PROPERTY_RUNS=10000 pnpm exec vitest run test/leak-property   # the generated leak property, nightly size
COSYTE_PROPERTY_RUNS=10000 pnpm test:property   # every other property, nightly size
pnpm test:coverage && pnpm quality:check   # the coverage against quality-floor.json
pnpm mutate changed --base origin/main && pnpm quality:mutation --base origin/main   # mutants in a change
pnpm mutate:full && pnpm quality:raise --skip coverage   # the full mutation run, then raise the floor
pnpm check:test-selection    # every test file is one the runner selects
pnpm build && pnpm examples  # the example programs, against the built package
pnpm smoke                   # every published subpath in ESM and CommonJS (after a build)
pnpm phi-scan                # the PHI scan over the repository
```

## Current numbers

The numbers for this section are measured on `main` at each release and filled in when the release
is built. They are never typed by hand.
