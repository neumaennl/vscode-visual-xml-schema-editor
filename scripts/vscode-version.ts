// Keeps the lowest supported VS Code version (`engines.vscode`), `@types/vscode`,
// `@types/node`, `.nvmrc` and the ECMAScript edition of the TypeScript and ESLint
// configurations in line. The extension host runs on the Node version of the
// Electron that VS Code ships, so these values are derived from it.
//
//   node scripts/vscode-version.ts update [version]
//     Shows the VS Code releases since the current minimum with their Electron and
//     Node versions and the ECMAScript edition, asks for the new minimum (unless
//     given), updates `package.json`, `.nvmrc` and the edition in the configurations,
//     and then installs that Node version (with nvm, nvm-windows or fnm) and runs
//     npm install, lint, the tests and the packaging.
//   node scripts/vscode-version.ts check
//     Fails if `@types/vscode`, `@types/node`, `.nvmrc` or the edition in the
//     configurations don't match `engines.vscode`.
import { createInterface, type Interface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { installNode, runWith } from "./lib/node-setup.ts";
import { editionProblems, readValues, valueProblems, writeEdition, writeValues } from "./lib/project-files.ts";
import { electronOf, listReleases, loadEdition, loadEditions, loadSharedData } from "./lib/release-data.ts";
import { deriveVersions, expectedValues, parseVersion, type DerivedVersions } from "./lib/versions.ts";

/** The terminal interface; only `question()` is used. */
type Asker = Pick<Interface, "question">;

/** The versions of a VS Code release with the ECMAScript edition of its Node version. */
type ReleaseRow = DerivedVersions & { edition?: string };

const STEPS = ["npm install", "npm run lint", "npm test", "npm run package", "npm run package:verify"];

/**
 * Formats rows as a text table with aligned columns.
 *
 * @param header - The column titles
 * @param rows - The cells
 * @returns The table
 */
function formatTable(header: string[], rows: string[][]): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]?.length ?? 0)));
  const line = (cells: string[]): string =>
    cells
      .map((c, i) => c.padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd();
  return [line(header), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

/**
 * Checks that `@types/vscode`, `@types/node`, `.nvmrc` and the ECMAScript edition
 * in the configurations match `engines.vscode`.
 *
 * @param dir - The folder with `package.json`, `.nvmrc` and the configurations
 * @returns The exit code: 0 if everything matches, 1 otherwise
 */
export async function check(dir = "."): Promise<number> {
  const vscode = parseVersion(readValues(dir).engines).join(".");
  const derived = deriveVersions(vscode, { ...(await loadSharedData()), electron: await electronOf(vscode) });
  const nodeMajor = parseVersion(derived.node)[0];
  const problems = [
    ...valueProblems(dir, expectedValues(derived)),
    ...editionProblems(dir, nodeMajor, await loadEdition(nodeMajor)),
  ];
  console.log(`VS Code ${vscode} ships Electron ${derived.electron} with Node ${derived.node}.`);
  for (const problem of problems) {
    console.error(problem);
  }
  if (problems.length > 0) {
    console.error("Run `npm run vscode:update -- " + vscode + "` to fix this.");
    return 1;
  }
  console.log("engines.vscode, @types/vscode, @types/node, .nvmrc and the ECMAScript edition match.");
  return 0;
}

/**
 * Shows the table of VS Code releases and asks for the new minimum version.
 *
 * @param rows - The derived versions per release
 * @param dates - Release date per VS Code version
 * @param current - The current minimum VS Code version
 * @param rl - The terminal interface
 * @returns The chosen VS Code version
 */
async function choose(rows: ReleaseRow[], dates: Record<string, string>, current: string, rl: Asker): Promise<string> {
  const header = [
    "VS Code",
    "Released",
    "Electron",
    "Node",
    "@types/vscode",
    "@types/node",
    "ECMAScript",
    "Node end of life",
  ];
  const cells = rows.map((r) => [
    r.vscode === current ? `${r.vscode} (current)` : r.vscode,
    dates[r.vscode] ?? "-",
    r.electron,
    r.node,
    r.typesVscode ?? "-",
    r.typesNode ?? "-",
    r.edition ?? "-",
    r.nodeEnd ?? "-",
  ]);
  console.log(`\n${formatTable(header, cells)}\n`);
  console.log("@types/vscode and @types/node show the highest published version that is not newer.");
  console.log("ECMAScript shows the target of the @tsconfig/bases configuration for the Node version.\n");
  for (;;) {
    const answer = (await rl.question("New minimum VS Code version: ")).trim();
    if (rows.some((r) => r.vscode === answer && r.typesVscode && r.typesNode && r.edition)) {
      return answer;
    }
    console.log(`Choose a version from the table that has both @types versions and an ECMAScript edition.`);
  }
}

/**
 * Asks whether to install the Node version and run the steps after the update.
 * Without a terminal, it does not ask.
 *
 * @param rl - The terminal interface
 * @param version - The Node version
 * @returns Whether to run the steps
 */
async function confirmSteps(rl: Asker, version: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    return false;
  }
  if (!process.env.NODE_AUTH_TOKEN) {
    console.log("NODE_AUTH_TOKEN is not set; npm install needs it for GitHub Packages.");
  }
  const answer = await rl.question(`Install Node ${version} and run ${STEPS.join(", ")} now? [Y/n] `);
  return !/^n/i.test(answer.trim());
}

/**
 * Installs the Node version and runs the steps, or prints them if the Node
 * version could not be installed.
 *
 * @param version - The Node version
 * @returns The exit code
 */
function runSteps(version: string): number {
  const folder = installNode(version);
  if (!folder) {
    console.error(`Could not install Node ${version} with nvm, nvm-windows or fnm.`);
    printSteps(version);
    return 1;
  }
  return runWith(folder, STEPS);
}

/**
 * Prints the steps to run after the update.
 *
 * @param version - The Node version
 */
function printSteps(version: string): void {
  console.log(`Install and use Node ${version}, then run:\n${STEPS.map((s) => `  ${s}`).join("\n")}`);
}

/**
 * Asks for the new minimum version unless it was given, writes the values that
 * follow from it, and asks whether to run the steps.
 *
 * @param rows - The derived versions per release
 * @param dates - Release date per VS Code version
 * @param current - The current minimum VS Code version
 * @param requested - The new minimum VS Code version, or undefined to ask
 * @param dir - The folder with `package.json`, `.nvmrc` and the configurations
 * @returns The Node version of the new minimum and whether to run the steps
 * @throws An {@link Error} if the version is not a release in the table or its Node version has no ECMAScript edition
 */
async function apply(
  rows: ReleaseRow[],
  dates: Record<string, string>,
  current: string,
  requested: string | undefined,
  dir: string
): Promise<{ nodeVersion: string; run: boolean }> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const vscode = requested ?? (await choose(rows, dates, current, rl));
    const derived = rows.find((r) => r.vscode === vscode);
    if (!derived) {
      throw new Error(`VS Code ${vscode} is not a release x.y.0 of microsoft/vscode`);
    }
    if (!derived.edition) {
      throw new Error(`There is no @tsconfig/bases configuration for Node ${parseVersion(derived.node)[0]}.`);
    }
    const values = expectedValues(derived);
    writeValues(dir, values);
    const changed = writeEdition(dir, derived.edition);
    console.log(
      `Set engines.vscode ${values.engines}, @types/vscode ${values.typesVscode}, ` +
        `@types/node ${values.typesNode}, .nvmrc ${values.nvmrc} and the ECMAScript edition ${derived.edition}` +
        (changed.length > 0 ? ` (changed ${changed.join(", ")}).` : ".")
    );
    return { nodeVersion: values.nvmrc, run: await confirmSteps(rl, values.nvmrc) };
  } finally {
    rl.close();
  }
}

