/**
 * The one way an adapter turns an error from its format's parser into this library's own.
 *
 * Several `@cosyte/*` parsers put raw bytes of the input on their parse error for debugging (a
 * `snippet` holding the first characters of an HL7 v2 message or an X12 interchange, or 16 bytes of a
 * DICOM file as hex), and a message or a context path can carry more. So nothing a parser throws is
 * passed on, and nothing of it is kept as a `cause`: the caller gets a {@link DeidError} carrying
 * `DEID_INPUT_UNPARSEABLE`, a fixed message naming the format, and the parser's code only when that
 * code is a member of a registry the parser publishes.
 *
 * @packageDocumentation
 * @internal
 */

import { DeidError, FATAL_CODES } from "./codes.js";

/** The formats an adapter reads input through, and the fixed label each refusal names. */
const PARSER_LABELS = {
  hl7: "HL7 v2",
  ccda: "C-CDA",
  fhir: "FHIR JSON",
  x12: "X12",
  ncpdp: "NCPDP Telecom",
  dicom: "DICOM Part 10",
} as const;

/** A format whose parser an adapter reads input through. @internal */
export type PeerFormat = keyof typeof PARSER_LABELS;

/**
 * The set of codes a parser publishes, from its code registries.
 *
 * @param registries - The parser's exported code registries (`FATAL_CODES`, `WARNING_CODES`, ...).
 * @returns Every value of every registry.
 * @internal
 */
export function knownCodes(
  ...registries: readonly Readonly<Record<string, string>>[]
): ReadonlySet<string> {
  return new Set(registries.flatMap((registry) => Object.values(registry)));
}

/**
 * The code a thrown value carries, kept only when it is a member of the parser's published codes, so
 * a code field that ever held anything else is withheld whole.
 *
 * @param err - What the parser threw.
 * @param known - The parser's published codes ({@link knownCodes}).
 * @returns The code, or `undefined` when it is absent or not a member.
 * @internal
 */
export function parserCodeOf(err: unknown, known: ReadonlySet<string>): string | undefined {
  // Read off a primitive, `code` is `undefined`; only a member of `known`, a string, is kept.
  const code = (err as { readonly code?: unknown } | null | undefined)?.code as string;
  return known.has(code) ? code : undefined;
}

/**
 * Run a parser over the caller's input, and refuse with `DEID_INPUT_UNPARSEABLE` if it throws.
 *
 * @param format - The format being read: it picks the fixed label the message names.
 * @param known - The parser's published codes ({@link knownCodes}).
 * @param read - The parse.
 * @param offsetOf - For a parser whose offsets can index the caller's buffer, the offset safe to
 *   keep, or `undefined`.
 * @returns What `read` returns.
 * @throws {DeidError} A `DeidError` with code `DEID_INPUT_UNPARSEABLE` when `read` throws anything.
 * @internal
 */
export function readOrRefuse<T>(
  format: PeerFormat,
  known: ReadonlySet<string>,
  read: () => T,
  offsetOf?: (err: unknown) => number | undefined,
): T {
  try {
    return read();
  } catch (err) {
    throw new DeidError(
      FATAL_CODES.DEID_INPUT_UNPARSEABLE,
      `the ${PARSER_LABELS[format]} parser refused the input, so there is no document to ` +
        "de-identify; the parser's own error is not passed on, because it can carry bytes of the input",
      { parserCode: parserCodeOf(err, known), byteOffset: offsetOf?.(err) },
    );
  }
}

/**
 * Re-read a pass's own output with the format's parser, and refuse with `DEID_OUTPUT_INVALID` if it
 * throws: the output is never handed back as a document its own parser will not read.
 *
 * @param format - The format being read: it picks the fixed label the message names.
 * @param known - The parser's published codes ({@link knownCodes}).
 * @param reread - The parse of the pass's output.
 * @returns What `reread` returns.
 * @throws {DeidError} A `DeidError` with code `DEID_OUTPUT_INVALID` when `reread` throws anything.
 * @internal
 */
export function rereadOrRefuse<T>(
  format: PeerFormat,
  known: ReadonlySet<string>,
  reread: () => T,
): T {
  try {
    return reread();
  } catch (err) {
    throw new DeidError(
      FATAL_CODES.DEID_OUTPUT_INVALID,
      `the ${PARSER_LABELS[format]} parser refused the de-identified output, so no document is ` +
        "returned; the parser's own error is not passed on, because it can carry bytes of the document",
      { parserCode: parserCodeOf(err, known) },
    );
  }
}
