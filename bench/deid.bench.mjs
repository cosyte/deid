// Benchmarks for @cosyte/deid, on @cosyte/bench, against the built entries a consumer imports.
//
// A reading of this build (throughput, latency p50/p95/p99, allocations, peak heap, a long run for
// leaks, and the cold import with every file it loads and its gzip size):
//   pnpm build && pnpm bench:reading --out bench-results/reading.json
// One format only (its benchmarks are named `<format> ...`):
//   pnpm bench:reading --only "HL7 v2: text in, text out" --only "HL7 v2: adapter on a parsed model"
// A base against head comparison, the base built in another checkout:
//   pnpm bench:compare --base <base checkout>/bench/target.mjs --head bench/target.mjs
// The budgets, read from a reading, and the profile (peak memory with Buffers counted, single-call
// time and throughput at every size, and a CPU and heap profile of the hottest paths):
//   pnpm bench:budgets bench-results/reading.json
//   pnpm bench:profile --out bench-results/profile
// The cold import of each published entry on its own:
//   pnpm bench:imports
// On a pull request CI runs the comparison in its bench-compare job, and the Bench workflow takes a
// reading and a profile on a GitHub-hosted runner. Both are advisory: they post their numbers and
// fail nothing.
//
// The suite is handed the module under test rather than importing it, so one file measures both
// builds. That module is bench/target.mjs, which gathers this package's subpath entries and the
// parsers beside them. Every input is synthetic and built in code by bench/shapes.mjs: no file is
// read.

import { Buffer } from "node:buffer";

import { defineBenchmark, defineSuite } from "@cosyte/bench";

import {
  ccdaDocument,
  ctImage,
  enhancedCt,
  fhirBundle,
  fhirPatient,
  hl7Batch,
  hl7Message,
  locusModel,
  ncpdpBatch,
  ncpdpClaim,
  x12Claims,
} from "./shapes.mjs";

/**
 * The keyed policy a research extract runs: names, MRNs and accounts pseudonymized, dates shifted,
 * SSNs hashed, so the engine's HMAC paths are measured beside the Safe Harbor default.
 */
function keyedOptions(pkg) {
  const C = pkg.deid.SAFE_HARBOR_CATEGORIES;
  return {
    policy: pkg.deid.defineDeidPolicy({
      name: "bench-keyed",
      transforms: {
        [C.NAMES]: "pseudonymize",
        [C.MRN]: "pseudonymize",
        [C.ACCOUNT]: "pseudonymize",
        [C.DATES]: "date-shift",
        [C.SSN]: "hash",
      },
    }),
    context: pkg.deid.createDeidContext({
      key: "bench-synthetic-hmac-key-0123456789",
      patientId: "bench",
    }),
  };
}

/** De-identify every message of an HL7 v2 batch and write each back: what a batch consumer does. */
export function deidentifyHl7Batch(pkg, text) {
  const out = [];
  for (const entry of pkg.hl7.splitBatch(text).messages) {
    // A message the parser refuses is not transformed; the shapes never carry one. The wire the
    // adapter wrote is `hl7`; a build from before it existed is written here instead.
    if (entry.ok) {
      const result = pkg.deidHl7.deidentifyHl7(entry.message);
      out.push(result.hl7 ?? result.document.toString());
    }
  }
  return out.join("");
}

/** The transmissions of an NCPDP Telecom batch, one a line; a blank line is not a transmission. */
export function telecomLines(text) {
  return text.split("\n").filter((line) => line.length > 0);
}

/** De-identify every transmission of an NCPDP Telecom batch and write each back, one a line. */
export function deidentifyTelecomBatch(pkg, text) {
  const out = [];
  for (const line of telecomLines(text))
    out.push(pkg.deidNcpdp.deidentifyTelecomString(line).telecom);
  return `${out.join("\n")}\n`;
}

