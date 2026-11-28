/**
 * The library's output **label**: factored into its own module so any internal module (the report
 * builder, the format adapters) can read it without importing the public barrel (`index.ts`) and
 * creating an import cycle.
 *
 * @packageDocumentation
 */

/**
 * The label the library applies to its output. Deliberately **not** "de-identified", and never a
 * claim that the output meets a regulation: that determination is always the consumer's.
 *
 * @example
 * ```ts
 * import { OUTPUT_LABEL } from "@cosyte/deid";
 *
 * OUTPUT_LABEL; // => "Safe-Harbor-transformed per the configured policy"
 * ```
 */
export const OUTPUT_LABEL = "Safe-Harbor-transformed per the configured policy";
