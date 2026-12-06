// A wall's height of its own: what it overrides, what it does not, and the
// difference between "no height of its own" and "a height of zero".
import test from "node:test";
import assert from "node:assert/strict";
import {
  priceShape, resolveWallHeight, wallHeightFt, needsMetrics,
} from "../src/pricing.js";
import {
  setWallHeight, clearWallHeight, changeConditionHeight,
} from "../src/editing.js";
import { healDocument } from "../src/document.js";

const sheet = { sheet_id: "A101", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 };
const cond = { id: "c-wall", finish_tag: "P-2", height_ft: 9 };
const conditions = [cond];

// 300 px at 0.1 ft/px = 30 LF
const bareWall = (over = {}) => ({
  id: "w", sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
  verts_norm: [[0.1, 0.1], [0.4, 0.1]], ...over,
});
const priced = (s, c = cond) => ({ ...s, computed: priceShape(s, sheet.dims, sheet.feet_per_px, c) });

test("a wall with no height of its own is priced at its condition's height", () => {
  const w = priced(bareWall());
  assert.deepEqual(resolveWallHeight(w, cond), { height_ft: 9, source: "condition" });
  assert.equal(w.computed.area_sf, 270);
});

test("a wall's own height overrides its condition's", () => {
  const w = setWallHeight(bareWall(), 12, sheet, cond);
  assert.equal(w.height_source, "override");
  assert.deepEqual(resolveWallHeight(w, cond), { height_ft: 12, source: "override" });
  assert.equal(w.computed.area_sf, 360);
});

test("a stated height of zero is zero wall area, and the length still counts", () => {
  const w = setWallHeight(priced(bareWall()), 0, sheet, cond);
  assert.deepEqual(resolveWallHeight(w, cond), { height_ft: 0, source: "override" });
  assert.equal(wallHeightFt(w, cond), 0);
  assert.equal(w.computed.area_sf, 0, "must not fall back to the condition's 9 ft");
  assert.equal(w.computed.perimeter_lf, 30, "the base still runs along it");
});

test("changing the condition's height re-flows a wall that follows it", () => {
  const w = priced(bareWall());
  const res = changeConditionHeight(conditions, [w], "c-wall", 10, [sheet]);
  assert.equal(res.shapes[0].computed.area_sf, 300);
});

test("changing the condition's height does not touch a wall with its own height", () => {
  const own = setWallHeight(bareWall({ id: "own" }), 12, sheet, cond);
  const zero = setWallHeight(bareWall({ id: "zero" }), 0, sheet, cond);
  const follows = priced(bareWall({ id: "follows" }));
  const res = changeConditionHeight(conditions, [own, zero, follows], "c-wall", 20, [sheet]);
  assert.equal(res.shapes[0], own, "the stated 12 ft wall is left exactly as it was");
  assert.equal(res.shapes[1], zero, "the stated 0 ft wall is left exactly as it was");
  assert.equal(res.shapes[1].computed.area_sf, 0);
  assert.equal(res.shapes[2].computed.area_sf, 600);
});

test("clearing a wall's height puts it back on the condition, live", () => {
  const own = setWallHeight(bareWall(), 0, sheet, cond);
  const cleared = clearWallHeight(own, sheet, cond);
  assert.equal(cleared.height_source, "condition");
  assert.equal("height_ft" in cleared, false, "cleared is 'no height', not 'height 0'");
  assert.equal(cleared.computed.area_sf, 270);
  const res = changeConditionHeight(conditions, [cleared], "c-wall", 10, [sheet]);
  assert.equal(res.shapes[0].computed.area_sf, 300, "and it re-flows again afterwards");
});

test("'no height of its own' and 'a height of zero' are different states", () => {
  const cleared = clearWallHeight(setWallHeight(bareWall(), 5, sheet, cond), sheet, cond);
  const zero = setWallHeight(bareWall(), 0, sheet, cond);
  assert.notEqual(resolveWallHeight(cleared, cond).source, resolveWallHeight(zero, cond).source);
  assert.notEqual(cleared.computed.area_sf, zero.computed.area_sf);
});

test("a condition-sourced wall ignores a stale height of its own", () => {
  const w = bareWall({ height_source: "condition", height_ft: 14 });
  assert.deepEqual(resolveWallHeight(w, cond), { height_ft: 9, source: "condition" });
});

test("a condition with no usable height gives zero, never NaN or a negative area", () => {
  for (const h of [undefined, null, "", -4, "abc"]) {
    const c = { ...cond, height_ft: h };
    const m = priceShape(bareWall(), sheet.dims, sheet.feet_per_px, c);
    assert.equal(m.area_sf, 0, `condition height ${JSON.stringify(h)}`);
    assert.equal(m.perimeter_lf, 30);
  }
});

test("a zero-area wall that was measured is not a gap to heal", () => {
  const zero = setWallHeight(bareWall(), 0, sheet, cond);
  assert.equal(needsMetrics(zero), false);
  const { shapes, healed } = healDocument({ sheets: [sheet], conditions, shapes: [zero] });
  assert.equal(healed, 0);
  assert.equal(shapes[0].computed.area_sf, 0);
  // ...while one that genuinely arrived without numbers still is
  assert.equal(needsMetrics(bareWall()), true);
});

test("a record from before height_source existed means what its build priced it at", () => {
  // the older pricer used the wall's own height_ft when it was a positive
  // number and the condition's otherwise
  assert.deepEqual(resolveWallHeight(bareWall({ height_ft: 12 }), cond),
    { height_ft: 12, source: "override" });
  assert.deepEqual(resolveWallHeight(bareWall({ height_ft: 0 }), cond),
    { height_ft: 9, source: "condition" });
  assert.deepEqual(resolveWallHeight(bareWall(), cond),
    { height_ft: 9, source: "condition" });
});
