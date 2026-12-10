import { strict as assert } from "node:assert";
import { test } from "node:test";
import { skipAt, skipRanges } from "../ui/skip-ranges.js";

test("opening and credits are matched independently and only inside their intervals", () => {
  const ranges = skipRanges({ opening: { time: 0, length: 60 }, ending: { time: 600, length: 40 } }, 700);
  assert.equal(skipAt(ranges, 0).kind, "opening");
  assert.equal(skipAt(ranges, 60), undefined);
  assert.equal(skipAt(ranges, 601, new Set(["opening"])).kind, "ending");
  assert.equal(skipAt(ranges, 601, new Set(["ending"])), undefined);
  assert.equal(skipAt(ranges, 640), undefined);
});

test("credits extending past the episode are clamped and malformed timestamps are ignored", () => {
  const ranges = skipRanges({ opening: { time: -1, length: 10 }, ending: { time: 90, length: 30 } }, 100);
  assert.deepEqual(ranges.map(({ kind, start, end }) => [kind, start, end]), [["ending", 90, 100]]);
  assert.deepEqual(skipRanges({ opening: { time: 2, length: "40" } }, 100), []);
});
