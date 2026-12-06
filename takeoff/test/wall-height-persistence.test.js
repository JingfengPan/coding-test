// A wall's own height survives save and load, and a project saved before
// the feature existed loads without a single number moving.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  buildTakeoffDocument, parseTakeoffDocument, toJson, fromJson, migrateWallHeight,
} from "../src/document.js";
import { priceShape, resolveWallHeight } from "../src/pricing.js";
import { setWallHeight, clearWallHeight, changeConditionHeight } from "../src/editing.js";
import { rollUpConditions } from "../src/rollup.js";
import { Session } from "../src/api.js";

const here = dirname(fileURLToPath(import.meta.url));
const demo = () => JSON.parse(readFileSync(join(here, "../fixtures/demo-project.json"), "utf8"));

const sheet = { sheet_id: "A101", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 };
const cond = { id: "c-wall", finish_tag: "P-2", height_ft: 9 };

// 300 px at 0.1 ft/px = 30 LF
const wall = (id, over = {}) => {
  const s = {
    id, sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: [[0.1, 0.1], [0.4, 0.1]], ...over,
  };
  return { ...s, computed: priceShape(s, sheet.dims, sheet.feet_per_px, cond) };
};

const roundTrip = (shapes, conditions = [cond]) =>
  fromJson(toJson(buildTakeoffDocument({ sheets: [sheet], conditions, shapes })));

const byId = (shapes) => new Map(shapes.map((s) => [s.id, s]));

test("own height, zero height and cleared height each survive save and load", () => {
  const own = setWallHeight(wall("own"), 12, sheet, cond);
  const zero = setWallHeight(wall("zero"), 0, sheet, cond);
  const cleared = clearWallHeight(setWallHeight(wall("cleared"), 5, sheet, cond), sheet, cond);
  const { doc, notes } = roundTrip([own, zero, cleared]);
  assert.deepEqual(notes, []);
  const back = byId(doc.shapes);

  assert.deepEqual(resolveWallHeight(back.get("own"), cond), { height_ft: 12, source: "override" });
  assert.deepEqual(resolveWallHeight(back.get("zero"), cond), { height_ft: 0, source: "override" });
  assert.deepEqual(resolveWallHeight(back.get("cleared"), cond), { height_ft: 9, source: "condition" });
  for (const s of [own, zero, cleared]) {
    assert.deepEqual(back.get(s.id).computed, s.computed, `${s.id} kept its numbers`);
  }
});

test("after a reload the states still behave differently", () => {
  const zero = setWallHeight(wall("zero"), 0, sheet, cond);
  const cleared = clearWallHeight(setWallHeight(wall("cleared"), 0, sheet, cond), sheet, cond);
  const { doc } = roundTrip([zero, cleared]);
  const res = changeConditionHeight(doc.conditions, doc.shapes, "c-wall", 10, [sheet]);
  const after = byId(res.shapes);
  assert.equal(after.get("zero").computed.area_sf, 0, "a stated zero does not follow the condition");
  assert.equal(after.get("cleared").computed.area_sf, 300, "a cleared wall does");
});

test("a cleared wall is written with no height of its own", () => {
  const cleared = { ...wall("w"), height_source: "condition", height_ft: 14 };
  const [written] = buildTakeoffDocument({ sheets: [sheet], conditions: [cond], shapes: [cleared] }).shapes;
  assert.equal(written.height_source, "condition");
  assert.equal("height_ft" in written, false);
});

test("a stated zero is written as a zero, not dropped", () => {
  const [written] = buildTakeoffDocument({
    sheets: [sheet], conditions: [cond], shapes: [setWallHeight(wall("w"), 0, sheet, cond)],
  }).shapes;
  assert.equal(written.height_ft, 0);
  assert.equal(written.height_source, "override");
});

test("a whole session saves and reloads to the same report", () => {
  const { session } = Session.load(demo());
  const w = session.shape("shp-wall-a");
  const zeroed = setWallHeight(w, 0, session.sheet("A101"), session.condition("c-wall"));
  session.shapes = session.shapes.map((s) => (s.id === w.id ? zeroed : s));
  const before = session.report();
  const { session: again, notes } = Session.load(JSON.parse(toJson(session.save())));
  assert.deepEqual(notes, []);
  assert.deepEqual(again.report(), before);
  assert.equal(again.shape("shp-wall-a").computed.area_sf, 0);
});

// -- projects saved by a build that predates the feature ----------------------

const legacy = (over) => {
  const raw = demo();
  const target = raw.shapes.find((s) => s.id === "shp-wall-a");
  Object.assign(target, over);
  return raw;
};

