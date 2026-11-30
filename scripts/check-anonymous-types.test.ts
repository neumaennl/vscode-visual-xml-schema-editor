import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check } from "./check-anonymous-types.ts";

/** An anonymous type that the check counts. */
const REPEATED = "export let a: { name?: string };\n";

let root: string;

/**
 * Writes a file into the test folder, creating its folders.
 *
 * @param path - The path below the test folder
 * @param text - The content
 */
function writeSource(path: string, text: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "check-anonymous-types-"));
  for (const folder of ["shared", "src", "webview-src"]) {
    mkdirSync(join(root, folder));
  }
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("check-anonymous-types", () => {
  describe("check", () => {
    test("should return 0 and count the files of the production code if no anonymous type occurs twice", () => {
      writeSource("shared/a.ts", REPEATED);
      writeSource("src/nested/b.ts", "export let b: number;\n");
      writeSource("webview-src/c.ts", "export let c: string;\n");

      expect(check(root)).toBe(0);
      expect(console.log).toHaveBeenCalledWith("✓ No anonymous type occurs twice in 3 files");
    });

    test("should return 1 and name each repeated type with its places", () => {
      writeSource("shared/a.ts", REPEATED);
      writeSource("webview-src/b.ts", `\n${REPEATED}`);

      expect(check(root)).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        `✗ { name?: string } occurs 2 times: ${join("shared", "a.ts")}:1, ${join("webview-src", "b.ts")}:2`
      );
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('see "Named types"'));
    });

    test("should leave out tests, type tests, test helpers, mocks, generated classes and other files", () => {
      writeSource("src/a.ts", REPEATED);
      writeSource("src/a.test.ts", REPEATED);
      writeSource("shared/a.test-d.ts", REPEATED);
      writeSource("src/__tests__/helpers.ts", REPEATED);
      writeSource("src/__mocks__/vscode.ts", REPEATED);
      writeSource("shared/generated/types.ts", REPEATED);
      writeSource("webview-src/node_modules/lib.ts", REPEATED);
      writeSource("webview-src/styles.css", "a {}\n");
      writeSource("test/integration/a.ts", REPEATED);

      expect(check(root)).toBe(0);
      expect(console.log).toHaveBeenCalledWith("✓ No anonymous type occurs twice in 1 files");
    });
  });
});