/**
 * Updates the minimum VS Code version and the versions derived from it.
 *
 * @param requested - The new minimum VS Code version, or undefined to ask
 * @param dir - The folder with `package.json`, `.nvmrc` and the configurations
 * @returns The exit code
 * @throws An {@link Error} if no version is given and there is no terminal to ask
 */
export async function update(requested: string | undefined, dir = "."): Promise<number> {
  if (!requested && !process.stdin.isTTY) {
    throw new Error("Not running in a terminal: give the VS Code version, for example `update 1.125.0`.");
  }
  const current = parseVersion(readValues(dir).engines);
  const fromMinor = Math.min(current[1], requested ? parseVersion(requested)[1] : Infinity);
  const [shared, releases] = await Promise.all([loadSharedData(), listReleases(fromMinor)]);
  const derived = await Promise.all(
    releases.map(async (r) => deriveVersions(r.version, { ...shared, electron: await electronOf(r.version) }))
  );
  const nodeMajor = (r: DerivedVersions): number => parseVersion(r.node)[0];
  const editions = await loadEditions(derived.map(nodeMajor));
  const rows: ReleaseRow[] = derived.map((r) => ({ ...r, edition: editions.get(nodeMajor(r)) }));
  const dates = Object.fromEntries(releases.map((r) => [r.version, r.date]));
  const { nodeVersion, run } = await apply(rows, dates, current.join("."), requested, dir);
  if (!run) {
    printSteps(nodeVersion);
    return 0;
  }
  return runSteps(nodeVersion);
}

/**
 * Runs the command given on the command line.
 *
 * @param args - The command line arguments after the script name
 * @returns The exit code
 */
export async function main(args: string[]): Promise<number> {
  const [command, version] = args;
  if (command === "check") {
    return check();
  }
  if (command === "update") {
    return update(version);
  }
  console.error("Usage: node scripts/vscode-version.ts check | update [version]");
  return 2;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  );
}