test("the older fixture's walls load onto their condition, silently, numbers unmoved", () => {
  const raw = demo();
  assert.ok(raw.shapes.every((s) => s.height_source === undefined), "the fixture predates the field");
  const { doc, notes } = parseTakeoffDocument(raw);
  assert.deepEqual(notes, []);
  for (const s of doc.shapes.filter((x) => x.measure_role === "surface_area")) {
    assert.equal(s.height_source, "condition");
    assert.deepEqual(s.computed, raw.shapes.find((r) => r.id === s.id).computed);
  }
});

test("an older wall with no height of its own follows its condition after load", () => {
  const { session } = Session.load(demo());
  const before = session.shape("shp-wall-a").computed;
  session.set_condition_height({ condition_id: "c-wall", height: 18 });
  assert.equal(session.shape("shp-wall-a").computed.area_sf, +(before.perimeter_lf * 18).toFixed(2));
});

test("an older wall that carried a positive height keeps it as its own", () => {
  const raw = demo();
  const w = raw.shapes.find((s) => s.id === "shp-wall-a");
  w.height_ft = 12;
  w.computed = { ...w.computed, area_sf: +(w.computed.perimeter_lf * 12).toFixed(2) };
  const stored = { ...w.computed };
  const { session, notes } = Session.load(raw);
  assert.deepEqual(notes, []);
  const s = session.shape("shp-wall-a");
  assert.deepEqual(resolveWallHeight(s, session.condition("c-wall")), { height_ft: 12, source: "override" });
  assert.deepEqual(s.computed, stored);
  session.set_condition_height({ condition_id: "c-wall", height: 18 });
  assert.deepEqual(session.shape("shp-wall-a").computed, stored, "the condition does not reach it");
});

test("an older wall with height 0 meant its condition's height, as the old build read it", () => {
  const { session, notes } = Session.load(legacy({ height_ft: 0 }));
  assert.deepEqual(notes, []);
  const s = session.shape("shp-wall-a");
  assert.equal(s.height_source, "condition");
  assert.equal("height_ft" in s, false);
});

test("an older wall whose stored area disagrees with its record keeps the stored area", () => {
  const raw = demo();
  const w = raw.shapes.find((s) => s.id === "shp-wall-a");
  // priced at 10 ft by whatever wrote it; the record says "condition" (9 ft)
  w.computed = { ...w.computed, area_sf: +(w.computed.perimeter_lf * 10).toFixed(2) };
  const stored = { ...w.computed };
  const before = rollUpConditions(parseTakeoffDocument(demo()).doc.conditions, raw.shapes);

  const { session, notes } = Session.load(raw);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /shp-wall-a/);
  const s = session.shape("shp-wall-a");
  assert.deepEqual(s.computed, stored, "nothing moved at load");
  assert.deepEqual(resolveWallHeight(s, session.condition("c-wall")), { height_ft: 10, source: "override" });
  assert.deepEqual(session.report().conditions, before);
  session.set_condition_height({ condition_id: "c-wall", height: 18 });
  assert.deepEqual(session.shape("shp-wall-a").computed, stored, "and nothing moves later");
});

test("an older wall whose condition is gone keeps the height its area was priced at", () => {
  const w = wall("w");
  const { shape, note } = migrateWallHeight(w, undefined);
  assert.ok(note);
  assert.deepEqual(resolveWallHeight(shape, undefined), { height_ft: 9, source: "override" });
});

test("an unreadable height source is repaired and reported, not dropped", () => {
  const { doc, notes } = parseTakeoffDocument(legacy({ height_source: "sideways" }));
  assert.equal(doc.shapes.length, 9, "the measurement is still in the takeoff");
  assert.ok(notes.some((n) => /shp-wall-a/.test(n) && /sideways/.test(n)));
  assert.equal(doc.shapes.find((s) => s.id === "shp-wall-a").height_source, "condition");
});

test("an override with no usable height is repaired from the stored area, and reported", () => {
  const raw = legacy({ height_source: "override", height_ft: null });
  const stored = { ...raw.shapes.find((s) => s.id === "shp-wall-a").computed };
  const { session, notes } = Session.load(raw);
  assert.ok(notes.some((n) => /shp-wall-a/.test(n)));
  const s = session.shape("shp-wall-a");
  assert.deepEqual(s.computed, stored);
  assert.deepEqual(resolveWallHeight(s, session.condition("c-wall")), { height_ft: 9, source: "condition" });
});
