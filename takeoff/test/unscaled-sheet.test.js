// "A measured zero is a number, not a gap. Something with no measurement yet
// is a different thing." A trace on a sheet that has no scale yet has not
// been measured: it must not read, report, save or reload as a measured 0.
import test from "node:test";
import assert from "node:assert/strict";
import { priceShape, needsMetrics, isMeasured, describeShape } from "../src/pricing.js";
import { setWallHeight } from "../src/editing.js";
import { measurementBreakdown } from "../src/rollup.js";
import { wallScheduleToCsv } from "../src/exportCsv.js";
import { Session } from "../src/api.js";

const dims = { w: 1000, h: 1000 };
const cond = { id: "c", finish_tag: "LVT-1", height_ft: 9, thickness_in: 4, rise_ft: 2 };
const shapes = {
  floor_area: { measure_role: "floor_area", verts_norm: [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]] },
  deduct: { measure_role: "deduct", verts_norm: [[0, 0], [0.1, 0], [0.1, 0.1]] },
  surface_area: { measure_role: "surface_area", verts_norm: [[0, 0], [0.3, 0]] },
  linear: { measure_role: "linear", verts_norm: [[0, 0], [0.4, 0]] },
};

test("with no usable scale a dimension is not priced at all, rather than priced at 0", () => {
  for (const scale of [null, undefined, 0, -0.1, NaN, "abc"]) {
    for (const [role, s] of Object.entries(shapes)) {
      assert.deepEqual(priceShape(s, dims, scale, cond), {}, `${role} at ${String(scale)}`);
    }
  }
});

test("a count needs no scale", () => {
  assert.deepEqual(priceShape({ measure_role: "count", verts_norm: [[0.5, 0.5]] }, dims, null, cond), { count: 1 });
});

test("unmeasured and measured-as-zero are different states", () => {
  const sheet = { dims, feet_per_px: 0.1 };
  const unmeasured = { ...shapes.surface_area, computed: priceShape(shapes.surface_area, dims, null, cond) };
  const zero = setWallHeight({ ...shapes.surface_area, id: "w" }, 0, sheet, cond);
  assert.equal(isMeasured(unmeasured), false);
  assert.equal(needsMetrics(unmeasured), true, "to be priced as soon as there is a scale");
  assert.equal(isMeasured(zero), true);
  assert.equal(needsMetrics(zero), false);
  assert.equal(describeShape(unmeasured, cond), "LVT-1 - not measured yet");
  assert.match(describeShape(zero, cond), /^LVT-1 - 0\.00 SF wall/);
});

const freshSession = () => new Session({
  sheets: [{ sheet_id: "U", dims, feet_per_px: null }],
  conditions: [cond],
});

test("the agent can trace before the scale is set; nothing reads as a measured 0", () => {
  const session = freshSession();
  const { id } = session.commit_measurement({
    sheet_id: "U", condition_id: "c", measure_role: "floor_area", verts_norm: shapes.floor_area.verts_norm,
  });
  assert.deepEqual(session.shape(id).computed, {});
  const [row] = session.list_measurements();
  assert.equal(row.describe, "LVT-1 - not measured yet");
  assert.equal(session.report().totals.floor_sf, 0, "contributes nothing to an order");
});

test("setting the scale afterwards prices the work already traced", () => {
  const session = freshSession();
  const { id } = session.commit_measurement({
    sheet_id: "U", condition_id: "c", measure_role: "floor_area", verts_norm: shapes.floor_area.verts_norm,
  });
  session.set_sheet_scale({ sheet_id: "U", calibrate: { feet: 10, pixels: 100 } });
  assert.deepEqual(session.shape(id).computed, { area_sf: 200, perimeter_lf: 60 });
});

test("a project saved unmeasured, given a scale in the file, is priced on load", () => {
  const session = freshSession();
  const { id } = session.commit_measurement({
    sheet_id: "U", condition_id: "c", measure_role: "floor_area", verts_norm: shapes.floor_area.verts_norm,
  });
  const saved = JSON.parse(JSON.stringify(session.save()));
  saved.sheets[0].feet_per_px = 0.1; // the scale arrived another way
  const { session: again, healed } = Session.load(saved);
  assert.equal(healed, 1);
  assert.deepEqual(again.shape(id).computed, { area_sf: 200, perimeter_lf: 60 });
});

test("a project saved unmeasured and still unscaled reloads unmeasured", () => {
  const session = freshSession();
  session.commit_measurement({
    sheet_id: "U", condition_id: "c", measure_role: "surface_area", verts_norm: shapes.surface_area.verts_norm,
  });
  const { session: again, notes } = Session.load(JSON.parse(JSON.stringify(session.save())));
  assert.deepEqual(notes, []);
  assert.equal(isMeasured(again.shapes[0]), false);
});

test("the breakdown and the CSV leave an unmeasured wall's quantities empty, not 0", () => {
  const wall = { ...shapes.surface_area, id: "w", sheet_id: "U", condition_id: "c", label: "stair",
    computed: priceShape(shapes.surface_area, dims, null, cond) };
  const [row] = measurementBreakdown([wall], "c", cond);
  assert.equal(row.measured, false);
  assert.equal(row.lf, null);
  assert.equal(row.sf, null);
  const [, line] = wallScheduleToCsv([wall], [cond]).split("\n");
  assert.equal(line, "U,LVT-1,stair,,9,,condition", "length and area blank; the stated height is still known");
});

test("a measured row in the breakdown carries no 'measured' flag (rows unchanged)", () => {
  const wall = { ...shapes.surface_area, id: "w", condition_id: "c",
    computed: priceShape(shapes.surface_area, dims, 0.1, cond) };
  const [row] = measurementBreakdown([wall], "c", cond);
  assert.equal("measured" in row, false);
  assert.equal(row.lf, 30);
  assert.equal(row.sf, 270);
});
