// Downloads the data that the versions of a VS Code release are derived from: the VS Code releases,
// the Electron version of a release and the Node version of each Electron release, the published
// @types/vscode and @types/node versions, the Node release schedule, and the ECMAScript edition of the
// @tsconfig/bases configuration for a Node version. Used by vscode-version.ts.
import { compareVersions, parseVersion, type SharedData } from "./versions.ts";

/** A VS Code release with its release date. */
export interface Release {
  version: string;
  date: string;
}

interface ElectronRelease {
  version: string;
  node: string;
}

interface NpmDocument {
  versions: Record<string, object>;
}

interface GitHubRelease {
  tag_name: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
}

const SOURCES = {
  vscodeReleases: "https://api.github.com/repos/microsoft/vscode/releases",
  vscodeFile: (tag: string, file: string): string =>
    `https://raw.githubusercontent.com/microsoft/vscode/${tag}/${file}`,
  electronReleases: "https://releases.electronjs.org/releases.json",
  nodeSchedule: "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
  npmPackage: (name: string): string => `https://registry.npmjs.org/${name.replaceAll("/", "%2f")}`,
  tsconfigBase: (major: number): string =>
    `https://raw.githubusercontent.com/tsconfig/bases/main/bases/node${major}.json`,
};

/**
 * Fetches a URL that may not exist.
 *
 * @param url - The URL
 * @param headers - Additional request headers
 * @returns The response, or undefined for HTTP 404
 * @throws An {@link Error} if the request fails for another reason
 */
async function requestIfFound(url: string, headers: Record<string, string> = {}): Promise<Response | undefined> {
  const response = await fetch(url, { headers });
  if (response.status === 404) {
    return undefined;
  }
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  return response;
}

/**
 * Fetches a URL.
 *
 * @param url - The URL
 * @param headers - Additional request headers
 * @returns The response
 * @throws An {@link Error} if the request fails
 */
async function request(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await requestIfFound(url, headers);
  if (!response) {
    throw new Error(`${url}: HTTP 404`);
  }
  return response;
}

/**
 * Fetches a URL and parses its body as JSON.
 *
 * @param url - The URL
 * @param headers - Additional request headers
 * @returns The parsed body
 * @throws An {@link Error} if the request fails
 */
async function downloadJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  return (await (await request(url, headers)).json()) as T;
}

/**
 * Fetches a URL and returns its body as text.
 *
 * @param url - The URL
 * @returns The body
 * @throws An {@link Error} if the request fails
 */
async function downloadText(url: string): Promise<string> {
  return (await request(url)).text();
}

/**
 * Returns the published versions of an npm package.
 *
 * @param name - The package name
 * @returns The versions
 */
async function npmVersions(name: string): Promise<string[]> {
  const accept = { Accept: "application/vnd.npm.install-v1+json" };
  const doc = await downloadJson<NpmDocument>(SOURCES.npmPackage(name), accept);
  return Object.keys(doc.versions);
}

/**
 * Downloads the data that does not depend on the VS Code release.
 *
 * @returns The lookup data
 */
export async function loadSharedData(): Promise<SharedData> {
  const [electron, typesVscode, typesNode, nodeSchedule] = await Promise.all([
    downloadJson<ElectronRelease[]>(SOURCES.electronReleases),
    npmVersions("@types/vscode"),
    npmVersions("@types/node"),
    downloadJson<SharedData["nodeSchedule"]>(SOURCES.nodeSchedule),
  ]);
  const electronNode = Object.fromEntries(electron.map((r) => [r.version, r.node]));
  return { electronNode, typesVscode, typesNode, nodeSchedule };
}

/**
 * Reads the Electron version from the `.npmrc` of VS Code. The VS Code build
 * uses this `target`, not the `electron` entry in its `package.json`.
 *
 * @param npmrc - The content of the `.npmrc`
 * @returns The Electron version, if the file has a target
 */
function parseElectronTarget(npmrc: string): string | undefined {
  return /^target\s*=\s*"?([\d.]+)"?\s*$/m.exec(npmrc)?.[1];
}

/**
 * Looks up the Electron version of a VS Code release.
 *
 * @param vscode - The VS Code version (a tag in `microsoft/vscode`)
 * @returns The Electron version
 * @throws An {@link Error} if the tag has no `.npmrc` with a target
 */
export async function electronOf(vscode: string): Promise<string> {
  const electron = parseElectronTarget(await downloadText(SOURCES.vscodeFile(vscode, ".npmrc")));
  if (!electron) {
    throw new Error(`No Electron target in the .npmrc of VS Code ${vscode}`);
  }
  return electron;
}

/**
 * Lists the VS Code releases `x.y.0` from the given minor version on, with their
 * release dates, newest last. Uses `GITHUB_TOKEN` or `GH_TOKEN` if set.
 *
 * @param fromMinor - The lowest minor version to list
 * @returns The releases
 */
export async function listReleases(fromMinor: number): Promise<Release[]> {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const releases: Release[] = [];
  for (let page = 1; ; page++) {
    const batch = await downloadJson<GitHubRelease[]>(`${SOURCES.vscodeReleases}?per_page=100&page=${page}`, headers);
    for (const r of batch) {
      const match = /^1\.(\d+)\.0$/.exec(r.tag_name);
      if (match && !r.draft && !r.prerelease && Number(match[1]) >= fromMinor) {
        releases.push({ version: r.tag_name, date: r.published_at.slice(0, 10) });
      }
    }
    const oldest = batch.at(-1)?.tag_name;
    if (batch.length < 100 || (oldest && parseVersion(oldest)[1] < fromMinor)) {
      break;
    }
  }
  return releases.sort((a, b) => compareVersions(parseVersion(a.version), parseVersion(b.version)));
}

/**
 * Takes the ECMAScript edition from the `target` of a `@tsconfig/bases` configuration.
 *
 * The edition is only the `target` of the base (for example `es2024` for Node 24); its `ESNext.*`
 * libraries are left out, because their content changes with every TypeScript release.
 *
 * @param text - The configuration
 * @param url - Where it comes from, for messages
 * @returns The edition in upper case, for example `ES2024`
 * @throws An {@link Error} if the text is not JSON or its target is not an edition `ESxxxx`
 */
function parseBaseEdition(text: string, url: string): string {
  let config: { compilerOptions?: { target?: unknown } };
  try {
    config = JSON.parse(text) as typeof config;
  } catch {
    throw new Error(`${url}: not valid JSON.`);
  }
  const target = config.compilerOptions?.target;
  if (typeof target !== "string" || !/^es\d{4}$/i.test(target)) {
    throw new Error(`${url}: expected a target ESxxxx, found ${JSON.stringify(target)}.`);
  }
  return target.toUpperCase();
}

/**
 * Downloads the ECMAScript edition of the `@tsconfig/bases` configuration for a Node major version.
 *
 * @param major - The major version of Node
 * @returns The edition, or undefined if there is no configuration for the version
 * @throws An {@link Error} if the request fails for another reason or the configuration has no edition
 */
export async function loadEdition(major: number): Promise<string | undefined> {
  const url = SOURCES.tsconfigBase(major);
  const response = await requestIfFound(url);
  return response && parseBaseEdition(await response.text(), url);
}

/**
 * Downloads the ECMAScript editions for several Node major versions.
 *
 * @param majors - The major versions of Node
 * @returns The edition per major version, undefined for those without a configuration
 */
export async function loadEditions(majors: number[]): Promise<Map<number, string | undefined>> {
  const unique = [...new Set(majors)];
  const editions = await Promise.all(unique.map(loadEdition));
  return new Map(unique.map((major, i) => [major, editions[i]]));
}
