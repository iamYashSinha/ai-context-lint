import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { renderExcerptBundle } from "../src/context-bundle.js";
import { compileContext } from "../src/context-compiler.js";
import { buildDependencyGraph } from "../src/dependencies.js";
import { scanRepository } from "../src/scanner.js";
import { taskWords } from "../src/task-words.js";

it("normalizes accents and preserves short compounds without changing ordinary camel case", () => {
  expect(taskWords("Ja\u0308nner JÄNNER deAT enGB PaymentService")).toEqual([
    "jänner", "jänner", "deat", "engb", "payment", "service",
  ]);
});

it.each([
  ['Cannot parse "Jänner" with deAT locale', "de-AT", "deAT"],
  ['Cannot parse "Jänner" with deAT locale. Invalid date returns January and should work', "de-AT", "deAT"],
  ['Cannot parse "Jänner" with enGB locale', "en_GB", "enGB"],
])("exports the shared dependency for %s", async (task, directory, identifier) => {
  const root = await mkdtemp(path.join(tmpdir(), "locale-"));
  const entry = `locale/${directory}/index.ts`;
  const matcher = "locale/shared/match.ts";
  const files = {
    [entry]: `import { month } from "../shared/match.js"; export const ${identifier} = { month };`,
    [matcher]: 'export const month = /januar|februar/i;',
    "locale/noise.ts": "// parse Jänner invalid date returns January should work locale",
    "locale/other.ts": "// nner",
    "locale/en/GB/index.ts": "export const unrelated = true;",
  };
  try {
    for (const [file, source] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), source);
    }
    const stats = await scanRepository(root);
    const graph = await buildDependencyGraph(root, stats);
    const result = await compileContext(task, root, stats, graph);
    expect(result.rootFiles).toEqual([entry]);
    expect(result.selectedFiles.sort()).toEqual([entry, matcher].sort());
    const reasons = (file: string) => result.candidates.find(c => c.file === file)?.reasons;
    expect(reasons("locale/noise.ts")).toContain("source: jänner");
    expect(reasons("locale/other.ts")).toEqual(["directory: locale"]);
    expect(reasons(entry)).toContain("source: " + identifier.toLowerCase());
    const bundle = await renderExcerptBundle(root, result);
    expect(bundle.markdown).toContain("/januar|februar/i");
    expect(bundle.markdown).not.toContain("noise.ts");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
