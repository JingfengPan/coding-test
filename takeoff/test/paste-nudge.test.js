// A duplicate is the same measurement, moved so it can be seen. Wherever the
// original sits on the sheet, the copy must measure exactly what it does and
// stay on the sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { priceShape } from "../src/pricing.js";
import { duplicateShape, pasteShapes, copyShape } from "../src/editing.js";

const sheet = { sheet_id: "S", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 };
const conditions = [
  { id: "f", finish_tag: "LVT-1" },
  { id: "w", finish_tag: "P-2", height_ft: 9 },
  { id: "r", finish_tag: "RB-1", thickness_in: 4 },
];
const priced = (s) => ({
  ...s, sheet_id: "S",
  computed: priceShape(s, sheet.dims, sheet.feet_per_px, conditions.find((c) => c.id === s.condition_id)),
});
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const allVerts = (s) => [s.verts_norm, ...(s.verts_norm_voids || [])].flat();
const onSheet = (s) => allVerts(s).every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1);
const moved = (a, b) => a.verts_norm.some(([x, y], i) => x !== b.verts_norm[i][0] || y !== b.verts_norm[i][1]);

const cases = {
  "a room in the middle": priced({ id: "mid", condition_id: "f", measure_role: "floor_area",
    verts_norm: rect(0.4, 0.4, 0.6, 0.6) }),
  "a room against the right edge": priced({ id: "right", condition_id: "f", measure_role: "floor_area",
    verts_norm: rect(0.90, 0.10, 0.99, 0.30) }),
  "a room in the bottom-right corner": priced({ id: "corner", condition_id: "f", measure_role: "floor_area",
    verts_norm: rect(0.85, 0.85, 0.99, 0.99) }),
  "a room with a void, against the bottom edge": priced({ id: "void", condition_id: "f",
    measure_role: "floor_area", verts_norm: rect(0.2, 0.8, 0.5, 0.99),
    verts_norm_voids: [rect(0.3, 0.85, 0.35, 0.9)] }),
  "a room spanning the whole width": priced({ id: "wide", condition_id: "f", measure_role: "floor_area",
    verts_norm: rect(0, 0.2, 1, 0.3) }),
  "a wall running down to the bottom edge": priced({ id: "vwall", condition_id: "w",
    measure_role: "surface_area", verts_norm: [[0.2, 0.5], [0.2, 0.99]] }),
  "a run along the right edge": priced({ id: "run", condition_id: "r", measure_role: "linear",
    verts_norm: [[0.99, 0.1], [0.99, 0.6], [0.7, 0.6]] }),
};

for (const [name, original] of Object.entries(cases)) {
  test(`duplicating ${name} gives the same quantities, on the sheet`, () => {
    const [copy] = duplicateShape(original, sheet, conditions);
    assert.deepEqual(copy.computed, original.computed, "same measurement");
    assert.ok(onSheet(copy), "every vertex stays on the sheet");
  });
}

test("a duplicate is moved so it can be seen, even against an edge or spanning the sheet", () => {
  for (const [name, original] of Object.entries(cases)) {
    const [copy] = duplicateShape(original, sheet, conditions);
    assert.ok(moved(copy, original), `${name} was not moved`);
  }
});

test("a void moves with its room", () => {
  const original = cases["a room with a void, against the bottom edge"];
  const [copy] = duplicateShape(original, sheet, conditions);
  const dx = copy.verts_norm[0][0] - original.verts_norm[0][0];
  const dy = copy.verts_norm[0][1] - original.verts_norm[0][1];
  copy.verts_norm_voids[0].forEach(([x, y], i) => {
    assert.ok(Math.abs(x - dx - original.verts_norm_voids[0][i][0]) < 1e-12);
    assert.ok(Math.abs(y - dy - original.verts_norm_voids[0][i][1]) < 1e-12);
  });
});

test("the usual nudge is unchanged: down and right by the offset", () => {
  const original = cases["a room in the middle"];
  const [copy] = duplicateShape(original, sheet, conditions);
  assert.ok(Math.abs(copy.verts_norm[0][0] - 0.43) < 1e-12);
  assert.ok(Math.abs(copy.verts_norm[0][1] - 0.43) < 1e-12);
});

test("a paste onto another sheet is not nudged at all", () => {
  const original = cases["a room in the bottom-right corner"];
  const [copy] = pasteShapes([copyShape(original)], { ...sheet, sheet_id: "T" }, conditions);
  assert.deepEqual(copy.verts_norm, original.verts_norm);
});
