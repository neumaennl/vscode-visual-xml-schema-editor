// Checks the rule "Named types" of docs/development-guidelines.md in the production code of shared/, src/
// and webview-src/, without the generated classes, tests, test helpers and mocks, and fails if the same
// anonymous type occurs more than once (see lib/anonymous-types.ts).
//
//   node scripts/check-anonymous-types.ts
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepeatedTypes } from "./lib/anonymous-types.ts";

/** The folders of the production code. */
const PRODUCTION_ROOTS = ["shared", "src", "webview-src"];

/** Folders that hold no production code: generated classes, tests and their helpers, and mocks. */
const SKIPPED_FOLDERS = new Set(["generated", "__tests__", "__mocks__", "node_modules"]);

/**
 * Lists the TypeScript files of the production code below a folder.
 *
 * @param dir - The folder
 * @returns The paths of the files
 */
function productionFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_FOLDERS.has(entry.name) ? [] : productionFiles(path);
    }
    return entry.name.endsWith(".ts") && !/\.test(-d)?\.ts$/.test(entry.name) ? [path] : [];
  });
}

/**
 * Checks the production code for anonymous types that occur more than once and prints the result.
 *
 * @param root - The root folder of the project
 * @returns The exit code: 0 if no anonymous type occurs twice, 1 otherwise
 */
export function check(root = "."): number {
  const files = PRODUCTION_ROOTS.flatMap((folder) => productionFiles(join(root, folder))).map((path) => ({
    path: relative(root, path),
    text: readFileSync(path, "utf8"),
  }));
  const repeated = findRepeatedTypes(files);
  for (const { type, places } of repeated) {
    console.error(`✗ ${type} occurs ${places.length} times: ${places.join(", ")}`);
  }
  if (repeated.length > 0) {
    console.error(`Name these types once and use the names (see "Named types" in docs/development-guidelines.md).`);
    return 1;
  }
  console.log(`✓ No anonymous type occurs twice in ${files.length} files`);
  return 0;
}

// Runs the check only when Node was started with this file (`process.argv[1]` is its absolute path), not
// when the tests import it. ES modules have no `require.main === module`, so the start path, as a file URL,
// is compared with the URL of this module.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = check();
}
