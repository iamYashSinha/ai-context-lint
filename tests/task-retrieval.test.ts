import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { renderExcerptBundle } from "../src/context-bundle.js";
import { compileContext } from "../src/context-compiler.js";
import { buildDependencyGraph } from "../src/dependencies.js";
import { scanRepository } from "../src/scanner.js";
import { taskWords } from "../src/task-words.js";

it("normalizes accents, retains other scripts and splits ordinary camel case", () => {
  expect(taskWords("Cafe\u0301 CAFÉ 東京駅 dbIO PaymentService")).toEqual([
    "café", "café", "東京駅", "dbio", "payment", "service",
  ]);
});

async function retrieve(task: string, files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), "retrieval-"));
  try {
    for (const [file, source] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), source);
    }
    const stats = await scanRepository(root);
    const graph = await buildDependencyGraph(root, stats);
    const result = await compileContext(task, root, stats, graph);
    const { markdown } = await renderExcerptBundle(root, result);
    return { ...result, markdown };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it.each([
  ["storage", "dbIO", "db-io"],
  ["network", "ipV4", "ip_V4"],
])("finds compact identifiers in %s and follows their imports", async (domain, name, segment) => {
  const entry = `${domain}/${segment}/index.ts`;
  const helper = "shared/validate.ts";
  const result = await retrieve(`Inspect ${domain} ${name}`, {
    [entry]: `import { validate } from "../../shared/validate.js"; export const ${name} = validate;`,
    [helper]: "export function validate() { return true; }",
    [`${domain}/${segment.replace(/[-_]/, "/")}/index.ts`]: "export const unrelated = true;",
  });
  expect(result.rootFiles).toEqual([entry]);
  expect(result.selectedFiles.sort()).toEqual([entry, helper].sort());
  expect(result.markdown).toContain("function validate()");
  expect(result.markdown).not.toContain("unrelated");
});

it("matches canonically equivalent filenames without conflating unaccented names", async () => {
  const result = await retrieve("catalog Cafe\u0301", {
    "catalog/Café.ts": "export const label = 'café';",
    "catalog/Cafe.ts": "export const label = 'cafe';",
  });
  expect(result.rootFiles?.map(file => file.normalize("NFC"))).toEqual(["catalog/Café.ts"]);
});

it("keeps repeated prose from promoting a weak directory match", async () => {
  const result = await retrieve("billing refunds failed after repeated attempts during checkout", {
    "billing/refunds.ts": "export const enabled = true;",
    "billing/notes.ts": "// failed after repeated attempts during checkout",
  });
  expect(result.rootFiles).toEqual(["billing/refunds.ts"]);
  expect(result.candidates.find(c => c.file === "billing/notes.ts")?.score).toBe(9);
});
