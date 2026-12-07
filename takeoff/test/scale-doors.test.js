// A sheet's scale can come in through three doors -- a drawn note, a
// calibration, imported ratio metadata -- and they must agree: a sheet
// plotted at 1:50 is the same sheet whichever way the estimator said so.
import test from "node:test";
import assert from "node:assert/strict";
import {
  STANDARD_SCALES, scaleFromLabel, scaleFromCalibration, scaleFromRatio,
  sameScale, describeScale,
} from "../src/scale.js";
import { RENDER_SCALE } from "../src/constants.js";
import { M_PER_FT } from "../src/units.js";
import { priceShape } from "../src/pricing.js";
import { Session } from "../src/api.js";

const ratioLabels = STANDARD_SCALES.map((s) => s.label).filter((l) => /^1:\d+$/.test(l));

test("imported ratio metadata and the drawn note agree for every metric scale", () => {
  assert.ok(ratioLabels.length >= 9);
  for (const label of ratioLabels) {
    const r = Number(label.slice(2));
    const fromNote = scaleFromLabel(label).feet_per_px;
    const fromRatio = scaleFromRatio(r).feet_per_px;
    assert.ok(sameScale(fromNote, fromRatio), `${label}: note ${fromNote} vs ratio ${fromRatio}`);
  }
});

test("1:50 by hand: 50 real inches per paper inch, over the pixels a paper inch occupies", () => {
  // one paper inch = 72 pt = 72 x RENDER_SCALE image px; it shows 50 real inches
  const expected = (50 / 12) / (72 * RENDER_SCALE);
  assert.ok(Math.abs(scaleFromRatio(50).feet_per_px - expected) < 1e-15);
  assert.ok(Math.abs(expected - 0.028935185185) < 1e-12);
});

test("calibrating a known 10 m wall on a 1:50 sheet agrees with importing 1:50", () => {
  // at 1:50 a 10 m wall is 0.2 m of paper = 200 / 25.4 paper inches, and a
  // paper inch is 72 x RENDER_SCALE image pixels
  const pixels = (10000 / 50 / 25.4) * 72 * RENDER_SCALE;
  const calibrated = scaleFromCalibration({ feet: 10 / M_PER_FT, pixels }).feet_per_px;
  assert.ok(sameScale(calibrated, scaleFromRatio(50).feet_per_px));
});

test("a ratio that is not on the standard list is still read the same way", () => {
  const s = scaleFromRatio(33);
  assert.ok(Math.abs(s.feet_per_px - 33 / 12 / (72 * RENDER_SCALE)) < 1e-15);
  assert.equal(describeScale(s.feet_per_px), null, "and is not passed off as a standard");
});

test("an imported ratio is described as the standard it is", () => {
  assert.equal(describeScale(scaleFromRatio(50).feet_per_px), "1:50");
  assert.equal(describeScale(scaleFromRatio(100).feet_per_px), "1:100");
});

test("the same trace measures the same whichever door set the scale", () => {
  const dims = { w: 2000, h: 1000 };
  const floor = { measure_role: "floor_area", verts_norm: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.6], [0.1, 0.6]] };
  const viaNote = priceShape(floor, dims, scaleFromLabel("1:100").feet_per_px, {});
  const viaRatio = priceShape(floor, dims, scaleFromRatio(100).feet_per_px, {});
  assert.deepEqual(viaRatio, viaNote);
});

test("through the agent: setting 1:50 by ratio or by note gives the same sheet", () => {
  const mk = () => new Session({
    sheets: [{ sheet_id: "M1", dims: { w: 2000, h: 1000 }, feet_per_px: null }],
    conditions: [{ id: "c", finish_tag: "LVT-1" }],
  });
  const a = mk();
  const b = mk();
  const resA = a.set_sheet_scale({ sheet_id: "M1", ratio: 50 });
  b.set_sheet_scale({ sheet_id: "M1", label: "1:50" });
  assert.ok(sameScale(a.sheet("M1").feet_per_px, b.sheet("M1").feet_per_px));
  assert.equal(resA.standard_label, "1:50");
  assert.equal(resA.scale_source, "imported");
});

test("a ratio that is not a scale is refused", () => {
  for (const r of [0, -50, NaN, "abc", Infinity]) {
    assert.equal(scaleFromRatio(r), null, String(r));
  }
});
