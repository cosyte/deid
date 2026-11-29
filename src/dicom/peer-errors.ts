/**
 * What the DICOM adapter throws in place of an error from `@cosyte/dicom`.
 *
 * `parseDicom` throws a `DicomParseError` whose `snippet` is 16 raw bytes of the file (a patient's
 * name, if that is where the parse stopped), and whose message can carry a context path. The
 * delegated Annex E pass throws a `DeidentifyError` whose message can repeat an option the caller
 * passed. Neither is passed on: each becomes a {@link DeidError} with a fixed message, keeping the
 * peer's code only when it is a member of a registry `@cosyte/dicom` publishes.
 *
 * @packageDocumentation
 * @internal
 */

import {
  DEIDENTIFY_ERROR_CODES,
  DicomParseError,
  FATAL_CODES as DICOM_FATAL_CODES,
  OFFSET_FRAMES,
  WARNING_CODES as DICOM_WARNING_CODES,
} from "@cosyte/dicom";

import { DeidError, FATAL_CODES } from "../codes.js";
import { knownCodes, parserCodeOf } from "../peer-error.js";

/** Every code a `DicomParseError` can carry: a fatal, or an escalated warning. @internal */
export const DICOM_PARSE_CODES: ReadonlySet<string> = knownCodes(
  DICOM_FATAL_CODES,
  DICOM_WARNING_CODES,
);

/** Every code the delegated Annex E pass throws with. */
const DICOM_DEIDENTIFY_CODES: ReadonlySet<string> = knownCodes(DEIDENTIFY_ERROR_CODES);

/**
 * The code the delegated pass refuses an option with, read from its registry. `@cosyte/dicom` 0.2
 * names it `DICOM_DEIDENT_INVALID_OPTIONS` under a key of the same name; 0.1 names it
 * `INVALID_OPTIONS`. Every release the peer range admits holds one of the two keys.
 *
 * @param registry - `DEIDENTIFY_ERROR_CODES` of the installed release.
 * @returns The option-refusal code.
 * @internal
 */
export function invalidOptionsCode(registry: {
  readonly DICOM_DEIDENT_INVALID_OPTIONS?: string;
  readonly INVALID_OPTIONS?: string;
}): string | undefined {
  return registry.DICOM_DEIDENT_INVALID_OPTIONS ?? registry.INVALID_OPTIONS;
}

/** The option-refusal code of the installed release. */
const INVALID_OPTIONS_CODE = invalidOptionsCode(DEIDENTIFY_ERROR_CODES);

/**
 * The byte offset of a `DicomParseError`, kept only when it indexes the caller's own buffer.
 *
 * An offset in any other frame counts from the start of a slice whose start is a declared length off
 * the wire, so it is withheld, as is anything that is not a non-negative integer.
 *
 * @param err - What `parseDicom` threw.
 * @returns The offset from the start of the input, or `undefined`.
 * @internal
 */
export function dicomInputOffset(err: unknown): number | undefined {
  if (!(err instanceof DicomParseError) || err.offsetFrame !== OFFSET_FRAMES.INPUT)
    return undefined;
  return Number.isSafeInteger(err.byteOffset) && err.byteOffset >= 0 ? err.byteOffset : undefined;
}

/** The refusal for an option the delegated pass will not use. Fixed text: it repeats no option. */
const DELEGATED_OPTION_REFUSED_MESSAGE =
  "@cosyte/dicom's Annex E pass refused an option this run passed it: the uidRoot must be a " +
  "dotted-decimal OID prefix (such as 2.25) short enough to append a value component within 64 " +
  "characters; nothing was de-identified";

/** The refusal for a dataset the delegated pass will not de-identify. Fixed text. */
const DELEGATED_DATASET_REFUSED_MESSAGE =
  "@cosyte/dicom's Annex E pass refused this dataset (it refuses an object under a JPIP Referenced " +
  "Transfer Syntax, whose Pixel Data Provider URL no Annex E action removes); nothing was " +
  "de-identified and no dataset or bytes are returned";

/**
 * Run the delegated Annex E pass, and refuse with this library's own error if it throws.
 *
 * @param delegate - The call into `@cosyte/dicom`'s `deidentify`.
 * @returns What `delegate` returns.
 * @throws {DeidError} A `DeidError`: `DEID_POLICY_INVALID` when the pass refused an option, and
 *   `DEID_FORMAT_UNSUPPORTED` for anything else it throws.
 * @internal
 */
export function delegateOrRefuse<T>(delegate: () => T): T {
  try {
    return delegate();
  } catch (err) {
    const parserCode = parserCodeOf(err, DICOM_DEIDENTIFY_CODES);
    if (parserCode === INVALID_OPTIONS_CODE) {
      throw new DeidError(FATAL_CODES.DEID_POLICY_INVALID, DELEGATED_OPTION_REFUSED_MESSAGE, {
        parserCode,
      });
    }
    throw new DeidError(FATAL_CODES.DEID_FORMAT_UNSUPPORTED, DELEGATED_DATASET_REFUSED_MESSAGE, {
      parserCode,
    });
  }
}
