// Run on a trusted, isolated Luxon checkout, never inside an agent's prompt.
// Usage: node check-luxon.mjs <candidate checkout> <upstream fixed checkout>
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const [candidate, reference] = process.argv.slice(2);
if (!candidate || !reference) throw new Error("Supply candidate and upstream fixed checkout paths");
async function load(root) {
  const { DateTime } = await import(pathToFileURL(resolve(root, "src/luxon.js")).href);
  return (input, format) => {
    const d = DateTime.fromFormat(input, format, { locale: "en-US" });
    return d.isValid ? [d.hour, d.minute] : null;
  };
}

const candidateParse = await load(candidate);
// A thrown error is a failed case, even when the expected result is invalid.
function parse(input, format) {
  try { return candidateParse(input, format); }
  catch { return "exception"; }
}
const upstream = await load(reference);
const basic = [
  ["18:30 AM", null], ["13:00 PM", null], ["0:30 AM", null],
  ["12:30 AM", 0], ["12:30 PM", 12], ["8:30 PM", 20], ["18:30", 18],
];
const failures = basic.filter(([s, expected]) => {
  const result = parse(s, s.length === 5 ? "HH:mm" : "h:mm a");
  return (result === null ? null : result[0]) !== expected;
});
const cases = [];
for (let hour = 0; hour <= 24; hour++) {
  const padded = String(hour).padStart(2, "0");
  for (const suffix of ["AM", "PM"]) {
    cases.push([`${hour}:30 ${suffix}`, "h:mm a"], [`${padded}:05 ${suffix}`, "hh:mm a"]);
  }
  cases.push([`${padded}:30`, "HH:mm"], [`${hour}:30`, "h:mm"]);
}
const differences = [];
for (const [input, format] of cases) {
  const expected = upstream(input, format);
  const actual = parse(input, format);
  if (!isDeepStrictEqual(actual, expected)) differences.push({ input, format, expected, actual });
}
console.log(JSON.stringify({ basic: basic.length - failures.length, compatibility: cases.length - differences.length,
  failures, differences }));
if (failures.length || differences.length) process.exitCode = 1;
