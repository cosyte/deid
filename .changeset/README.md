# Changesets

This folder is managed by [Changesets](https://github.com/changesets/changesets). Changesets drives
the **version bump**, the **publish**, and the **changelog** for `@cosyte/deid`: `config.json` names
a `changelog` generator, so a release writes its own version heading and its own entries into
`CHANGELOG.md`.

**The changeset summary you write here IS the changelog entry a reader sees.** So:

- **Do not hand-edit `CHANGELOG.md`.** Record a change by adding a changeset. Everything under
  `## Released before this file was generated` is frozen history from before generation was turned
  on, and `test/scripts/changelog-generation.test.ts` pins it byte for byte; editing it reds that
  gate. Never reintroduce an `[Unreleased]` heading: a release prepends **above** it, so shipped
  content would sit under "Unreleased" permanently, inside the tarball.
- **Never open a summary line at column 0 with a `#` heading.** Continuation lines are indented by
  two spaces, exactly a list item's content column, so the heading renders as a permanent extra
  heading inside the published release section. Use an inline code span instead.
- **The first sentence becomes the public release bullet**, so make it stand on its own, and keep
  internal identifiers out of it.

Add a changeset for every change to something in the npm tarball: `src/`, `README.md`, or a
`package.json` field npm shows. A change to `docs-content/`, tests, CI, or scripts gets none, and an
empty changeset is never written:

```bash
pnpm changeset
```

Pick **patch**, always: an addition, a fix, a new export or code, and a breaking change are all
patches. A minor or a major is never picked here. The summary says, for a user of the package, what
the change did before and what it does now.

- **The first sentence is at most 400 characters.** The release refuses a longer one after the
  version pull request has merged, so a long sentence costs a revert.
- **A change a caller must act on** (a renamed or removed export or code, a narrowed input) adds a
  paragraph that opens `What a caller must change:` and says what to edit. A change that needs
  nothing from callers carries no marker at all. Adding a warning or error code needs nothing from
  callers.
