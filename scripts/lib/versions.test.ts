import { compareVersions, deriveVersions, expectedValues, parseVersion, type DerivedVersions } from "./versions.ts";

describe("versions", () => {
  describe("parseVersion", () => {
    test("should parse a version into major, minor and patch", () => {
      expect(parseVersion("1.125.0")).toEqual([1, 125, 0]);
    });

    test("should accept the prefixes ^, ~ and v and surrounding whitespace", () => {
      expect(parseVersion("^1.125.0")).toEqual([1, 125, 0]);
      expect(parseVersion("~24.13.0")).toEqual([24, 13, 0]);
      expect(parseVersion(" v24.15.0\n")).toEqual([24, 15, 0]);
    });

    test("should throw for text that is not a version", () => {
      expect(() => parseVersion("24")).toThrow('Not a version: "24"');
      expect(() => parseVersion("1.125.0-beta")).toThrow();
    });
  });

  describe("compareVersions", () => {
    test.each([
      ["the major version", [1, 0, 0], [2, 0, 0]],
      ["the minor version", [24, 9, 0], [24, 13, 0]],
      ["the patch version", [24, 13, 1], [24, 13, 6]],
    ] as const)("should order versions by %s", (_case, lower, higher) => {
      expect(compareVersions([...lower], [...higher])).toBeLessThan(0);
      expect(compareVersions([...higher], [...lower])).toBeGreaterThan(0);
    });

    test("should return 0 for equal versions", () => {
      expect(compareVersions([1, 125, 0], [1, 125, 0])).toBe(0);
    });
  });

  describe("deriveVersions", () => {
    const data = {
      electron: "42.3.0",
      electronNode: { "42.3.0": "24.15.0" },
      typesVscode: ["1.120.0", "1.125.0", "1.134.0"],
      typesNode: ["24.13.6", "24.19.1"],
      nodeSchedule: { v24: { end: "2028-04-30" } },
    };

    test("should derive the Node and @types versions of a VS Code release", () => {
      expect(deriveVersions("1.125.0", data)).toEqual({
        vscode: "1.125.0",
        electron: "42.3.0",
        node: "24.15.0",
        typesVscode: "1.125.0",
        typesNode: "24.13.6",
        nodeEnd: "2028-04-30",
      });
    });

    test("should take the highest @types version of the major version up to the minor version", () => {
      const typesNode = ["24.12.2", "24.13.1", "24.13.6", "24.16.0", "24.19.1"];

      expect(deriveVersions("1.125.0", { ...data, typesNode }).typesNode).toBe("24.13.6");
    });

    test("should ignore pre-releases and other major versions of the @types packages", () => {
      const typesNode = ["22.20.5", "24.13.0-beta", "24.12.2", "26.1.0"];

      expect(deriveVersions("1.125.0", { ...data, typesNode }).typesNode).toBe("24.12.2");
    });

    test("should leave out what has no match", () => {
      const derived = deriveVersions("1.110.0", { ...data, nodeSchedule: {} });

      expect(derived.typesVscode).toBeUndefined();
      expect(derived.nodeEnd).toBeUndefined();
    });

    test("should throw if the Node version of the Electron release is unknown", () => {
      expect(() => deriveVersions("1.125.0", { ...data, electron: "99.0.0" })).toThrow(
        "Unknown Node version for Electron 99.0.0"
      );
    });
  });

  describe("expectedValues", () => {
    test("should turn derived versions into the values of package.json and .nvmrc", () => {
      const derived = {
        vscode: "1.125.0",
        electron: "42.3.0",
        node: "24.15.0",
        typesVscode: "1.125.0",
        typesNode: "24.13.6",
      };

      expect(expectedValues(derived)).toEqual({
        engines: "^1.125.0",
        typesVscode: "~1.125.0",
        typesNode: "~24.13.0",
        nvmrc: "24.15.0",
      });
    });

    test("should throw if an @types version is missing", () => {
      const derived: DerivedVersions = { vscode: "1.110.0", electron: "39.6.0", node: "22.22.0", typesNode: "22.20.5" };

      expect(() => expectedValues(derived)).toThrow("No matching @types/vscode or @types/node for VS Code 1.110.0");
    });
  });
});
