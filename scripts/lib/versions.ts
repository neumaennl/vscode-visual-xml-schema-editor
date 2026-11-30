// Version numbers, and the versions that follow from a VS Code release: the Node version of its
// Electron, the matching @types/vscode and @types/node, and the values of `package.json` and `.nvmrc`.
// Reads nothing from the network or the disk; release-data.ts downloads the data.

/** A parsed version: major, minor and patch. */
export type Version = [number, number, number];

/** The versions that belong to a VS Code release. */
export interface DerivedVersions {
  vscode: string;
  electron: string;
  node: string;
  typesVscode?: string;
  typesNode?: string;
  nodeEnd?: string;
}

/** The lookup data that does not depend on the VS Code release. */
export interface SharedData {
  electronNode: Record<string, string>;
  typesVscode: string[];
  typesNode: string[];
  nodeSchedule: Partial<Record<string, { end: string }>>;
}

/** The values of `package.json` and `.nvmrc` that follow from a VS Code release. */
export interface ExpectedValues {
  engines: string;
  typesVscode: string;
  typesNode: string;
  nvmrc: string;
}

/**
 * Parses a version like `1.125.0`, optionally prefixed with `^`, `~` or `v`.
 *
 * @param text - The version or version range
 * @returns Major, minor and patch
 * @throws An {@link Error} if the text is not a version
 */
export function parseVersion(text: string): Version {
  const match = /^[\^~v]?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
  if (!match) {
    throw new Error(`Not a version: "${text}"`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Compares two parsed versions.
 *
 * @param a - The first version
 * @param b - The second version
 * @returns A negative number, zero or a positive number if `a` is lower, equal or higher
 */
export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * Finds the highest release with the given major version and a minor version that
 * is not higher than the given one. Pre-releases are ignored.
 *
 * @param versions - The published versions of a package
 * @param major - The required major version
 * @param maxMinor - The highest allowed minor version
 * @returns The highest matching version, if any
 * @example
 * ```typescript
 * highestAtOrBelow(["24.12.2", "24.13.1", "24.19.1"], 24, 15); // "24.13.1"
 * ```
 */
function highestAtOrBelow(versions: string[], major: number, maxMinor: number): string | undefined {
  return versions
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .map(parseVersion)
    .filter(([ma, mi]) => ma === major && mi <= maxMinor)
    .sort(compareVersions)
    .pop()
    ?.join(".");
}

/**
 * Derives the versions that belong to a VS Code release.
 *
 * @param vscode - The VS Code version, for example `1.125.0`
 * @param data - The lookup data and the Electron version of the release
 * @returns The derived versions
 * @throws An {@link Error} if the Node version of the Electron release is unknown
 */
export function deriveVersions(vscode: string, data: SharedData & { electron: string }): DerivedVersions {
  const node = data.electronNode[data.electron];
  if (!node) {
    throw new Error(`Unknown Node version for Electron ${data.electron}`);
  }
  const [, vsMinor] = parseVersion(vscode);
  const [nodeMajor, nodeMinor] = parseVersion(node);
  return {
    vscode,
    electron: data.electron,
    node,
    typesVscode: highestAtOrBelow(data.typesVscode, 1, vsMinor),
    typesNode: highestAtOrBelow(data.typesNode, nodeMajor, nodeMinor),
    nodeEnd: data.nodeSchedule[`v${nodeMajor}`]?.end,
  };
}

/**
 * Turns derived versions into the values for `package.json` and `.nvmrc`.
 *
 * @param derived - The derived versions
 * @returns The expected values
 * @throws An {@link Error} if no matching `@types` package exists
 */
export function expectedValues(derived: DerivedVersions): ExpectedValues {
  if (!derived.typesVscode || !derived.typesNode) {
    throw new Error(`No matching @types/vscode or @types/node for VS Code ${derived.vscode}`);
  }
  const tilde = (version: string): string => `~${parseVersion(version).slice(0, 2).join(".")}.0`;
  return {
    engines: `^${derived.vscode}`,
    typesVscode: tilde(derived.typesVscode),
    typesNode: tilde(derived.typesNode),
    nvmrc: derived.node,
  };
}
