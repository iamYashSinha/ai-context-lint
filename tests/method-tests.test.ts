import { expect, it } from "vitest";
import { methodExamples } from "../src/method-tests.js";

const query = "Fix Receipt.parse accepting invalid currencies";
it("chooses real calls on the requested receiver and preserves exact test lines", () => {
  const source = [
    'test("invalid", () => Other.parse());',
    'test("invalid", () => "Receipt.parse()");',
    'test("invalid", () => Receipt.parseExtra());',
    'it("invalid", () => {',
    '  expect(Receipt.parse("USD")).toBeTruthy();',
    '});',
    'test("round trip", () => Receipt.parse());',
  ].join("\n");
  const examples = methodExamples(query, "receipt.test.js", source);
  expect(examples).toHaveLength(1);
  expect(examples[0].excerpt).toMatchObject({
    startLine: 4, endLine: 6, source: source.split("\n").slice(3, 6).join("\n"),
  });
});

it("ignores oversized examples and prefers specific test titles over incidental matches", () => {
  const source = [
    'test("invalid", () => Receipt.parse("' + "x".repeat(1800) + '"));',
    'test("invalid currencies", () => Receipt.parse());',
    'test("round trip", () => Receipt.parse("invalid"));',
  ].join("\n");
  const examples = methodExamples(query, "receipt.spec.ts", source);
  expect(examples).toHaveLength(2);
  expect(examples[0].score).toBeGreaterThan(examples[1].score);
  expect(methodExamples("Fix Receipt.parse", "receipt.spec.ts", source)).toHaveLength(0);
});
