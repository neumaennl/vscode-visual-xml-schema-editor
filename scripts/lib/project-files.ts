// The values in the files of the project that follow from the lowest supported VS Code version:
// engines.vscode, @types/vscode and @types/node in `package.json`, the Node version in `.nvmrc`, and the
// ECMAScript edition in the TypeScript and ESLint configurations. Reads, checks and writes them. Used by
// vscode-version.ts, and readTarget() by vite.config.ts.
//
// The configurations name the edition in `target`, in the `ESxxxx` entries of `lib` (other entries such
// as `DOM` stay) and, in `eslint.config.mjs`, in `ecmaVersion`.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExpectedValues } from "./versions.ts";

/** A place in a configuration that names the ECMAScript edition. */
interface EditionUse {
  file: string;
  setting: string;
  /** The edition, for example `ES2024`. */
  value: string;
}

/** How a kind of configuration file names the edition. */
interface EditionRule {
  /** Whether the rule applies to a file name. */
  applies: (file: string) => boolean;
  /** Lists the settings and editions in the text of a file. */
  find: (text: string) => Array<{ setting: string; value: string }>;
  /** Replaces every edition in the text of a file. */
  replace: (text: string, edition: string) => string;
}

const TSCONFIG = /^tsconfig.*\.json$/;
const ESLINT_CONFIG = "eslint.config.mjs";
// Each pattern has three groups: the text before the value of a setting, the value, and the text after it.
const TARGET = /("target"\s*:\s*")(es\d{4})(")/gi;
const LIB = /("lib"\s*:\s*\[)([^\]]*)(\])/gi;
const LIB_ENTRY = /(")(es\d{4})(")/gi;
const ECMA_VERSION = /(ecmaVersion\s*:\s*)(\d{4})(\b)/g;

/**
 * Returns all matches of a global regular expression in a text.
 *
 * @param regex - The regular expression, with the flag `g`
 * @param text - The text
 * @returns The matches
 */
function matches(regex: RegExp, text: string): RegExpExecArray[] {
  return [...text.matchAll(regex)];
}

/**
 * Returns the value of the setting that a match found, the second of its three groups.
 *
 * @param match - The match of one of the patterns
 * @returns The value, such as `es2024`
 * @throws An {@link Error} if the group did not take part in the match
 */
function settingValueOf(match: RegExpExecArray): string {
  const value = match[2];
  if (value === undefined) {
    throw new Error(`The pattern has no second group: ${match[0]}`);
  }
  return value;
}

/**
 * Replaces the value of the setting in every match, the second of its three groups, and keeps the text
 * before and after it.
 *
 * @param text - The text
 * @param regex - One of the patterns, with the flag `g`
 * @param value - Returns the new value from the old one
 * @returns The changed text
 */
function replaceSettingValue(text: string, regex: RegExp, value: (old: string) => string): string {
  return text.replace(regex, (_match, before: string, old: string, after: string) => `${before}${value(old)}${after}`);
}

const RULES: EditionRule[] = [
  {
    applies: (file) => TSCONFIG.test(file),
    find: (text) => [
      ...matches(TARGET, text).map((m) => ({ setting: "target", value: settingValueOf(m).toUpperCase() })),
      ...matches(LIB, text).flatMap((lib) =>
        matches(LIB_ENTRY, settingValueOf(lib)).map((m) => ({ setting: "lib", value: settingValueOf(m).toUpperCase() }))
      ),
    ],
    replace: (text, edition) =>
      replaceSettingValue(
        replaceSettingValue(text, TARGET, () => edition),
        LIB,
        (entries) => replaceSettingValue(entries, LIB_ENTRY, () => edition)
      ),
  },
  {
    applies: (file) => file === ESLINT_CONFIG,
    find: (text) =>
      matches(ECMA_VERSION, text).map((m) => ({ setting: "ecmaVersion", value: `ES${settingValueOf(m)}` })),
    replace: (text, edition) => replaceSettingValue(text, ECMA_VERSION, () => edition.slice(2)),
  },
];

/**
 * Lists the configuration files of the project that name the edition, with their rule.
 *
 * @param dir - The root folder of the project
 * @returns The file names and their rules, sorted by name
 */
function configFiles(dir: string): Array<{ file: string; rule: EditionRule }> {
  return readdirSync(dir)
    .sort()
    .flatMap((file) => RULES.filter((rule) => rule.applies(file)).map((rule) => ({ file, rule })));
}

/**
 * Finds every place in the configurations that names the ECMAScript edition.
 *
 * @param dir - The root folder of the project
 * @returns The places, in the order of the files and within a file
 */
function findEditions(dir: string): EditionUse[] {
  return configFiles(dir).flatMap(({ file, rule }) =>
    rule.find(readFileSync(join(dir, file), "utf8")).map((use) => ({ file, ...use }))
  );
}

