/**
 * Shared helpers for command error handling and output formatting.
 */

import { AppError } from "./exceptions.js";

/**
 * Run an async action with consistent error handling.
 * Catches AppError and formats output based on JSON mode.
 */
export async function withErrorHandling(
  jsonMode: boolean,
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
  } catch (err) {
    if (err instanceof AppError) {
      if (jsonMode) {
        console.log(JSON.stringify(err.toDict()));
      } else {
        console.error(`Error: ${err.message}`);
      }
      process.exit(1);
    }
    throw err;
  }
}

/**
 * Build a label like "Python  Trending Repos  (weekly)" from filter options.
 */
export function buildLabel(
  resource: string,
  language?: string,
  since?: string,
): string {
  const parts: string[] = [];
  if (language) parts.push(language.charAt(0).toUpperCase() + language.slice(1));
  parts.push(resource);
  if (since && since !== "daily") parts.push(`(${since})`);
  return parts.join("  ");
}
