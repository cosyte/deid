---
"@cosyte/deid": patch
---

The six format subpaths (`@cosyte/deid/hl7`, `/ccda`, `/fhir`, `/x12`, `/ncpdp`, and `/dicom`) now resolve their types under TypeScript's older `node10` module resolution, and every CommonJS export is a plain writable property.

`package.json` now maps each subpath in `typesVersions`, so a project whose `moduleResolution` is `node` or `node10`, which does not read `exports`, gets each subpath's declarations instead of none. Before, the CommonJS build of each entry point exposed the exports it shares with the other entry points (such as `SAFE_HARBOR_CATEGORIES` and `OUTPUT_LABEL`) as getters, so `vi.spyOn` and `jest.spyOn` threw on them; they are now writable data properties, as in a one-file build. The ESM build is unchanged. The tarball now also carries `TRADEMARKS.md`.