// Each format at the size a feed sends all day, then at sizes well past it. `inputs` keeps a pass
// at the small sizes from being one input repeated. `bytes` is the size of the input as text or as
// a file. The pull request comparison runs only the sizes marked `compare`: it runs every case 24
// times in fresh processes inside a 600 second budget shared by the whole suite.
//
// `entry` is the published subpath the format's adapter ships in.
//
// `parserAlone` is the same text in and text out with no de-identification between: the parser
// reads the input and writes it back. Read beside the other two, it says how much of a pass's time
// and peak heap is the parser's and how much is the adapter's on top.
export const FORMATS = [
  {
    name: "HL7 v2",
    entry: "./hl7",
    sizes: [
      { label: "1 ORU^R01, 1.6 KiB", inputs: 64, build: (i) => hl7Message(i), compare: true },
      { label: "batch of 100, 160 KiB", inputs: 1, build: (i) => hl7Batch(i, 100) },
      { label: "batch of 1,000, 1.6 MiB", inputs: 1, build: (i) => hl7Batch(i, 1_000) },
    ],
    // Text in, text out: split the batch, parse, de-identify and write each message.
    endToEnd: (pkg) => (text) => deidentifyHl7Batch(pkg, text),
    parserAlone: (pkg) => (text) => {
      let out = "";
      for (const entry of pkg.hl7.splitBatch(text).messages) {
        if (entry.ok) out += entry.message.toString();
      }
      return out;
    },
    // The parsed messages, kept per input, so the adapter's own cost is timed alone.
    parse: (pkg, text) => pkg.hl7.splitBatch(text).messages.map((e) => e.message),
    adapter: (pkg) => (messages) => {
      let n = 0;
      for (const m of messages) n += pkg.deidHl7.deidentifyHl7(m).manifest.length;
      return n;
    },
  },
  {
    name: "FHIR R4",
    entry: "./fhir",
    sizes: [
      { label: "1 Patient, 1 KiB", inputs: 64, build: (i) => fhirPatient(i), compare: true },
      { label: "Bundle of 100, 60 KiB", inputs: 1, build: (i) => fhirBundle(i, 100) },
      { label: "Bundle of 1,000, 600 KiB", inputs: 1, build: (i) => fhirBundle(i, 1_000) },
      { label: "Bundle of 10,000, 5.8 MiB", inputs: 1, build: (i) => fhirBundle(i, 10_000) },
    ],
    endToEnd: (pkg) => (text) => pkg.deidFhir.deidentifyFhirJson(text).json,
    parserAlone: (pkg) => (text) =>
      pkg.fhir.serializeResource(pkg.fhir.parseResource(text).resource),
    parse: (pkg, text) => pkg.fhir.parseResource(text).resource,
    adapter: (pkg) => (resource) => pkg.deidFhir.deidentifyFhir(resource).manifest.length,
  },
  {
    name: "C-CDA",
    entry: "./ccda",
    sizes: [
      { label: "10 results, 11 KiB", inputs: 16, build: (i) => ccdaDocument(i, 10), compare: true },
      { label: "100 results, 68 KiB", inputs: 1, build: (i) => ccdaDocument(i, 100) },
      { label: "1,000 results, 640 KiB", inputs: 1, build: (i) => ccdaDocument(i, 1_000) },
    ],
    endToEnd: (pkg) => (text) =>
      pkg.deidCcda.deidentifyCcda(pkg.ccda.parseCcda(text)).document.toString(),
    parserAlone: (pkg) => (text) => pkg.ccda.parseCcda(text).toString(),
    parse: (pkg, text) => pkg.ccda.parseCcda(text),
    adapter: (pkg) => (doc) => pkg.deidCcda.deidentifyCcda(doc).manifest.length,
  },
  {
    name: "X12 837P",
    entry: "./x12",
    sizes: [
      { label: "1 claim, 1 KiB", inputs: 64, build: (i) => x12Claims(i, 1), compare: true },
      { label: "100 claims, 56 KiB", inputs: 1, build: (i) => x12Claims(i, 100) },
      { label: "1,000 claims, 560 KiB", inputs: 1, build: (i) => x12Claims(i, 1_000) },
      { label: "5,000 claims, 2.7 MiB", inputs: 1, build: (i) => x12Claims(i, 5_000) },
    ],
    endToEnd: (pkg) => (text) => pkg.deidX12.deidentifyX12String(text).x12,
    parserAlone: (pkg) => (text) => pkg.x12.serializeX12(pkg.x12.parseX12(text)),
    parse: (pkg, text) => pkg.x12.parseX12(text),
    adapter: (pkg) => (interchange) => pkg.deidX12.deidentifyX12(interchange).x12,
  },
  {
    name: "NCPDP Telecom",
    entry: "./ncpdp",
    sizes: [
      { label: "1 B1 claim, 0.4 KiB", inputs: 64, build: (i) => ncpdpClaim(i), compare: true },
      { label: "batch of 1,000, 384 KiB", inputs: 1, build: (i) => ncpdpBatch(i, 1_000) },
      { label: "batch of 10,000, 3.7 MiB", inputs: 1, build: (i) => ncpdpBatch(i, 10_000) },
    ],
    // Text in, text out: each transmission of the batch parsed, de-identified and written.
    endToEnd: (pkg) => (text) => deidentifyTelecomBatch(pkg, text),
    parserAlone: (pkg) => (text) =>
      `${telecomLines(text)
        .map((line) =>
          pkg.ncpdp.serializeTelecom(pkg.ncpdp.parseTelecom(line), { normalize: true }),
        )
        .join("\n")}\n`,
    parse: (pkg, text) => telecomLines(text).map((line) => pkg.ncpdp.parseTelecom(line)),
    adapter: (pkg) => (transactions) => {
      let n = 0;
      for (const tx of transactions) n += pkg.deidNcpdp.deidentifyTelecom(tx).manifest.length;
      return n;
    },
  },
  {
    name: "DICOM",
    entry: "./dicom",
    sizes: [
      { label: "CT slice, 514 KiB", inputs: 4, build: (i) => ctImage(i), compare: true },
      { label: "Enhanced CT, 20 frames, 10 MiB", inputs: 1, build: (i) => enhancedCt(i, 20) },
      { label: "Enhanced CT, 200 frames, 100 MiB", inputs: 1, build: (i) => enhancedCt(i, 200) },
    ],
    endToEnd: (pkg) => (bytes) => pkg.deidDicom.deidentifyDicomBuffer(bytes).bytes,
    parserAlone: (pkg) => (bytes) =>
      pkg.dicom.serializeDicom(pkg.dicom.parseDicom(bytes), { normalize: true }),
    parse: (pkg, bytes) => pkg.dicom.parseDicom(bytes),
    adapter: (pkg) => (dataset) => pkg.deidDicom.deidentifyDicom(dataset).manifest.length,
  },
];

