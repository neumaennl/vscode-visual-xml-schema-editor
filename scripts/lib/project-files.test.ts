import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editionProblems, readTarget, readValues, valueProblems, writeEdition, writeValues } from "./project-files.ts";

const EXTENSION_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2020",
    "lib": [
      "ES2020"
    ],
    "strict": true
  }
}
`;

const WEBVIEW_TSCONFIG = `{
  "compilerOptions": {
    "target": "es2020",
    "lib": ["es2020", "es2020.promise", "DOM"],
    "noEmit": true
  }
}
`;

const TEST_TSCONFIG = `{\r\n  "extends": "./tsconfig.extension.json",\r\n  "compilerOptions": { "types": ["node"] }\r\n}\r\n`;

const ESLINT_CONFIG = `export default [
  { languageOptions: { ecmaVersion: 2020 } },
  { languageOptions: { parserOptions: { ecmaVersion: 2020, sourceType: 'module' } } },
];
`;

const PACKAGE_JSON = {
  name: "fixture",
  engines: { vscode: "^1.125.0" },
  devDependencies: { "@types/node": "~24.13.0", "@types/vscode": "~1.125.0" },
};

const VALUES = { engines: "^1.125.0", typesVscode: "~1.125.0", typesNode: "~24.13.0", nvmrc: "24.15.0" };

let dir: string;

/**
 * Writes `package.json` and `.nvmrc` into the test folder.
 *
 * @param eol - The line endings of both files
 */
function writeManifest(eol = "\n"): void {
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(PACKAGE_JSON, null, 2)}\n`.replace(/\n/g, eol));
  writeFileSync(join(dir, ".nvmrc"), `24.15.0${eol}`);
}

/**
 * Reads a file of the test folder.
 *
 * @param name - The file name
 * @returns The content
 */
function read(name: string): string {
  return readFileSync(join(dir, name), "utf8");
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "project-files-"));
  writeFileSync(join(dir, "tsconfig.extension.json"), EXTENSION_TSCONFIG);
  writeFileSync(join(dir, "tsconfig.webview.json"), WEBVIEW_TSCONFIG);
  writeFileSync(join(dir, "tsconfig.extension-test.json"), TEST_TSCONFIG);
  writeFileSync(join(dir, "eslint.config.mjs"), ESLINT_CONFIG);
  writeFileSync(join(dir, "package.json"), '{ "target": "ES2020" }\n');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("project-files", () => {
  describe("readTarget", () => {
    test("should return the target of a configuration in upper case", () => {
      expect(readTarget(join(dir, "tsconfig.webview.json"))).toBe("ES2020");
    });

    test("should throw if the configuration has no target", () => {
      expect(() => readTarget(join(dir, "tsconfig.extension-test.json"))).toThrow("expected a target ESxxxx.");
    });
  });

  describe("editionProblems", () => {
    test("should check target, the ESxxxx entries of lib and ecmaVersion in the configurations", () => {
      expect(editionProblems(dir, 24, "ES2024")).toEqual([
        "eslint.config.mjs: ecmaVersion is ES2020, expected ES2024",
        "eslint.config.mjs: ecmaVersion is ES2020, expected ES2024",
        "tsconfig.extension.json: target is ES2020, expected ES2024",
        "tsconfig.extension.json: lib is ES2020, expected ES2024",
        "tsconfig.webview.json: target is ES2020, expected ES2024",
        "tsconfig.webview.json: lib is ES2020, expected ES2024",
      ]);
    });

    test("should name each place with another edition", () => {
      writeFileSync(join(dir, "eslint.config.mjs"), ESLINT_CONFIG.replace(/2020/g, "2024"));
      writeFileSync(join(dir, "tsconfig.extension.json"), EXTENSION_TSCONFIG.replace(/ES2020/g, "ES2024"));

      expect(editionProblems(dir, 24, "ES2024")).toEqual([
        "tsconfig.webview.json: target is ES2020, expected ES2024",
        "tsconfig.webview.json: lib is ES2020, expected ES2024",
      ]);
    });

    test("should report a Node version without a base", () => {
      expect(editionProblems(dir, 99, undefined)).toEqual(["There is no @tsconfig/bases configuration for Node 99."]);
    });
  });

  describe("writeEdition", () => {
    test("should replace only the editions and return the changed files", () => {
      expect(writeEdition(dir, "ES2024")).toEqual([
        "eslint.config.mjs",
        "tsconfig.extension.json",
        "tsconfig.webview.json",
      ]);

      expect(read("tsconfig.extension.json")).toBe(EXTENSION_TSCONFIG.replace(/ES2020/g, "ES2024"));
      expect(read("tsconfig.webview.json")).toBe(
        WEBVIEW_TSCONFIG.replace('"target": "es2020"', '"target": "ES2024"').replace('["es2020",', '["ES2024",')
      );
      expect(read("eslint.config.mjs")).toBe(ESLINT_CONFIG.replace(/2020/g, "2024"));
      expect(read("tsconfig.extension-test.json")).toBe(TEST_TSCONFIG);
      expect(read("package.json")).toBe('{ "target": "ES2020" }\n');
      expect(editionProblems(dir, 24, "ES2024")).toEqual([]);
    });
  });

  describe("readValues", () => {
    test("should read engines.vscode, the @types versions and the Node version", () => {
      writeManifest();

      expect(readValues(dir)).toEqual(VALUES);
    });

    test("should name a missing @types package", () => {
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ engines: { vscode: "^1.125.0" }, devDependencies: {} })
      );
      writeFileSync(join(dir, ".nvmrc"), "24.15.0\n");

      expect(readValues(dir)).toEqual({ ...VALUES, typesVscode: "(missing)", typesNode: "(missing)" });
    });
  });

  describe("valueProblems", () => {
    test("should name each value that differs from the expected one", () => {
      writeManifest();

      expect(valueProblems(dir, { ...VALUES, typesNode: "~24.19.0", nvmrc: "24.21.0" })).toEqual([
        '@types/node: is "~24.13.0", expected "~24.19.0"',
        '.nvmrc: is "24.15.0", expected "24.21.0"',
      ]);
      expect(valueProblems(dir, VALUES)).toEqual([]);
    });
  });

  describe("writeValues", () => {
    test("should write the values and keep the other fields and the CRLF line endings", () => {
      writeManifest("\r\n");
      const values = { engines: "^1.141.0", typesVscode: "~1.140.0", typesNode: "~24.19.0", nvmrc: "24.21.0" };

      writeValues(dir, values);

      const pkg = read("package.json");
      expect(pkg).toContain('"vscode": "^1.141.0"\r\n');
      expect(pkg).toContain('"name": "fixture"');
      expect(pkg.replace(/\r\n/g, "")).not.toContain("\n");
      expect(read(".nvmrc")).toBe("24.21.0\r\n");
      expect(readValues(dir)).toEqual(values);
    });
  });
});
