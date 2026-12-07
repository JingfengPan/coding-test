// Changing a sheet's scale changes what its measurements are worth, and
// nothing else. Geometry is the source of truth: whatever path the caller
// takes, the repriced numbers must be what pricing the geometry at the new
// scale gives -- including on the path the agent API actually uses, which
// passes the previous scale along.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { repriceSheet } from "../src/recalibrate.js";
import { priceShape, resolveWallHeight } from "../src/pricing.js";
import { setWallHeight, deleteCutout } from "../src/editing.js";
import { Session } from "../src/api.js";
import { scaleFromLabel } from "../src/scale.js";

const here = dirname(fileURLToPath(import.meta.url));
const demo = () => JSON.parse(readFileSync(join(here, "../fixtures/demo-project.json"), "utf8"));

const dims = { w: 1000, h: 1000 };
const conditions = [
  { id: "c-floor", finish_tag: "LVT-1" },
  { id: "c-wall", finish_tag: "P-2", height_ft: 9 },
  { id: "c-run", finish_tag: "EC-1", thickness_in: 6, rise_ft: 2, drop_ft: 8 },
];
const cond = (id) => conditions.find((c) => c.id === id);
const price = (s, fpp) => ({ ...s, computed: priceShape(s, dims, fpp, cond(s.condition_id)) });

// at 0.1 ft/px: 20 x 10 ft floor; 30 LF wall; 40 LF plan run + 10 ft of legs
const floor = () => price({ id: "f", sheet_id: "S", condition_id: "c-floor", measure_role: "floor_area",
  verts_norm: [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]] }, 0.1);
const wall = () => price({ id: "w", sheet_id: "S", condition_id: "c-wall", measure_role: "surface_area",
  verts_norm: [[0, 0.5], [0.3, 0.5]] }, 0.1);
const run = () => price({ id: "r", sheet_id: "S", condition_id: "c-run", measure_role: "linear",
  verts_norm: [[0, 0.8], [0.4, 0.8]] }, 0.1);

test("knowing the previous scale does not change the answer", () => {
  const shapes = [floor(), wall(), run()];
  const withPrev = repriceSheet(shapes, dims, 0.2, conditions, 0.1);
  const withoutPrev = repriceSheet(shapes, dims, 0.2, conditions);
  assert.deepEqual(withPrev.map((s) => s.computed), withoutPrev.map((s) => s.computed));
});

test("doubling the scale quadruples a plan area, on the path the API takes", () => {
  const [after] = repriceSheet([floor()], dims, 0.2, conditions, 0.1);
  assert.equal(after.computed.area_sf, 800, "20 x 10 ft at twice the scale is 40 x 20 ft");
  assert.equal(after.computed.perimeter_lf, 120);
});

test("a run's vertical legs are stated feet and do not scale with the drawing", () => {
  const [after] = repriceSheet([run()], dims, 0.2, conditions, 0.1);
  assert.equal(after.computed.plan_lf, 80, "the traced plan length doubles");
  assert.equal(after.computed.vertical_lf, 10, "2 ft rise + 8 ft drop, whatever the scale");
  assert.equal(after.computed.perimeter_lf, 90);
  assert.equal(after.computed.area_sf, 45, "border SF follows the new total: 90 LF x 6 in");
});

test("recalibrating re-measures a wall's length and keeps a stated height, 0 included", () => {
  const sheet = { sheet_id: "S", dims, feet_per_px: 0.1 };
  for (const h of [12, 0]) {
    const own = setWallHeight(wall(), h, sheet, cond("c-wall"));
    const [after] = repriceSheet([own], dims, 0.2, conditions, 0.1);
    assert.equal(after.computed.perimeter_lf, 60);
    assert.equal(after.computed.area_sf, 60 * h);
    assert.deepEqual(resolveWallHeight(after, cond("c-wall")), { height_ft: h, source: "override" });
  }
});

test("the repriced numbers are exactly what pricing the geometry gives, after every step", () => {
  // a chain of recalibrations through scales that do not divide evenly.
  // Checked at EVERY step, not only on the way back: a wrong rescaling rule
  // can multiply back to 1 over a round trip and hide in between.
  const fresh = (fpp) => [floor(), wall(), run()].map((s) => price(s, fpp).computed);
  let shapes = [floor(), wall(), run()];
  let prev = 0.1;
  for (const next of [0.0731, 0.2, 0.013, 0.1]) {
    shapes = repriceSheet(shapes, dims, next, conditions, prev);
    assert.deepEqual(shapes.map((s) => s.computed), fresh(next), `at ${next} ft/px`);
    prev = next;
  }
});

test("a cut-out's pre-cut snapshot is repriced with its sheet", () => {
  const parentUncut = { id: "p", sheet_id: "S", condition_id: "c-floor", measure_role: "floor_area",
    verts_norm: [[0, 0], [0.2, 0], [0.2, 0.2], [0, 0.2]] };
  const parentCut = price({ ...parentUncut,
    verts_norm_voids: [[[0.05, 0.05], [0.1, 0.05], [0.1, 0.1], [0.05, 0.1]]] }, 0.1);
  const cut = price({ id: "d", sheet_id: "S", condition_id: "c-floor", measure_role: "deduct",
    verts_norm: parentCut.verts_norm_voids[0], cuts_shape_id: "p",
    origin: { method: "cutout_v1", cuts_shape_id: "p", parent_prev: {
      verts_norm: parentUncut.verts_norm, verts_norm_voids: undefined,
      computed: price(parentUncut, 0.1).computed,
    } } }, 0.1);

  const repriced = repriceSheet([parentCut, cut], dims, 0.2, conditions, 0.1);
  const { shapes } = deleteCutout(repriced, "d");
  // deleting the cut-out after the rescale must give the parent exactly as
  // it would be had it never been cut: 40 x 40 ft at the new scale
  assert.deepEqual(shapes[0].computed, price(parentUncut, 0.2).computed);
  assert.equal(shapes[0].computed.area_sf, 1600);
});

test("through the agent: rescale, then un-cut, gives the parent at the new scale", () => {
  const { session } = Session.load(demo());
  session.set_sheet_scale({ sheet_id: "A101", label: '1/4" = 1\'-0"' });
  const sheet = session.sheet("A101");
  const parent = session.shape("shp-floor-b");
  const expected = priceShape({ ...parent, verts_norm_voids: undefined },
    sheet.dims, sheet.feet_per_px, session.condition("c-floor"));
  const { shapes } = deleteCutout(session.shapes, "shp-cut-b");
  assert.deepEqual(shapes.find((s) => s.id === "shp-floor-b").computed, expected);
});

test("through the agent: 1/8\" to 1/4\" quarters every floor area on the sheet", () => {
  const { session } = Session.load(demo());
  const floorsBefore = session.shapes
    .filter((s) => s.sheet_id === "A101" && s.measure_role === "floor_area")
    .map((s) => [s.id, s.computed.area_sf]);
  session.set_sheet_scale({ sheet_id: "A101", label: '1/4" = 1\'-0"' });
  const ratio = scaleFromLabel('1/4" = 1\'-0"').feet_per_px / scaleFromLabel('1/8" = 1\'-0"').feet_per_px;
  assert.equal(ratio, 0.5);
  for (const [id, before] of floorsBefore) {
    assert.ok(Math.abs(session.shape(id).computed.area_sf - before * 0.25) < 0.02,
      `${id}: ${before} SF should become ${before * 0.25}`);
  }
});
