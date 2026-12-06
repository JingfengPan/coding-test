// What travels with a measurement when it is copied, duplicated, pasted or
// moved to another condition: what the estimator STATED travels; what is
// measured off the drawing is measured again where it lands.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { priceShape, resolveWallHeight } from "../src/pricing.js";
import {
  copyShape, pasteShapes, duplicateShape, setWallHeight, clearWallHeight,
  reassignCondition, changeConditionHeight,
} from "../src/editing.js";
import { Session } from "../src/api.js";

const here = dirname(fileURLToPath(import.meta.url));
const demo = () => JSON.parse(readFileSync(join(here, "../fixtures/demo-project.json"), "utf8"));

const sheetA = { sheet_id: "A101", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 };
const sheetB = { sheet_id: "A102", dims: { w: 1000, h: 1000 }, feet_per_px: 0.2 };
const conditions = [
  { id: "c-wall", finish_tag: "P-2", height_ft: 9 },
  { id: "c-tall", finish_tag: "P-9", height_ft: 14 },
  { id: "c-base", finish_tag: "RB-1", rise_ft: 2, drop_ft: 8 },
];
const cond = (id) => conditions.find((c) => c.id === id);

// 300 px: 30 LF on sheet A, 60 LF on sheet B
const wall = (over = {}) => {
  const s = {
    id: "w", sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: [[0.1, 0.1], [0.4, 0.1]], ...over,
  };
  return { ...s, computed: priceShape(s, sheetA.dims, sheetA.feet_per_px, cond(s.condition_id)) };
};
const own = (h) => setWallHeight(wall(), h, sheetA, cond("c-wall"));
const paste = (s, target) => pasteShapes([copyShape(s)], target, conditions)[0];
const heightOf = (s) => resolveWallHeight(s, cond(s.condition_id));

test("a wall's own height travels with a paste onto another sheet; its length is re-measured", () => {
  const made = paste(own(12), sheetB);
  assert.deepEqual(heightOf(made), { height_ft: 12, source: "override" });
  assert.equal(made.computed.perimeter_lf, 60, "re-measured at sheet B's scale");
  assert.equal(made.computed.area_sf, 720, "60 LF x the wall's own 12 ft");
});

test("a stated zero travels: the paste is zero area and keeps its length", () => {
  const made = paste(own(0), sheetB);
  assert.deepEqual(heightOf(made), { height_ft: 0, source: "override" });
  assert.equal(made.computed.area_sf, 0, "must not pick up the condition's 9 ft");
  assert.equal(made.computed.perimeter_lf, 60);
});

test("a wall on its condition's height still follows its condition after a paste", () => {
  const made = paste(clearWallHeight(own(5), sheetA, cond("c-wall")), sheetB);
  assert.deepEqual(heightOf(made), { height_ft: 9, source: "condition" });
  assert.equal(made.computed.area_sf, 540);
  const res = changeConditionHeight(conditions, [made], "c-wall", 10, [sheetB]);
  assert.equal(res.shapes[0].computed.area_sf, 600, "and re-flows with it");
});

test("the paste of a wall with its own height ignores a later condition change", () => {
  const made = paste(own(0), sheetB);
  const res = changeConditionHeight(conditions, [made], "c-wall", 10, [sheetB]);
  assert.equal(res.shapes[0], made);
});

test("an older wall record with its own height is copied as an explicit override", () => {
  const entry = copyShape(wall({ height_ft: 12 }));
  assert.equal(entry.height_ft, 12);
  assert.equal(entry.height_source, "override");
});

test("a duplicate of a wall is the same measurement: same height, same numbers", () => {
  for (const original of [own(12), own(0), wall()]) {
    const [made] = duplicateShape(original, sheetA, conditions);
    assert.deepEqual(heightOf(made), heightOf(original));
    assert.deepEqual(made.computed, original.computed);
  }
});

test("moving a wall to another condition keeps its own height, including zero", () => {
  for (const h of [12, 0]) {
    const moved = reassignCondition(own(h), "c-tall", sheetA, conditions);
    assert.deepEqual(heightOf(moved), { height_ft: h, source: "override" });
    assert.equal(moved.computed.area_sf, 30 * h);
  }
});

test("moving a wall that follows its condition re-prices it at the new condition's height", () => {
  const moved = reassignCondition(wall(), "c-tall", sheetA, conditions);
  assert.deepEqual(heightOf(moved), { height_ft: 14, source: "condition" });
  assert.equal(moved.computed.area_sf, 420);
});

test("a copy carries no height onto a measurement that is not a wall", () => {
  const floor = { id: "f", sheet_id: "A101", condition_id: "c-wall", measure_role: "floor_area",
    verts_norm: [[0, 0], [0.1, 0], [0.1, 0.1]], height_ft: 12 };
  const entry = copyShape(floor);
  assert.equal("height_ft" in entry, false);
  assert.equal("height_source" in entry, false);
});

test("the agent's duplicate tool keeps a stated zero", () => {
  const { session } = Session.load(demo());
  const w = session.shape("shp-wall-a");
  const zeroed = setWallHeight(w, 0, session.sheet("A101"), session.condition("c-wall"));
  session.shapes = session.shapes.map((s) => (s.id === w.id ? zeroed : s));
  const { ids } = session.duplicate_measurement({ shape_id: "shp-wall-a" });
  const made = session.shape(ids[0]);
  assert.equal(made.computed.area_sf, 0);
  assert.equal(made.height_source, "override");
});

// -- linear runs: the same rule for their stated legs ------------------------

const run = (over = {}) => {
  const s = {
    id: "r", sheet_id: "A101", condition_id: "c-base", measure_role: "linear",
    verts_norm: [[0.1, 0.1], [0.5, 0.1]], ...over,
  };
  return { ...s, computed: priceShape(s, sheetA.dims, sheetA.feet_per_px, cond("c-base")) };
};

test("a run's own stated leg of zero travels with a paste", () => {
  const made = paste(run({ drop_ft: 0 }), sheetA);
  assert.equal(made.drop_ft, 0);
  assert.equal(made.computed.vertical_lf, 2, "rise from the condition, its own drop of 0");
});

test("a duplicate of a derived floor-level run does not pick up its condition's legs", () => {
  const derived = run({ origin: { method: "rule_v1", derived: { from_shape_id: "f" } } });
  assert.equal(derived.computed.perimeter_lf, 40);
  const [made] = duplicateShape(derived, sheetA, conditions);
  assert.equal(made.computed.perimeter_lf, 40, "was 50: the copy took the condition's 2 + 8 ft");
  assert.equal(made.origin.derived, undefined, "provenance does not travel");
});
