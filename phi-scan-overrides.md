# phi-scan bypass log

This file logs every `--allow-fixture <path>` bypass invocation of
`scripts/phi-scan.ts`. The scanner refuses an `--allow-fixture <path>` flag
UNLESS this file contains a `### <path>` subsection naming the same path. The
committed log is intentionally annoying: it discourages bypass and creates an
audit trail.

> **A LOGGED BYPASS DOES NOT BUY A CLEAN RUN, SO AN ENTRY HERE IS NOT A ROUTE TO
> GREEN.** `scripts/phi-scan.ts` runs the scan engine from
> `@cosyte/script-utils`, which refuses (exit 2) a run that withdrew a path it
> would have read, in every mode, so an attempt is recorded and refused rather
> than honored. Declare a fixture's identifiers token by token in
> `scripts/phi-allow-list.txt`, or assemble the shape at run time so the source
> never carries one.

> **The scan roots are `src/`, `test/` and `scripts/`**: the whole of `test/`,
> not `test/fixtures/`, because this repo keeps its document text inline in `.ts`
> test modules. The sweep also reads the bytes git carries at every tracked path.
> `scripts/phi-scan.ts` states the scope. Prefer a token in
> `scripts/phi-allow-list.txt` over an entry here.

## Format

Each entry is a markdown subsection:

```
### <path>

- **Date:** <YYYY-MM-DD>
- **Reason:** <one-line justification>
- **Approved by:** <committer name>
- **Expires:** <YYYY-MM-DD or "permanent">
```

## Entries

_None._ This repository bypasses no file, and no shipped invocation passes
`--allow-fixture`: not `package.json`'s `phi-scan` script, not the `pre-commit`
hook that calls it, and not any workflow under `.github/`.

The one entry this log ever carried was `test/scripts/phi-scan.test.ts`, the
scanner's own test suite, whose positive cases are necessarily real-looking
violators. It was retired rather than re-justified: the suite now assembles
those shapes at run time and puts a `${...}` substitution site at every PHI
position of its fixture documents, so the scanner is still handed real-looking
bytes while the module on disk carries none. **No detector was weakened to
achieve that, and the floor specifically was not**: an SSN shape declared
nowhere in `scripts/phi-allow-list.txt` is still a hard hit, which
`test/scripts/phi-scan.test.ts` pins directly. The cost the old entry stated in
its own words -- real PHI pasted into that file is not caught -- is paid off
rather than carried.
