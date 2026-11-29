<a href="https://cosyte.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://cosyte.com/tile/cosyte-lockup-tile-on-dark-1200x300.png">
    <img alt="The Cosyte logo on its own white ground: the icon beside the word Cosyte." src="https://cosyte.com/tile/cosyte-lockup-tile-on-light-1200x300.png">
  </picture>
</a>

# @cosyte/deid

> Healthcare **de-identification** for Node.js and TypeScript: Safe Harbor policies and a **value-free manifest**.

[![npm version](https://img.shields.io/npm/v/@cosyte/deid.svg)](https://www.npmjs.com/package/@cosyte/deid)
[![CI](https://img.shields.io/github/actions/workflow/status/cosyte/deid/ci.yml?branch=main&label=CI)](https://github.com/cosyte/deid/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/cosyte/deid/blob/main/LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org)

Healthcare de-identification for Node.js and TypeScript: applies a HIPAA Safe Harbor policy to HL7 v2, C-CDA, FHIR R4, X12, NCPDP Telecom, and DICOM, fails closed, and emits a value-free manifest.

## Why this exists

A healthcare document carries a patient's identity in more places than a pattern match finds: a
relative in a next-of-kin segment, an employer on a guarantor, a date inside an observation, an
identifier in a segment a sending system defined for itself. A scrubber written by hand for one feed
tends to miss what the next feed carries, and an identifier that survives cannot be recalled once
the output is shared.

`@cosyte/deid` applies a de-identification **policy** (HIPAA Safe Harbor by default) to a
structurally-located model of a healthcare document and returns a transformed model plus a value-free
audit of everything it acted on. It is a **consumer** of the `@cosyte/*` parsers, not a parser sibling:
it borrows the archetype's disciplines (typed diagnostics, immutable output, a policy/profile system)
but **inverts the reflex**: where a parser is liberal on input, a de-identifier is conservative. Third-party runtime dependencies: **zero** (every primitive is `node:crypto`).

> **The honesty line.** Results are **"Safe-Harbor-transformed per the configured policy"**, never
> "de-identified", and never a claim that the output meets a regulation. Safe Harbor is implemented
> mechanically; the actual-knowledge condition (§164.514(b)(2)(ii)) is the consumer's; **Expert
> Determination (§164.514(b)(1)) is supported, never rendered or certified.** The certification is
> always the consumer's.

## Status

The 0.2 line, published on npm. Every release is a patch, a breaking one included, and its
changelog entry says what a caller must change, so pin an exact version. This release ships the **format-agnostic core** plus six format
bindings: the **HL7 v2 adapter** (`@cosyte/deid/hl7`), the **C-CDA adapter**
(`@cosyte/deid/ccda`), the **FHIR R4 adapter** (`@cosyte/deid/fhir`), the **X12 EDI adapter**
(`@cosyte/deid/x12`), the **NCPDP Telecom adapter** (`@cosyte/deid/ncpdp`), and the **DICOM
adapter** (`@cosyte/deid/dicom`), plus the **longitudinal layer**, the corpus registry
(`createDeidRegistry`) for cross-document consistency and the formalized key contract, and the
**Expert-Determination support report** (`buildExpertDeterminationSupportReport`) that structures
the manifest for a statistician **without ever rendering a determination**. NCPDP SCRIPT is
**not** supported, and an entry point handed one refuses it outright rather than returning a
partial pass.

## Install

```bash
npm install --save-exact @cosyte/deid
```

Node.js 22 or later, tested on 22, 24, and 26.

## Usage

Every example below uses synthetic values, never a real patient's. The full reference, with a
guide per format, is on [docs.cosyte.com/deid](https://docs.cosyte.com/deid).

### De-identify

```ts
import { deidentify, SAFE_HARBOR_CATEGORIES } from "@cosyte/deid";

// Synthetic inputs: placeholders in the shape of an HL7 v2 name and date of birth, not a person.
const name = "ZZFAMILY^ZZGIVEN";
const dob = "19900215";

const { document, manifest } = deidentify(
  {
    loci: [
      { path: "PID-5", kind: "identifier", category: SAFE_HARBOR_CATEGORIES.NAMES, value: name },
      { path: "PID-7", kind: "date", category: SAFE_HARBOR_CATEGORIES.DATES, value: dob },
      { path: "OBX-5", kind: "clinical", value: "5.4 mmol/L" },
    ],
  },
  {},
);

console.log(document.loci.map((locus) => locus.value));
console.log(manifest.map((entry) => `${entry.locus} ${entry.category} ${entry.disposition}`));
```

```text
[ null, '1990', '5.4 mmol/L' ]
[ 'PID-5 NAMES removed', 'PID-7 DATES transformed' ]
```

The name is removed, the date keeps only its year, and the clinical value is retained untouched (the
over-scrub guard). The manifest records the category, locus, and disposition of each decision, never
the value. [`examples/`](https://github.com/cosyte/deid/tree/main/examples) has runnable programs for
the HL7 v2 adapter, the fail-closed cases, and the Expert Determination support report.

### Keyed transforms

Pseudonymization and keyed hashing use a **keyed HMAC-SHA-256**; the key is the consumer's and never
leaves the process. The **built-in Safe Harbor policy uses none of them**: a surrogate derived from
the individual's own value is a re-identification code §164.514(c)(1) does not permit, so medical
record, health plan beneficiary, and account numbers are **removed** and the profile needs **no key at
all**. Keyed surrogates live behind a preset that does not claim Safe Harbor:

```ts
import {
  deidentify,
  createDeidContext,
  profileOptions,
  LIMITED_DATA_SET_PROFILE,
} from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY!, patientId: "patient-1" });
deidentify(model, profileOptions(LIMITED_DATA_SET_PROFILE, context));
// Under THAT preset the MRN becomes a consistent, non-reversible surrogate; the key never appears in
// the output or manifest, the locus carries `reidentificationCode: true`, and the support report
// lists it in the keyed-surrogate residual inventory an expert must reason about.
```

**The key.** Use 32 random bytes, and keep them: the same key gives the same surrogates and offsets
on every run. Make one with `openssl rand -hex 32` (64 hex characters, for example in `DEID_KEY` as
above) or with `crypto.randomBytes(32)` from `node:crypto`. `createDeidContext` and
`createDeidRegistry` refuse a key, or an explicit `dateShiftSeed`, shorter than **16 bytes (128
bits)** with a typed `DEID_KEY_TOO_SHORT` fatal, and an empty one with `DEID_NO_KEY`. The length is
counted on the bytes the HMAC uses: a `Uint8Array` as given, a string as its UTF-8 bytes (a hex or
base64 string is not decoded). The check counts bytes, not randomness: a 16-character phrase passes it
and is still guessable, so draw the key from a random source. Neither fatal carries the key.

A policy carrying the `safe-harbor` label that assigns a category a transform whose output is
**derived from that category's own value** is refused with a typed `DEID_POLICY_INVALID` fatal naming
the category and the transform, at mint time and at the point of use alike. A policy that does not
claim the label keeps its keyed surrogate: nothing is silently strengthened behind the caller's back.

### De-identify an HL7 v2 message

The `@cosyte/deid/hl7` adapter locates PHI **structurally** in the parsed [`@cosyte/hl7`](https://github.com/cosyte/hl7)
model, never by regex over the raw bytes, and returns a transformed `Hl7Message` plus the value-free
manifest. `@cosyte/hl7` is an **optional peer dependency**: install it alongside `@cosyte/deid` to use
this subpath; the core stays dependency-free.

```bash
npm install @cosyte/deid @cosyte/hl7
```

```ts
import { parseHL7 } from "@cosyte/hl7";
import { deidentifyHl7 } from "@cosyte/deid/hl7";
import { createDeidContext } from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY! });
const { document, manifest } = deidentifyHl7(parseHL7(rawMessage), { context });

document.toString(); // spec-clean, transformed HL7 wire
// PID-5 (name), NK1/GT1/IN1/IN2 relatives, SSN, phone, MRN and account → removed;
// DOB → year (removed when it shows an age over 89); address → safe 3-digit ZIP. OBX-5/NTE free text and Z-segments fail closed (blocked).
// Admit/discharge/observation/diagnosis dates → year; visit and order numbers blocked as (R).
// Structured clinical OBX values, units, codes, and statuses survive untouched.
```

**What it covers.** The structured PHI loci of **PID** (patient) and **NK1 / GT1 / IN1 / IN2**
(relatives / guarantor / insured), typed by the `@cosyte/hl7` model. **Fail closed** everywhere else: a
recognized segment is retained **only** if it is on an explicit clinical/administrative retain-list,
so a known patient-identity segment absent from the map (e.g. **MRG** prior name + MRN on a merge, **FAM**,
**ACC**) is blocked, never passed through, and Z-segments / structure unknown to the parser are blocked.
**OBX-5** is retained only when OBX-2 positively types it as a structured clinical value (numeric /
coded / a time of day); narrative (`TX`/`FT`), ambiguous String (`ST`), and any empty/unknown OBX-2 fail
closed, as do **NTE-3** comments, and a **date/time** value type makes OBX-5 a date the pass acts on.
Structured clinical values, units, codes, and statuses survive untouched.

**The individual's employer is a Safe Harbor subject, not an unrelated organization.**
§164.514(b)(2)(i) removes the identifiers of the individual "or of relatives, **employers**, or
household members", so the employer positions the v2.5.1 financial segments type are acted on and
recorded like any other mapped locus: the guarantor's employer name (**GT1-16**), address
(**GT1-17**, reduced to the safe 3-digit ZIP) and phone (**GT1-18**); the guarantor employee and
employer identification numbers (**GT1-19**, **GT1-29**); the insured's group employer id and name
(**IN1-10**, **IN1-11**); the insured's employer name (**IN2-3**); the employer contact person's name
and phone (**IN2-49**, **IN2-50**); and the insured's employer phone (**IN2-64**). **IN2-70** types an
_organization_ rather than a value, so it goes through the same party-role test the X12 adapter applies
to an `NM1` / `N1` party and **fails closed**: an employer is never outside the scope clause, so the
organization's name and its identifier both go. The mirror control holds: the coded employment status
(**GT1-20**) and the _insurer's own_ company id, name, address, and phone (**IN1-3/4/5/7**) are
untouched, because none of them is the individual's, a relative's, or an employer's identity.

**Inside a retained segment**, the identifying loci are carved back out: under a Safe-Harbor-labeled
policy the admit (PV1-44), discharge (PV1-45), observation (OBR-7) and diagnosis (DG1-5) dates keep only
their **year**, and the visit number (PV1-19) with the placer and filler order numbers (OBR-2/3, ORC-2/3) are
**blocked** as the (R) catch-all: the value does not reach the output, and the manifest records a block
(`DEID_LOCUS_BLOCKED`), not a removal. A profile that names their retention class, as the limited-data-set preset does, keeps
them **unchanged and recorded**. PV1-19 is a CX list routed by its CX-5 identifier-type code, like PID-3:
only a `VN`-typed or untyped visit number is the encounter identifier, while an `MR`/`AN`/`SS`-typed one
is transformed as the medical record / account / social security number it is, under **both** profiles.

**The postal-address allowance of §164.514(e)(2)(ii)** is the one place a profile can ask this adapter
to keep _more_ geography than the safe 3-digit ZIP. That clause removes "postal address information,
**other than town or city, State, and zip code**", which makes it the only **partial** exclusion in the
limited data set's list of sixteen. A profile naming the `limited-data-set-geography` retention class,
as the limited-data-set preset does, keeps the **town or city** (XAD.3), the **State** (XAD.4) and the
**whole zip code** (XAD.5) of every mapped address (**PID-11**, **NK1-4**, **NK1-32**, **GT1-5**,
**GT1-17**, **IN1-19**), each recorded as a `DEID_RESIDUAL_RETAINED` residual at its own component, and
drops the street address along with every other geographic component: the county or parish, the census
tract, the country. The county-code field (**PID-12**) and the birth place (**PID-23**) are removed
under every profile, because the clause names neither. The three-digit / `000` rule is
§164.514(b)(2)(i)(B), **Safe Harbor's**, so a restricted-prefix ZIP is kept in full under this class and
is still suppressed under Safe Harbor. **Nothing widens by omission**: without the class an address is
reduced exactly as it always was, and an address whose zip code is not a whole zip code falls back to
that generalization, which drops the whole address rather than keeping part of it. This adapter is the
**only** one that reads retention classes; under C-CDA, FHIR, X12, NCPDP, and DICOM an address is reduced
exactly as Safe Harbor reduces it.

**Every other date inside a segment the pass hands through** is acted on and recorded too: every
position the HL7 **v2.5.1** segment definitions type as a date or date/time, at its own unit (a field, a
component of a composite, one repetition at a time), plus an OBX-5 the message types as a date. That
reaches ORC-9 and ORC-15, the EVN / PV2 / PR1 / RXA / RXD / FT1 / TXA / SPM timestamps, the date
components of a range or other composite, and the **OBX segment's own** reference-range, observation and
analysis timestamps (OBX-12 / OBX-14 / OBX-19), which survive the value-type branch that decides OBX-5.
The classification is structural and version-fixed: an eight-digit numeric result is not a date, and
`MSH-12` moves no position.

**Known limitations (this release).** Free text is block-by-default (no built-in scrub; opt-in BYO
redaction: see [Free text](#free-text-block-by-default--byo-redaction)); every **non-date** field of a
retained segment that the carve-outs do not name is **not** transformed, which still includes the
_provider_ names in PV1-7/8 and OBR-16, the guarantor's employer organization name at GT1-51, and the
date components carried inside a person-name or address composite; a position only a version other than
v2.5.1 types as a date is a stated residual; the address generalization keeps only the Safe Harbor
3-digit ZIP, unless the profile names the §164.514(e)(2)(ii) geographic retention class described
above.

**One message per call.** Messages written one after another with no batch envelope parse as one
message with more than one `MSH` segment; both HL7 entry points **refuse** that with
`DEID_FORMAT_UNSUPPORTED` rather than de-identify several messages, perhaps several patients', under one
context. Split a batch with `splitBatch` from `@cosyte/hl7` and de-identify each message on its own.

**Those positions are now counted and located, which is a different thing from being cleaned.** Every
value-bearing position a pass hands through that no locus rule names is recorded as an **unexamined
residual** on `result.unexaminedResiduals`, with its structural locus, a count, and the fact that nothing
examined it, and never a value. Hand that list to the support report alongside the manifest and the
report says how many there were; hand it an empty list and the report says the inventory was **measured
and empty**, which reads differently from a pass that measured nothing at all.

**Counting is not removal, and an unexamined position is not an allegation.** Nothing is scrubbed,
generalized, or blocked on account of the count, and a position no rule examined has no established Safe
Harbor category, so it joins none of the 18 and moves no category total. A clinical code, a dose unit, and
an order status all sit at positions like these. The two fail-safes are worth knowing: a position whose
locus cannot be expressed is still counted, under a withheld locus token, and a structure whose positions
cannot be enumerated **fails the pass** rather than contribute a zero a reader would take for a
clearance.

**What counts as a position is derived from what each parser's model can carry**, not from the places a
value usually sits, so the enumeration reaches the easily-overlooked ones: XML character data delivered
as a CDATA section rather than as text, the comments and processing instructions a document is
re-serialized with, a FHIR primitive's `_`-sibling element id, and whatever a partly rewritten structure
keeps (the state and country of a generalized address travel exactly as they arrived, with anything
riding inside them). Conversely a position the pass _removes_ is not counted: the number measures what
left the pass untouched. [Limitations](./docs-content/limitations.md) states the count's two edges.

**Employer surfaces that remain residual, in every format.** Two, named so a consumer can tell a
covered surface from an uncovered one. **An employer named only in free text** (an OBX-5 narrative, an
NTE comment, a C-CDA section `<text>`, a FHIR `note`) is reached only by an opt-in BYO redactor, never
by this library. And **an employer carried as a separate organization resource in a FHIR graph** is not
reached either: in FHIR an employer arrives as a `Reference` (whose `display` is already blocked) to a
standalone `Organization` whose `name` the map retains as administrative data, so classifying it would
be a cross-resource role derivation rather than a typed position. The employer positions above are the
covered ones: they are typed at the position by X12 and by HL7 v2, which is what makes them decidable.

### De-identify a C-CDA document

The `@cosyte/deid/ccda` adapter locates PHI **structurally** in a parsed [`@cosyte/ccda`](https://github.com/cosyte/ccda)
document (a `<name>` under `recordTarget/patientRole/patient` is the patient's name because the CDA
standard says so), and returns a transformed `CcdaDocument` plus the value-free manifest. `@cosyte/ccda`
is an **optional peer dependency**; the adapter reaches the CDA DOM only through its hardened
`parseSecureXml` and re-serializes the node it hands back, so the core stays third-party-dependency-free.

```bash
npm install @cosyte/deid @cosyte/ccda
```

```ts
import { parseCcda } from "@cosyte/ccda";
import { deidentifyCcda } from "@cosyte/deid/ccda";
import { createDeidContext } from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY! });
const { document, manifest } = deidentifyCcda(parseCcda(xml), { context });

document.toString(); // spec-clean, transformed C-CDA XML
// recordTarget/guardian/author/informant/custodian names, telecom, ids, addresses, birthTime, and
// participation/encounter dates → transformed; section narrative <text> and unknown elements fail
// closed. Coded clinical entries (codes, values, units, statuses, dosing periods) survive untouched.
```

**What it covers.** The structured PHI loci of the CDA **header participations**: `recordTarget`
(patient) + nested `guardian`, and `author` / `dataEnterer` / `informant` / `authenticator` /
`legalAuthenticator` / `participant` / `custodian` / `documentationOf` / `componentOf` (relatives /
providers / contacts). Person `<name>` / `<telecom>` removed; person-role `<id>` removed under Safe
Harbor, assigning root retained (a consistent surrogate only under a preset that does not claim the
label); `<addr>` reduced to the safe 3-digit ZIP; `<birthTime>` and
participation / encounter dates generalized to year. **Fail closed** everywhere else: section narrative
`<text>` blocks and the unstructured `nonXMLBody` are blocked; a value-bearing element that is neither
mapped PHI nor recognized coded structure is blocked; foreign / `sdtc` elements are blocked. The clinical
`structuredBody` entries are **retained untouched** (the over-scrub guard): a `<name>` there is a drug
or material name, not a person.

**Known limitations (this release).** Narrative is block-by-default (no built-in scrub; opt-in BYO
redaction: see [Free text](#free-text-block-by-default--byo-redaction)); within the **retained**
clinical body, entry service _dates_, entry _ids_, in-entry _performer_ names, and _family-history_
relative demographics are **not** transformed (mirroring the HL7 adapter's boundary); the document
`id`/`code`/`title` envelope is retained (like HL7's MSH).

### De-identify a FHIR R4 resource

The `@cosyte/deid/fhir` adapter locates PHI **structurally** in a parsed [`@cosyte/fhir`](https://github.com/cosyte/fhir)
resource (a `name` under a `Patient` is the patient's name because FHIR says so), and returns a
transformed resource model plus the value-free manifest. `@cosyte/fhir` is an **optional peer
dependency**; the adapter reaches FHIR data only through its exported model and `parseResource` /
`serializeResource` codec, so the core stays third-party-dependency-free.

```bash
npm install @cosyte/deid @cosyte/fhir
```

```ts
import { parseResource, serializeResource } from "@cosyte/fhir";
import { deidentifyFhir } from "@cosyte/deid/fhir";
import { createDeidContext } from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY! });
const { resource } = parseResource(json);
const { document, manifest } = deidentifyFhir(resource, { context });

serializeResource(document); // spec-clean, transformed FHIR JSON
// Patient/RelatedPerson/Practitioner/Person names, telecom, photo → removed; address → safe 3-digit ZIP;
// birthDate + every date → year; identifiers removed under Safe Harbor (surrogated by system only
// under a preset that does not claim the label).
// Narrative text.div, extension values, and Reference.display fail closed; contained resources and
// Bundle entries are walked. Clinical resources (Observation values, codes, units, statuses) survive.
// Outside a person resource a HumanName or an Address is acted on wherever it sits,
// Organization.contact.name and Location.address included: the element's datatype decides.
```

FHIR is a **graph of typed resources**, so the map splits by role:

| Scope                                                                                                     | Loci                                                                                                                                      | Transform                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Person resources** (`Patient` / `RelatedPerson` / `Practitioner` / `Person` + nested `Patient.contact`) | `name`, `telecom`, `photo`, `address`, `birthDate`, dates                                                                                 | name/telecom/photo **removed**; `address` → safe **3-digit ZIP** (or `000`); dates → **year**                                                                                                       |
| **Every resource, by DATATYPE**                                                                           | any `HumanName`, any `Address` (`Organization.contact.name`, `Location.address`, `Organization.address`, a choice-type `locationAddress`) | name **removed**; address → the same safe **3-digit ZIP** (or `000`) a person resource's address gets                                                                                               |
| **Every resource (universal PHI vectors)**                                                                | `identifier`, dates, narrative `text.div`, `extension` values, `Reference.display`                                                        | identifier **removed** under Safe Harbor (a surrogate by `system` only under a preset that does not claim the label); dates → **year**; narrative / extension values / reference labels **blocked** |
| **Clinical resources** (`Observation`, `Condition`, …)                                                    | codes, values, units, statuses, reference wiring                                                                                          | **retained untouched** (the over-scrub guard)                                                                                                                                                       |

A `Reference.display` (a person label) is blocked; a `Coding.display` (a coded term like `Sodium`) is
retained: the two are told apart structurally. Contained resources and `Bundle` entries are walked, with
each resource's role re-derived at its own `resourceType`.

**Resource ids are replaced and the wiring kept.** Every resource's logical `id`, and the id in every
`Bundle.entry.fullUrl`, `Reference.reference`, request url and response location, is replaced by the
same value wherever it appears in one call, so every reference still resolves. Under Safe Harbor the
replacement is a per-call sequence number not derived from the id; under a keyed policy it is the keyed
surrogate, so a corpus links. A literal the pass cannot read, and an absolute reference to a server no
`fullUrl` in the input names, is removed. See the FHIR guide for the forms and what is kept.

**Why the datatype and not the resource type.** Which resource carries a person's name is a choice the
producing system made: the same home address arrives at `Patient.address` from one sender and at
`Location.address` from a home-health sender. A rule keyed on the enclosing resource therefore hands you
coverage that depends on that choice. Positive classification is **closed**: an element is a `HumanName`
only when every property it carries is one R4 defines on `HumanName`, **and** at least one of them is a
marker property (`family` / `given` / `prefix` / `suffix`), **and** that marker holds **the exact value shape R4 gives it**: `family` a single string, the other three repeating. An `Address` the same way,
with `line` repeating and `city` / `district` / `state` / `postalCode` / `country` single. All three
halves earn their place: they keep the wider sweep off an **organization's own `name`** (a plain
string, never a `HumanName`), off a `CodeableConcept` carrying only its `text`, and off every clinical
code, value, unit, and status.

Reading the shape **per marker** is what separates a marker from an R4 element that merely shares its
name, and R4 supplies two such collisions. The several elements called `country` are coded concepts
where `Address.country` is a string. And `Questionnaire.item`, `PlanDefinition.action`, and
`RequestGroup.action` each carry a `prefix` that is a single string, where a name's `prefix` repeats;
the latter two backbones make **every** child optional, so `{ "prefix": "1." }` alone is a conformant
numbered workflow step, and the shape is the only thing that tells it from a person. The rule leans on
no sibling those other elements happen to require: that would be an assumption about the document, and
this pass validates no conformance.

**Fail closed** governs the person sweep and the frontier: a bare unrecognized string at a person
resource's top level is blocked (an allow-list can never satisfy Safe Harbor category (R)); a `display`
that is not on a `Coding` is treated as a Reference person-label and blocked, including a display-only
(`{ display }`) or type+display reference that names no target; every extension value (a complex
`valueAddress` / `valueHumanName`, a `modifierExtension`, a nested extension, or a primitive-level
`_`-sibling extension) is dropped, except a coded R4 `data-absent-reason` on an element or on a
primitive kept as it arrived; and free-text loci (`note` Annotations, `contentString`, an uncoded
`valueString`) are blocked (the FHIR analogue of the HL7 adapter's OBX-5-`ST` / NTE fail-closed default).

**Fail closed on a newly reached element too.** A swept `Address` this pass cannot read faithfully is
removed **whole** rather than partly retained: a `postalCode` that is not a whole zip code (a
four-digit `0110` still has three leading digits, and generalizing it would keep a fragment of
something that was never a ZIP), or an unexpected JSON shape at a part Safe Harbor would let it keep,
takes the street, the city, the state, the country, and the ZIP with it, and the disposition is
recorded. At an element name R4 **types** as one of the two datatypes (`name`, `address`, the choice-type `locationAddress`, an open `valueAddress` / `valueHumanName`, the `HumanName` arms of the `defaultValue[x]`, `fixed[x]` and `pattern[x]` choices), **any** complex the
classifier cannot pin down is blocked whole rather than descended into: a `{ text }` or
`{ use, text }` representation with no part to key on, a `{ family, given, … }` carrying some property
R4 does not define, and equally a `{ streetAddress, town, zip }` whose every property is foreign to
both datatypes. The standard promised a name or an address there and the pass could not read the one
it was given, so the boundary is readability rather than which keys happen to be present: adding an
unrecognized sibling to an element that was already unreadable never unblocks it. Exactly two
conformant R4 backbones share one of those element names, `MedicinalProduct.name` and `SubstanceSpecification.name`, and both are excluded positively, by the property R4 makes `1..1` on
each together with that backbone's own closed property set. A plain string (or any other primitive)
at one of those names is not the datatype either, and is blocked whole too, except where R4 itself
types the element as a string that names no person: `name` (`Organization.name`, `Location.name`) and
the two `address` elements R4 types as a url, an `Endpoint`'s own and a `CapabilityStatement` messaging
endpoint's. Those stay untouched. A contact's name is not one of them. A string where R4 types a `HumanName`, at
`Organization.contact.name` or `InsurancePlan.contact.name`, is blocked like any other. The `name` of
a `ContactDetail` (the `contact`, `author`, `editor`, `endorser` and `reviewer` of the conformance and
knowledge resources, and the `ContactDetail` arms of an open `value[x]`) is a string R4 documents as
the name of the individual to contact, so it is removed as a name, and any other shape there is
blocked. A contact sent as a bare string is blocked whole. The one other string R4 puts at `address`,
`AuditEvent.agent.network.address`, holds a machine name, an IP address or a phone number, so it is
blocked like any other. The disposition is recorded either way. That block is scoped to those
positions on purpose; the residual it leaves is stated below.

**Known limitations (this release).** Extension values are block-only (no profile-aware retention, a
`us-core-*` demographic extension is dropped). Reference
_wiring_ is kept with the resource ids in it replaced, but the server base of a `fullUrl` (and of an
absolute reference to it) is kept verbatim, and an id written anywhere else (`meta.versionId`,
`meta.source`, `Bundle.link.url`) is passed through and
counted as unexamined. Free-text **prose** loci
(`note`, `contentString`, uncoded `valueString`) fail closed by default, or run through an opt-in BYO
redactor (see [Free text](#free-text-block-by-default--byo-redaction)); a **built-in** semantic (NLP)
narrative scrub remains out of scope for this release. Embedded content the pass does not read (an
`Attachment.data` or `Attachment.url`, `Binary.data`, `Signature.data`, any other `base64Binary`) is
removed by default; `keepEmbeddedContent` keeps the kinds a caller names, each recorded as
`DEID_EMBEDDED_CONTENT_RETAINED`.

Three residual surfaces, because FHIR types no person at the position:

- **A `ContactPoint` outside a person resource.** A phone or an email on an `Organization`, a
  `Location`, or an `Endpoint` is passed through. Widening to telecom here would put a payer's or a
  facility's own switchboard number in scope, which the HL7 v2 adapter deliberately keeps (`IN1-7`,
  the insurer's own phone, is untouched there).
- **An organization's own `name`.** It is a plain string, not a `HumanName`, so no datatype rule
  reaches it, and it is administrative content rather than a person's identity.
- **The individual's employer carried as a separate `Organization` resource.** Unlike X12 and HL7 v2,
  FHIR types no employer role at the position, so reaching it would be a cross-resource role
  derivation rather than a typed read. The `Reference.display` that names it is blocked either way.

A key R4 does not define where it sits, at any depth of any resource or datatype, is blocked whole
with a row that names its position and not the key (`Observation.code.coding[0].<withheld>[2]`), and
so is a value of a shape R4 does not define there: a primitive of another JSON type than R4 gives it
(`"valueString": 987654321`, `"valueBoolean": "yes"`), a scalar where a structure belongs, a structure
where a primitive belongs, and a list or a single value where R4 puts the other. So a name or an
address under a property R4 does not define (a vendor `Patient.alias`) is blocked, and what reaches
the output there is content whose every key R4 defines at its position (`{ "prefix": "1." }` on a
`RequestGroup.action`, a numbered step and not a person), counted as unexamined.

### De-identify an X12 EDI interchange

The `@cosyte/deid/x12` adapter locates PHI **structurally** in a parsed [`@cosyte/x12`](https://github.com/cosyte/x12)
interchange (HIPAA 005010: 837 claims, 835 remittance, 270/271 eligibility, …). `@cosyte/x12` is an
**optional peer dependency**; the adapter reaches EDI data only through its exported model and re-emits
with its byte-faithful `serializeX12`.

```ts
import { parseX12 } from "@cosyte/x12";
import { deidentifyX12 } from "@cosyte/deid/x12";
import { createDeidContext } from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY! });
const { x12, manifest } = deidentifyX12(parseX12(raw), { context });
// `x12` is the transformed interchange; `manifest` is the value-free audit.
```

| Locus                                                                               | Handling                                                                                                                                                     |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`NM1`** (subscriber / patient / dependent)                                        | name (`03` to `07`) **removed**; id (`09`) routed by the `08` qualifier: SSN **removed**, member **removed** under Safe Harbor                               |
| **`NM1`** (other insured `GB`, 834 responsible person, pick-up / drop-off location) | name + id **removed** like the individual's                                                                                                                  |
| **`NM1` / `N1`** (employer: `36`, `P5`, the `820` premium payer `PR`)               | name + id **removed** on the same footing as a patient-side party: §164.514(b)(2)(i) names the individual's **employers**                                    |
| **`NM1`** (recognized provider / organization)                                      | **retained** (provider identity is not the individual's PHI, mirroring the HL7 adapter), and the **role code** it was classified on is recorded at its locus |
| **`NM1`** (unknown entity code)                                                     | **fails closed**: name + id blocked                                                                                                                          |
| **`N1` / `SBR`**                                                                    | `N1` payer/provider org retained (patient-side/unknown party fails closed); `SBR-03` group/policy **removed** under Safe Harbor, `SBR-04` group name removed |
| **`N3` / `N4`**                                                                     | street + city **removed**, ZIP → safe 3-digit, state retained (unmapped `N4-06` location id fails closed)                                                    |
| **`DMG-02`**, **`DTP-03`**, **`DTM-02`**                                            | dates → **year**; a `DMG-02` birth year that shows an age over 89 is **removed**                                                                             |
| **`PER`**                                                                           | contact name + communication numbers **removed**                                                                                                             |
| **`REF`**                                                                           | patient / member / group / SSN identifier **removed** under Safe Harbor; admin/provider reference retained; **unknown qualifier fails closed**               |
| **Code positions**                                                                  | `NM1-01`/`08`, `N1-01`/`03`, `REF-01`, `N4-02`/`04`: a code of the element's complete 005010 list is kept; anything else **fails closed**, routing nothing   |
| **`CLM-01` / `CLP-01`**                                                             | patient account number **removed** under Safe Harbor (pseudonymized only under a preset that does not claim it)                                              |
| **Clinical / financial** (`HI`, `SV*`, `SVC`, `AMT`, `CAS`…)                        | **retained**: diagnosis / procedure codes, amounts, quantities of their expected shape survive byte-identical                                                |
| **Every other position**                                                            | kept only when it has its position's shape (a code, a valid date, a number); anything else, and any position no rule names, **fails closed**                 |

The X12 pass decides every element it hands through, the envelope included. A value has to have the
shape its position expects to stay: a code of the complete 005010 list of its data element, exactly as
written (a real code no rule routes on is kept, and the value it qualifies is removed); a valid date in the
format the segment declares; a number; or, at a trace or control number, a bounded reference. A value of
any other shape, a value at a position no rule names (`NM1-02` holding a name, `NM1-10` onward, `N1-05`
onward, `REF-03` onward), a segment outside every transaction set, and bytes after the `IEA` are
removed and recorded at their own position. A segment whose identifier the pass does not recognize is
removed whole, identifier included, because an extra segment terminator or a missing separator after
the identifier puts a value there; `SE-01` is reduced to count it out. That is how a missing or an
extra element separator, which shifts an identifier into a code, date or unused position, is caught. A
code the pass refuses also routes nothing: a lower-case `pr` at `NM1-01` places no party outside the scope clause, so its name and
identifier are removed too. So `result.unexaminedResiduals` is always empty for X12. A date of the
individual inside a retained segment (`PAT-06`, an `HI` occurrence date) is generalized like `DTP-03`;
the transaction's creation date (`BHT-04`) and the envelope dates are kept as dates of the exchange.

### De-identify an NCPDP Telecom transaction

The `@cosyte/deid/ncpdp` adapter locates PHI **structurally** in a parsed [`@cosyte/ncpdp`](https://github.com/cosyte/ncpdp)
Telecommunication (vD.0) transaction. `@cosyte/ncpdp` is an **optional peer dependency**.

```ts
import { parseTelecom } from "@cosyte/ncpdp/telecom";
import { deidentifyTelecom } from "@cosyte/deid/ncpdp";
import { createDeidContext } from "@cosyte/deid";

const context = createDeidContext({ key: process.env.DEID_KEY! });
const { telecom, manifest } = deidentifyTelecom(parseTelecom(raw), { context });
```

The Patient (`01`), Insurance (`04`), and Coordination-of-Benefits (`05`) segments and the header Date of
Service carry the individual's identity: name / phone / street / city **removed**, ZIP → 3-digit, DOB and
dates → year, patient / cardholder / group ids **removed** under Safe Harbor. The Prescriber (`03`) id is **removed**
(a deliberate asymmetry with the X12 adapter's provider-retention stance). A free-text field
(`544-FY` DUR, `504-F4` message) and any unmapped / unknown segment **fail closed**; the clinical /
financial segments (NDC drug codes, quantities, days-supply, pricing, DUR codes) are retained untouched,
but for the Claim dates (`414-DE`, `457-EP`) and the response Previous Date Of Fill (`530-FU`), which
go to the year. Prior Authorization (`12`) keeps only its type code.

**NCPDP SCRIPT (ePrescribing XML) is REFUSED, not half-handled**: its parser's `serializeScript` emits
only modeled fields (a round-trip drops unmodeled XML) and its `Patient` model has no address / phone /
patient-id field, so a faithful structural de-id is not achievable through the current public surface,
and shipping a partial pass would be a false-safety hazard the fail-closed posture forbids. Hand a
SCRIPT document to either NCPDP entry point and you get a typed `DEID_FORMAT_UNSUPPORTED` error naming
the format and the parser-surface reason, and **no** transformed document, manifest, or partial output
of any kind, rather than whatever the Telecom parser would have made of those bytes. Telecom callers
are unaffected.

**One transaction per Telecom message.** `deidentifyTelecom` handles a message that carries one
transaction. A message that carries more than one is **refused**: a typed `DeidError` carrying
`DEID_FORMAT_UNSUPPORTED` (message `NCPDP_MULTI_TRANSACTION_REFUSAL_MESSAGE`), and no transformed
message, no manifest and no partial output, so no transaction is dropped or returned untransformed.
Split such a message and de-identify each transaction on its own. A transaction that carries more
than one Patient or Claim segment is refused the same way: the second may be another patient's.

### De-identify a DICOM study

The `@cosyte/deid/dicom` adapter **delegates rather than reimplements**: [`@cosyte/dicom`](https://github.com/cosyte/dicom)
already ships the **PS3.15 Annex E** de-identification (the Basic Application Level Confidentiality
Profile), so this adapter orchestrates that pass under the unified policy and folds its report into the
unified manifest. That report is not value-free: a tag in it can come off the wire as four bytes of a
value, or out of a hand-built dataset as any string, so every tag and sequence-context segment taken from
it is held to the shape `@cosyte/dicom` composes, and one that fails reads `<withheld>` with its position.
`@cosyte/dicom` is an **optional peer dependency**.

```ts
import { parseDicom } from "@cosyte/dicom";
import { deidentifyDicom, deidentifyDicomBuffer } from "@cosyte/deid/dicom";

const { dataset, manifest, burnedInAnnotationHazard } = deidentifyDicom(parseDicom(part10Bytes));
const { bytes } = deidentifyDicomBuffer(part10Bytes); // parse → de-id → re-serialize in one call
```

The full Basic Profile applies by default (no key needed): Patient Name/ID/Birth Date, institution,
referring physician, dates, and the enumerated Annex E attributes are **removed**; Study / Series / SOP
Instance UIDs are **consistently remapped** so image/series/study relationships survive; **private tags are
removed** (fail-closed, kept only via a known-safe retain list, empty by default); clinical/technical
values and pixel bytes are **retained untouched**. The output carries `Patient Identity Removed = YES`.

**The declaration is machine-readable, not only prose.** Beside the De-identification Method text at
`(0012,0063)`, the pass writes the **CID 7050** coded terms for the profile and for every option it
applied into **De-identification Method Code Sequence `(0012,0064)`**, so a receiving archive branches on
a code rather than parsing a sentence. Every option it **withheld** is declared by its coded term on the
result (`optionDeclarations`) and never in that sequence, because a term there means "used". A profile or
option the vocabulary cannot name, or a declaration the run cannot read back out of its own serialized
bytes, aborts the pass rather than publishing an approximate claim. A sequence the **input** carried is
dropped, with a value-free warning: no de-identification rule inspects its contents, so none of it may
ride inside output stamped `Patient Identity Removed = YES`.

**Replacement-UID referential integrity is scoped, and the scope is on the result.** With no shared
`uidMap` it is guaranteed **only within the single call** (`uidReferentialIntegrity.scope` is
`"single-call"`); supply one and it reaches every call that shares it.

**Pixel PHI is flagged, never cleaned.** This is a **metadata-only** de-identifier (`metadataOnly` is
always `true`): it cannot inspect pixels, so recognizable text **burned into the image** (Safe Harbor
category Q) is not removed. When Pixel Data may carry burned-in annotation, the result sets
`burnedInAnnotationHazard === true` and emits `DICOM_BURNED_IN_ANNOTATION_NOT_REMOVED`: do **not** release
such an image on metadata alone. Pixel cleaning is a future `@cosyte/dicom-pixel`.

### Keep a longitudinal record linkable

For research and analytics, the same patient must stay linkable across a whole corpus after de-id. A
**registry** (`createDeidRegistry`) holds your key and keeps the same patient's dates shifting by the
same offset, intervals preserved, and the same identifier mapping to the same pseudonym, across every
document and every run.

```ts
import {
  createDeidRegistry,
  deidentify,
  defineDeidPolicy,
  SAFE_HARBOR_CATEGORIES,
} from "@cosyte/deid";

const registry = createDeidRegistry({ key: process.env.DEID_KEY! });
const research = defineDeidPolicy({
  name: "research", // date-shift may NOT wear the "safe-harbor" label, it is Expert-Determination
  transforms: { [SAFE_HARBOR_CATEGORIES.DATES]: "date-shift" },
});

const ctx = registry.forPatient("patient-1"); // reuse for every document of this patient
deidentify(model, { policy: research, context: ctx }); // dates shift consistently, intervals intact
registry.pseudonym("MRN-1"); // same MRN → same surrogate corpus-wide
```

**The key contract.** You supply the key; there is **no weak default** (an absent key is a fatal
`DEID_NO_KEY`, and a key or seed shorter than 16 bytes is a fatal `DEID_KEY_TOO_SHORT`, never a silent
fallback; see [Keyed transforms](#keyed-transforms) for making one). Rotating the key is **intentional linkage breakage**: a new
key un-links a corpus from records made under the old one. The library holds no persistent key store.
Date-shift retains dates in shifted form, and a keyed surrogate is derived from the individual's own
value, so both are Expert-Determination-supporting, **not** Safe Harbor. The library rejects any
policy claiming the `safe-harbor` label that carries either (`DEID_POLICY_INVALID`), naming the
offending category and transform.

### Free text: block-by-default + BYO redaction

Narrative loci (HL7 `OBX-5` / `NTE`, C-CDA section `<text>`, FHIR `note` / `div`, X12 `MSG` / `NTE`,
NCPDP free text) can carry any of the 18 categories in prose, with no structural handle on where. The
default is **fail-closed**: with no redactor, every free-text locus is **blocked** (value withheld). The
library ships **no** NLP model and **no** built-in regex scrub: a naive pass over clinical prose is a
false-safety hazard.

To redact free text rather than block it, **bring your own redactor**: a function wrapping your regex /
pattern engine or clinical-NER de-id model. The engine invokes it at each free-text locus and writes its
output back in place, recording the locus as **consumer-asserted** (`DEID_FREETEXT_CONSUMER_REDACTED`).

```ts
import { deidentifyHl7 } from "@cosyte/deid/hl7";
import { type FreeTextRedactor } from "@cosyte/deid";

const redactor: FreeTextRedactor = ({ text }) => ({ text: myNerModel.scrub(text) });
const { document } = deidentifyHl7(parseHL7(raw), { context, redactor });
```

**The fail-closed contract holds regardless of the redactor.** No redactor → block; the redactor throws
→ block; the redactor returns nothing → block; the redactor returns `{ text }` → written back in place.
A redactor is never allowed to leak free text through on failure.

**The honesty boundary.** A returned redaction is trusted as consumer-asserted: the engine does **not**
re-scan it for residual PHI, and "no findings" from a BYO redactor is **not** an attestation. A BYO
redactor's completeness is the consumer's responsibility (Expert-Determination territory). The structural
PHI removal the adapters perform, and the clinical over-scrub guard, are **unchanged**: the redactor
handles the free _prose_ only.

### Expert-Determination support, never certification

HIPAA has two routes to de-identification: **Safe Harbor** (mechanical, implemented here) and **Expert
Determination** (§164.514(b)(1), a qualified statistician's risk judgment). `@cosyte/deid` **supports**
the latter and **never renders** it. `buildExpertDeterminationSupportReport(manifest)` structures the
value-free manifest into what an expert reasons about: per-locus dispositions, coverage across all 18
categories, and **two residual inventories**, then hands it over. The
**retained-quasi-identifier inventory** holds pieces of the original value that survived (year-only
dates, safe 3-digit ZIP prefixes, exact ages ≤ 89, and any whole value a profile's retention set
kept). The **keyed-surrogate residual inventory** is its sibling and holds every locus flagged
`reidentificationCode`: a replacement **derived** from the value under your key, where no plaintext
survives but the linkage does. They are kept apart on purpose, because a determiner reasons about the
two very differently.

```ts
import { buildExpertDeterminationSupportReport } from "@cosyte/deid";

const { manifest } = deidentifyHl7(parseHL7(raw), { context });
const report = buildExpertDeterminationSupportReport(manifest, { policy: "safe-harbor" });
report.determination; // => null: the library never renders one
```

**The hard boundary.** The report **never** says the output "is de-identified", **never** computes or
fabricates a re-identification **risk score**, and reaches no conclusion: `determination` is always
`null` and a prominent disclaimer leads. It is value-free (loci / categories / dispositions / counts,
never a value). The one quasi-identifier statistic it can surface (the smallest equivalence-class size,
a **k-anonymity indicator**) is computed **only** over class sizes _you_ supply (the library has no view
of quasi-identifier values) and is stamped a descriptive input, never a verdict.
`formatExpertDeterminationSupportReport(report)` renders the same facts as Markdown for a statistician.

### Policy profiles: reusable presets, widen-never-narrow

Two named presets ship, and `defineDeidProfile()` derives a per-site profile that can only ever
**tighten** the base, never loosen it.

```ts
import {
  SAFE_HARBOR_PROFILE,
  LIMITED_DATA_SET_PROFILE,
  defineDeidProfile,
  profileOptions,
  SAFE_HARBOR_CATEGORIES,
  createDeidContext,
} from "@cosyte/deid";

// The fail-closed default (dates → year, MRN/beneficiary/account REMOVED, the (R) catch-all blocked).
// It uses no keyed transform, so it needs no key.
SAFE_HARBOR_PROFILE.standard; // => "safe-harbor"

// A longitudinal research preset: dates are DATE-SHIFTED, not generalized, and MRN / beneficiary /
// account keep a CONSISTENT KEYED SURROGATE so linkage survives. It also keeps the postal address
// parts §164.514(e)(2)(ii) NAMES (town or city, State, the WHOLE zip code) under the HL7 v2 pass, with
// the street and every other geographic component removed and each kept part recorded. On DATES it is
// deliberately STRICTER than §164.514(e)(2), which names no date at all: it shifts them by choice.
// Deliberately less protective than Safe Harbor → NOT labeled "safe-harbor", requires a keyed
// per-patient context, and is NOT a certified de-identification (nor, on its own, a §164.514(e)
// Limited Data Set; that needs a Data Use Agreement, which is yours, and which this library neither
// holds nor checks).
LIMITED_DATA_SET_PROFILE.requiresContext; // => true

// A per-site profile may only move a category to an equal-or-STRONGER transform; a weakening override
// is a fatal DEID_PROFILE_INVALID.
const strict = defineDeidProfile({
  name: "site-strict",
  transforms: { [SAFE_HARBOR_CATEGORIES.GEOGRAPHIC]: "redact" }, // generalize → redact (stronger): OK
});

const ctx = createDeidContext({ key: process.env.DEID_KEY! });
const opts = profileOptions(strict, ctx); // pass straight to any adapter
```

## Known limitations and honesty

`@cosyte/deid` **transforms per a policy and evidences what it did: it never certifies**. Read
[the limitations page](https://docs.cosyte.com/deid/limitations) before relying on it for anything that
leaves your control: the fail-closed posture, structured-core-only (free text is block-by-default),
**DICOM metadata-only** (burned-in pixels flagged, not cleaned), **NCPDP SCRIPT refused**, **NCPDP
Telecom one transaction per message**, the BYO
free-text redactor is the consumer's responsibility, and the Expert-Determination report **makes no
determination**.

## The design in five pieces

- **Policy engine**: `safe-harbor` built in; `defineDeidPolicy()` to deviate deliberately.
- **Five transforms**: redact, generalize (date→year, an over-89 birth year or age held as a number removed, ZIP→3-digit/`000`), keyed date-shift,
  keyed-HMAC pseudonymize, keyed hash.
- **18 Safe Harbor categories**: §164.514(b)(2)(i)(A) to (R), including the open-ended catch-all (R).
- **Fail-closed rule**: an unrecognized structure, an un-locatable identifier, or free text is
  blocked, never passed through; clinical values are retained untouched.
- **Value-free manifest**: category + transform + locus + count + disposition + code + a boolean
  `reidentificationCode` (`true` only where a keyed surrogate was emitted) + a `partyRole` code (only
  where a party was left in place because its role sits outside the scope clause), never a value, never
  the key, never the date-shift offset. The locus is the one field built out of the document: a
  per-format adapter names the position with the identifier that sits there, so each identifier is
  checked against the shape its position promises and a non-conforming one is refused as
  `WITHHELD_LOCUS_TOKEN` (`<withheld>`) rather than echoed.

## Documentation

The full reference is on [docs.cosyte.com/deid](https://docs.cosyte.com/deid):

- [Installation](https://docs.cosyte.com/deid/installation) and the [quickstart](https://docs.cosyte.com/deid/quickstart).
- How-to guides: [choose a policy and read the manifest](https://docs.cosyte.com/deid/choose-a-policy),
  [HL7 v2](https://docs.cosyte.com/deid/guides-hl7), [C-CDA](https://docs.cosyte.com/deid/guides-ccda),
  [FHIR R4](https://docs.cosyte.com/deid/guides-fhir), [X12](https://docs.cosyte.com/deid/guides-x12),
  [NCPDP Telecom](https://docs.cosyte.com/deid/guides-ncpdp), [DICOM](https://docs.cosyte.com/deid/guides-dicom),
  [linkable records](https://docs.cosyte.com/deid/guides-longitudinal), [free text](https://docs.cosyte.com/deid/guides-freetext), and
  [Expert Determination support](https://docs.cosyte.com/deid/guides-expert-determination).
- Explanation: [how the library works](https://docs.cosyte.com/deid/concepts-archetype) and the
  [known limitations](https://docs.cosyte.com/deid/limitations). Read the limitations before you point this at real data.
- Reference: [codes and categories](https://docs.cosyte.com/deid/codes-and-categories), and the API reference generated
  from the source.
- [Troubleshooting](https://docs.cosyte.com/deid/troubleshooting), [testing and quality](https://docs.cosyte.com/deid/testing-and-quality),
  and [performance](https://docs.cosyte.com/deid/performance).
- [`CHANGELOG.md`](https://github.com/cosyte/deid/blob/main/CHANGELOG.md): every release.

## Support

Questions, bug reports, and documents a pass handled wrongly go in
[GitHub issues](https://github.com/cosyte/deid/issues). Use synthetic data only, never a real
patient's: reduce a document to a synthetic one that reproduces the problem first. Need a
de-identification pipeline built, or hosted and run for you? See our
[integration services](https://cosyte.com/integration-services).

## Security

Report a vulnerability privately, never in a public issue, and with no real patient data in it. Our
[security policy](https://github.com/cosyte/deid/security/policy) says how. An identifier that
survives a pass, or a value that reaches the manifest, is a vulnerability: report it that way.

## Contributing

**Where to ask:** open an issue at
[https://github.com/cosyte/deid/issues](https://github.com/cosyte/deid/issues). A report is most useful
with the smallest synthetic document that reproduces it and the manifest entries you got back;
**never attach a real patient document**.

**Unsolicited pull requests are accepted.** For anything that changes what a pass removes, keeps, or
records, adds a manifest code, or moves the public API, open an issue first so the behavior can be
agreed before you write it. Typo, link, and test fixes can go straight to a pull request.

**What a contribution has to clear**, every one of them a script this package declares:

| check                         | what it is                                                         |
| ----------------------------- | ------------------------------------------------------------------ |
| `pnpm typecheck`              | `tsc --noEmit`, strict, over the source and the tests              |
| `pnpm lint`                   | ESLint, at `--max-warnings=0`                                      |
| `pnpm format:check`           | Prettier                                                           |
| `pnpm phi-scan`               | no patient-shaped value anywhere in a tracked file                 |
| `pnpm test`                   | Vitest: the leak and over-scrub corpus and the examples' typecheck |
| `pnpm test:coverage`          | the coverage gate                                                  |
| `pnpm build`                  | the dual ESM and CJS bundle                                        |
| `pnpm attw`                   | per-condition type resolution for consumers                        |
| `pnpm smoke`                  | every published subpath loads from the built package               |
| `pnpm examples`               | the runnable examples, against the built package                   |
| `pnpm check:no-emdash`        | the house punctuation rule                                         |
| `pnpm check:no-internal-refs` | no internal bookkeeping on the public surface                      |

New behavior needs a test beside it, and a change a consumer would notice needs a changeset
(`pnpm changeset`), whose summary becomes the changelog entry.

## License

MIT, copyright Cosyte LLC. See [LICENSE](https://github.com/cosyte/deid/blob/main/LICENSE). The
standards this package names belong to their owners; see
[TRADEMARKS.md](https://github.com/cosyte/deid/blob/main/TRADEMARKS.md).
