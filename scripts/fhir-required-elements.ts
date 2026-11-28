/**
 * Regenerates the table of FHIR R4 elements a resource **requires** (`min` of 1 or more) that the
 * FHIR adapter writes a Data Absent Reason in place of when it removes one
 * (`src/generated/fhir-required-elements.ts`).
 *
 * Read from the published R4 (4.0.1) resource definitions at
 * `https://hl7.org/fhir/R4/profiles-resources.json`: every element of every resource
 * `StructureDefinition` whose `min` is 1 or more and whose type is one the pass can remove or empty
 * (a `Reference`, any primitive, which the pass removes when it does not fit the format R4 defines
 * for its type, a person datatype, an `Attachment`, an `Annotation`, an `Identifier` or a backbone
 * element), plus every element that reuses another's
 * definition through `contentReference`, so a nested `Questionnaire.item.item` reads as
 * `Questionnaire.item`. Only element paths are kept, never a description. Nothing reads the network
 * at build, test or run time: `pnpm generate:fhir` runs this script when the table is refreshed,
 * and its output is reviewed and committed as written, never formatted. The source is pinned by its
 * SHA-256 below.
 *
 *     pnpm generate:fhir
 */

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SOURCE = "https://hl7.org/fhir/R4/profiles-resources.json";

/**
 * The element types the pass can remove, or empty by removing every part of. Every primitive type is
 * one: a primitive that does not fit the format R4 defines for its type is removed.
 */
const REMOVABLE_TYPES: ReadonlySet<string> = new Set([
  "Reference",
  "string",
  "markdown",
  "uri",
  "url",
  "canonical",
  "oid",
  "uuid",
  "id",
  "code",
  "boolean",
  "integer",
  "decimal",
  "positiveInt",
  "unsignedInt",
  "base64Binary",
  "time",
  "Annotation",
  "HumanName",
  "Address",
  "ContactPoint",
  "Attachment",
  "Identifier",
  "date",
  "dateTime",
  "instant",
  "BackboneElement",
]);

interface ElementDefinition {
  readonly path: string;
  readonly min?: number;
  readonly type?: readonly { readonly code: string }[];
  readonly contentReference?: string;
}

interface StructureDefinition {
  readonly resourceType: string;
  readonly kind?: string;
  readonly derivation?: string;
  readonly snapshot?: { readonly element: readonly ElementDefinition[] };
}

interface DefinitionBundle {
  readonly entry: readonly { readonly resource: StructureDefinition }[];
}

/**
 * The SHA-256 of the published R4 (4.0.1) file this script reads, as it was fetched when the
 * committed table was written. A file whose bytes differ is refused, so the table changes only when
 * this pin is moved in a reviewed change.
 */
const PINNED: Readonly<Record<string, string>> = {
  "https://hl7.org/fhir/R4/profiles-resources.json":
    "d062516a420265da6d248e1d2b5d2a4aa9709c3c637807fe48e278054dffa114",
};

/** Fetch one pinned source and parse it, refusing bytes whose SHA-256 is not the pinned one. */
async function fetchPinned(source: string, timeoutMs: number): Promise<unknown> {
  const response = await fetch(source, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${source}: HTTP ${String(response.status)}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== PINNED[source]) {
    throw new Error(`${source}: SHA-256 ${digest} is not the pinned ${String(PINNED[source])}`);
  }
  return JSON.parse(bytes.toString("utf8")) as unknown;
}

async function main(): Promise<void> {
  const bundle = (await fetchPinned(SOURCE, 120_000)) as DefinitionBundle;

  const required = new Set<string>();
  const aliases = new Map<string, string>();
  for (const { resource } of bundle.entry) {
    if (resource.resourceType !== "StructureDefinition") continue;
    if (resource.kind !== "resource" || resource.derivation !== "specialization") continue;
    for (const element of resource.snapshot?.element ?? []) {
      if (!element.path.includes(".")) continue;
      if (element.contentReference !== undefined) {
        aliases.set(element.path, element.contentReference.replace(/^.*#/, ""));
      }
      if ((element.min ?? 0) < 1) continue;
      const types =
        element.type?.map((t) => t.code) ??
        (element.contentReference === undefined ? [] : ["BackboneElement"]);
      if (!types.some((t) => REMOVABLE_TYPES.has(t))) continue;
      if (element.path.endsWith("[x]")) {
        // A choice element is written under one concrete name per type: content[x] as
        // contentString, contentAttachment, contentReference.
        const base = element.path.slice(0, -3);
        for (const t of types) required.add(`${base}${t.charAt(0).toUpperCase()}${t.slice(1)}`);
      } else {
        required.add(element.path);
      }
    }
  }

  const requiredLines = [...required].sort().map((path) => `  ${JSON.stringify(path)},`);
  const aliasLines = [...aliases.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([from, to]) => `  [${JSON.stringify(from)}, ${JSON.stringify(to)}],`);

  const out = `/**
 * The FHIR R4 elements a resource **requires** (\`min\` of 1 or more) whose type the pass can remove
 * or empty, as the R4 (4.0.1) resource definitions publish them (retrieved from
 * \`${SOURCE}\`). A choice element is listed under each concrete name it is written as
 * (\`content[x]\` as \`contentString\`, \`contentAttachment\` and \`contentReference\`).
 *
 * Generated by \`pnpm generate:fhir\` (\`scripts/fhir-required-elements.ts\`); refresh by running it, never by hand.
 *
 * @packageDocumentation
 * @internal
 */

/** Every required element path, \`Resource.element\` and \`Resource.backbone.element\`. @internal */
export const FHIR_REQUIRED_ELEMENTS: ReadonlySet<string> = new Set<string>([
${requiredLines.join("\n")}
]);

/**
 * Every element that reuses another element's definition (\`contentReference\`), mapped to the path
 * it reuses, so a nested \`Questionnaire.item.item\` is read as \`Questionnaire.item\`. @internal
 */
export const FHIR_ELEMENT_ALIASES: ReadonlyMap<string, string> = new Map<string, string>([
${aliasLines.join("\n")}
]);
`;
  writeFileSync(join(ROOT, "src/generated/fhir-required-elements.ts"), out);
  process.stdout.write(
    `${String(required.size)} required elements, ${String(aliases.size)} aliases\n`,
  );
}

await main();
