import { release, releasesPage, stubFetch, tsconfigBaseUrl } from "../__tests__/releaseTestHelpers.ts";
import { electronOf, listReleases, loadEdition, loadEditions, loadSharedData } from "./release-data.ts";

const NODE24_BASE = {
  compilerOptions: { lib: ["es2024", "ESNext.Array", "ESNext.Promise"], module: "nodenext", target: "es2024" },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("release-data", () => {
  describe("loadSharedData", () => {
    test("should load the Electron releases, the @types versions and the Node schedule", async () => {
      const fetchMock = stubFetch({
        "https://releases.electronjs.org/releases.json": [{ version: "42.3.0", node: "24.15.0" }],
        "https://registry.npmjs.org/@types%2fvscode": { versions: { "1.125.0": {} } },
        "https://registry.npmjs.org/@types%2fnode": { versions: { "24.13.6": {}, "24.19.1": {} } },
        "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json": { v24: { end: "2028-04-30" } },
      });

      const shared = await loadSharedData();

      expect(shared).toEqual({
        electronNode: { "42.3.0": "24.15.0" },
        typesVscode: ["1.125.0"],
        typesNode: ["24.13.6", "24.19.1"],
        nodeSchedule: { v24: { end: "2028-04-30" } },
      });
      expect(fetchMock).toHaveBeenCalledWith("https://registry.npmjs.org/@types%2fnode", {
        headers: { Accept: "application/vnd.npm.install-v1+json" },
      });
    });
  });

  describe("electronOf", () => {
    test.each([
      ["quoted", 'disturl="https://electronjs.org/headers"\ntarget="42.3.0"\n'],
      ["unquoted", "target=42.3.0"],
    ])("should read the %s Electron version from the .npmrc of the release tag", async (_case, npmrc) => {
      stubFetch({ "https://raw.githubusercontent.com/microsoft/vscode/1.125.0/.npmrc": npmrc });

      await expect(electronOf("1.125.0")).resolves.toBe("42.3.0");
    });

    test("should throw if the .npmrc has no target", async () => {
      stubFetch({ "https://raw.githubusercontent.com/microsoft/vscode/1.125.0/.npmrc": 'runtime="electron"\n' });

      await expect(electronOf("1.125.0")).rejects.toThrow("No Electron target in the .npmrc of VS Code 1.125.0");
    });

    test("should throw if the request fails", async () => {
      stubFetch({});

      await expect(electronOf("1.999.0")).rejects.toThrow("HTTP 404");
    });
  });

  describe("listReleases", () => {
    test("should list the releases x.y.0 from the given minor version on, oldest first", async () => {
      stubFetch({
        [releasesPage(1)]: [
          release("1.126.0"),
          release("1.125.1"),
          release("1.125.0"),
          release("1.124.0", { prerelease: true }),
          release("1.123.0", { draft: true }),
          release("1.122.0"),
        ],
      });

      await expect(listReleases(123)).resolves.toEqual([
        { version: "1.125.0", date: "2026-06-17" },
        { version: "1.126.0", date: "2026-06-17" },
      ]);
    });

    test("should read further pages until a page reaches below the minor version", async () => {
      const firstPage = Array.from({ length: 100 }, (_, i) => release(`1.${300 - i}.0`));
      const fetchMock = stubFetch({
        [releasesPage(1)]: firstPage,
        [releasesPage(2)]: [release("1.200.0"), release("1.199.0")],
      });

      const releases = await listReleases(200);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(releases).toHaveLength(101);
      expect(releases[0]!.version).toBe("1.200.0");
    });

    test("should send a GitHub token if one is set", async () => {
      vi.stubEnv("GITHUB_TOKEN", "test-token");
      const fetchMock = stubFetch({ [releasesPage(1)]: [] });

      await listReleases(125);

      expect(fetchMock).toHaveBeenCalledWith(releasesPage(1), {
        headers: { Authorization: "Bearer test-token" },
      });
    });
  });

  describe("loadEdition", () => {
    test("should download the edition of the base for the Node major version in upper case", async () => {
      stubFetch({ [tsconfigBaseUrl(24)]: JSON.stringify(NODE24_BASE) });

      await expect(loadEdition(24)).resolves.toBe("ES2024");
    });

    test.each([
      ["no JSON", "{ // comment", "not valid JSON."],
      ["no target", "{}", "expected a target ESxxxx, found undefined."],
      [
        "a target that is not an edition",
        '{ "compilerOptions": { "target": "esnext" } }',
        'expected a target ESxxxx, found "esnext".',
      ],
    ])("should throw for a base with %s", async (_case, text, message) => {
      stubFetch({ [tsconfigBaseUrl(24)]: text });

      await expect(loadEdition(24)).rejects.toThrow(`${tsconfigBaseUrl(24)}: ${message}`);
    });

    test("should return undefined if there is no base for the version", async () => {
      stubFetch({});

      await expect(loadEdition(99)).resolves.toBeUndefined();
    });

    test("should throw if the request fails for another reason", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve({ ok: false, status: 500 }))
      );

      await expect(loadEdition(24)).rejects.toThrow(`${tsconfigBaseUrl(24)}: HTTP 500`);
    });
  });

  describe("loadEditions", () => {
    test("should download each major version once", async () => {
      const fetchMock = stubFetch({ [tsconfigBaseUrl(24)]: JSON.stringify(NODE24_BASE) });

      const editions = await loadEditions([22, 24, 24]);

      expect(editions).toEqual(
        new Map([
          [22, undefined],
          [24, "ES2024"],
        ])
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