/**
 * Reads the ECMAScript edition in the `target` of a TypeScript configuration.
 *
 * @param path - The path of the configuration
 * @returns The edition, for example `ES2024`
 * @throws An {@link Error} if the configuration has no target `ESxxxx`
 */
// fallow-ignore-next-line unused-export -- vite.config.ts uses it, which the production mode leaves out
export function readTarget(path: string): string {
  const target = matches(TARGET, readFileSync(path, "utf8"))[0]?.[2];
  if (!target) {
    throw new Error(`${path}: expected a target ESxxxx.`);
  }
  return target.toUpperCase();
}

/**
 * Checks the configurations against the ECMAScript edition of a Node major version.
 *
 * @param dir - The root folder of the project
 * @param major - The major version of Node
 * @param edition - Its edition from `@tsconfig/bases`, or undefined if there is none
 * @returns One message per problem, empty if all places name the edition
 */
export function editionProblems(dir: string, major: number, edition: string | undefined): string[] {
  if (!edition) {
    return [`There is no @tsconfig/bases configuration for Node ${major}.`];
  }
  return findEditions(dir)
    .filter((use) => use.value !== edition)
    .map((use) => `${use.file}: ${use.setting} is ${use.value}, expected ${edition}`);
}

/**
 * Replaces the ECMAScript edition in all configurations. Only the editions are
 * changed; the rest of each file, including its line endings, stays as it is.
 *
 * @param dir - The root folder of the project
 * @param edition - The edition, for example `ES2024`
 * @returns The names of the files that changed
 */
export function writeEdition(dir: string, edition: string): string[] {
  const changed = new Set<string>();
  for (const { file, rule } of configFiles(dir)) {
    const path = join(dir, file);
    const text = readFileSync(path, "utf8");
    const replaced = rule.replace(text, edition);
    if (replaced !== text) {
      writeFileSync(path, replaced);
      changed.add(file);
    }
  }
  return [...changed];
}

/** The parts of `package.json` that are read and written. */
interface PackageJson {
  engines: { vscode: string };
  devDependencies: Record<string, string>;
}

/** Where each value is in the project, for messages. */
const VALUE_LABELS: Record<keyof ExpectedValues, string> = {
  engines: "engines.vscode",
  typesVscode: "@types/vscode",
  typesNode: "@types/node",
  nvmrc: ".nvmrc",
};

/**
 * Reads `package.json`.
 *
 * @param dir - The root folder of the project
 * @returns The parsed file and its text
 */
function readPackageJson(dir: string): { pkg: PackageJson; text: string } {
  const text = readFileSync(join(dir, "package.json"), "utf8");
  return { pkg: JSON.parse(text) as PackageJson, text };
}

/**
 * Reads the values from `package.json` and `.nvmrc`.
 *
 * @param dir - The root folder of the project
 * @returns The values; a missing `@types` package is `(missing)`
 */
export function readValues(dir: string): ExpectedValues {
  const { pkg } = readPackageJson(dir);
  return {
    engines: pkg.engines.vscode,
    typesVscode: pkg.devDependencies["@types/vscode"] ?? "(missing)",
    typesNode: pkg.devDependencies["@types/node"] ?? "(missing)",
    nvmrc: readFileSync(join(dir, ".nvmrc"), "utf8").trim(),
  };
}

/**
 * Checks the values in `package.json` and `.nvmrc` against the expected ones.
 *
 * @param dir - The root folder of the project
 * @param expected - The values that follow from the VS Code version
 * @returns One message per value that differs, empty if all match
 */
export function valueProblems(dir: string, expected: ExpectedValues): string[] {
  const actual = readValues(dir);
  const keys = Object.keys(expected) as Array<keyof ExpectedValues>;
  return keys
    .filter((key) => expected[key] !== actual[key])
    .map((key) => `${VALUE_LABELS[key]}: is "${actual[key]}", expected "${expected[key]}"`);
}

/**
 * Writes the values into `package.json` and `.nvmrc`. The other fields of `package.json` stay, and both
 * files keep the line endings of `package.json` (Git may check files out with CRLF on Windows).
 *
 * @param dir - The root folder of the project
 * @param values - The values to write
 */
export function writeValues(dir: string, values: ExpectedValues): void {
  const { pkg, text } = readPackageJson(dir);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  pkg.engines.vscode = values.engines;
  pkg.devDependencies["@types/vscode"] = values.typesVscode;
  pkg.devDependencies["@types/node"] = values.typesNode;
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`.replace(/\n/g, eol));
  writeFileSync(join(dir, ".nvmrc"), `${values.nvmrc}${eol}`);
}