/** The policy engine on the format-agnostic locus model, at a message's loci and far past it. */
export const ENGINE_SIZES = [
  { label: "16 loci", inputs: 64, loci: 16, compare: true },
  { label: "1,000 loci", inputs: 4, loci: 1_000 },
  { label: "100,000 loci", inputs: 1, loci: 100_000 },
];

function byteLength(input) {
  return typeof input === "string" ? Buffer.byteLength(input) : input.length;
}

/**
 * One input: its text or bytes, in an object so a parsed model can be cached against it rather
 * than against a string.
 */
function sizes(format) {
  return format.sizes.map((size) => ({
    label: size.label,
    compare: size.compare ?? false,
    build: () => {
      const inputs = Array.from({ length: size.inputs }, (_v, i) => ({ raw: size.build(i) }));
      return { inputs, bytes: inputs.reduce((n, x) => n + byteLength(x.raw), 0) };
    },
  }));
}

/**
 * The parsed model of an input, parsed once and kept, so the adapter benchmark times only the
 * adapter. The warmup runs every input many times before any sample is taken, so no sample
 * includes that parse. The adapters never change their input.
 */
function modelOf(format, pkg) {
  const models = new WeakMap();
  return (x) => {
    let model = models.get(x);
    if (model === undefined) {
      model = format.parse(pkg, x.raw);
      models.set(x, model);
    }
    return model;
  };
}

function engineSizes() {
  return ENGINE_SIZES.map((size) => ({
    label: size.label,
    compare: size.compare ?? false,
    build: () => {
      const inputs = Array.from({ length: size.inputs }, (_v, i) => locusModel(i, size.loci));
      return {
        inputs,
        bytes: inputs.reduce((n, model) => n + Buffer.byteLength(JSON.stringify(model)), 0),
      };
    },
  }));
}

const benchmarks = [];
for (const format of FORMATS) {
  benchmarks.push(
    defineBenchmark({
      // What a consumer runs: the text or the file in, the transformed text or file out.
      name: `${format.name}: text in, text out`,
      sizes: sizes(format),
      bind: (pkg) => {
        const run = format.endToEnd(pkg);
        return (x) => run(x.raw);
      },
      weigh: (out) => byteLength(out),
    }),
    defineBenchmark({
      // The adapter alone on a model parsed beforehand: locate, transform, apply, verify.
      name: `${format.name}: adapter on a parsed model`,
      sizes: sizes(format).map((size) => ({ ...size, compare: false })),
      bind: (pkg) => {
        const model = modelOf(format, pkg);
        const run = format.adapter(pkg);
        return (x) => run(model(x));
      },
      weigh: (out) => (typeof out === "number" ? out : byteLength(out)),
    }),
    defineBenchmark({
      // The parser with no de-identification: the same input read and written back, so a row of
      // the other two can be split into the parser's share and the adapter's.
      name: `${format.name}: parser alone, text in, text out`,
      sizes: sizes(format).map((size) => ({ ...size, compare: false })),
      bind: (pkg) => {
        const run = format.parserAlone(pkg);
        return (x) => run(x.raw);
      },
      weigh: (out) => byteLength(out),
    }),
  );
}

benchmarks.push(
  defineBenchmark({
    // The format-agnostic core under the built-in Safe Harbor policy: redact and generalize.
    name: "policy engine: Safe Harbor",
    sizes: engineSizes(),
    bind: (pkg) => (model) => pkg.deid.deidentify(model, {}),
    weigh: (result) => result.manifest.length,
  }),
  defineBenchmark({
    // The same loci under a keyed policy: pseudonymize, date-shift and hash through HMAC.
    name: "policy engine: keyed",
    sizes: engineSizes(),
    bind: (pkg) => {
      const options = keyedOptions(pkg);
      return (model) => pkg.deid.deidentify(model, options);
    },
    weigh: (result) => result.manifest.length,
  }),
);

export default defineSuite({ name: "@cosyte/deid", benchmarks });
