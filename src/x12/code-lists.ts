/**
 * The lookup over the **X12 005010 code lists** the X12 adapter checks a code position against. The
 * lists themselves are generated data (`../generated/x12-code-lists.js`); the code that reads them is
 * here, so coverage and mutation testing reach it as they reach every other line of the adapter.
 *
 * @packageDocumentation
 * @internal
 */

import { X12_CODE_LISTS, type X12CodeListElement } from "../generated/x12-code-lists.js";

export type { X12CodeListElement };

/** The data element numbers a code list is held for. */
export const X12_CODE_LIST_ELEMENTS: readonly X12CodeListElement[] = Object.freeze(
  Object.keys(X12_CODE_LISTS) as X12CodeListElement[],
);

const SETS = new Map<string, ReadonlySet<string>>(
  Object.entries(X12_CODE_LISTS).map(([element, values]) => [
    element,
    new Set<string>(values.split(" ")),
  ]),
);

/**
 * The complete 005010 code list of one data element, exactly as the dictionary spells each code.
 *
 * @param element - The data element number, e.g. `"128"` for the reference identification qualifier.
 * @returns The element's code values.
 * @internal
 */
export function x12CodeList(element: X12CodeListElement): ReadonlySet<string> {
  return SETS.get(element) as ReadonlySet<string>;
}
