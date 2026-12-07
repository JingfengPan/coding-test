// The agent's tool surface for wall heights, and what it refuses. Two rules
// from api.js: every operation does the whole thing or throws a UserError
// naming what to change; and what it reports is what the canvas would show.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Session, UserError } from "../src/api.js";
import { M_PER_FT } from "../src/units.js";

const here = dirname(fileURLToPath(import.meta.url));
const demo = () => JSON.parse(readFileSync(join(here, "../fixtures/demo-project.json"), "utf8"));
const load = () => Session.load(demo()).session;

test("the agent can state a wall height of 0", () => {
  const session = load();
  const lf = session.shape("shp-wall-a").computed.perimeter_lf;
  const res = session.set_measurement_height({ shape_id: "shp-wall-a", height: 0 });
  assert.equal(res.computed.area_sf, 0);
  assert.equal(res.computed.perimeter_lf, lf, "the length still counts");
  assert.equal(res.height_ft, 0);
  assert.equal(res.height_source, "override");
});

test("a 0 set by the agent survives a condition change, a save and a reload", () => {
  const session = load();
  session.set_measurement_height({ shape_id: "shp-wall-a", height: 0 });
  session.set_condition_height({ condition_id: "c-wall", height: 12 });
  assert.equal(session.shape("shp-wall-a").computed.area_sf, 0);
  const { session: again } = Session.load(JSON.parse(JSON.stringify(session.save())));
  const [row] = again.list_measurements().filter((r) => r.id === "shp-wall-a");
  assert.equal(row.height_ft, 0);
  assert.equal(row.height_source, "override");
  assert.equal(row.computed.area_sf, 0);
});

test("clearing through the agent puts the wall back on its condition", () => {
  const session = load();
  session.set_measurement_height({ shape_id: "shp-wall-a", height: 0 });
  const res = session.clear_measurement_height({ shape_id: "shp-wall-a" });
  assert.equal(res.height_source, "condition");
  assert.equal(res.height_ft, 9);
  assert.equal(res.computed.area_sf, +(res.computed.perimeter_lf * 9).toFixed(2));
});

test("a metric project takes heights in metres and stores feet", () => {
  const session = load();
  session.units = "metric";
  const res = session.set_measurement_height({ shape_id: "shp-wall-a", height: 2.4 });
  assert.ok(Math.abs(res.height_ft - 2.4 / M_PER_FT) < 1e-9);
  session.set_condition_height({ condition_id: "c-wall", height: 3 });
  assert.ok(Math.abs(session.condition("c-wall").height_ft - 3 / M_PER_FT) < 1e-9);
});

test("a height that is not a height is refused with a UserError, and nothing changes", () => {
  for (const height of [undefined, null, "", "abc", -3, NaN, Infinity, true, {}]) {
    const session = load();
    const before = session.shape("shp-wall-a");
    assert.throws(() => session.set_measurement_height({ shape_id: "shp-wall-a", height }),
      UserError, `wall height ${String(height)}`);
    assert.equal(session.shape("shp-wall-a"), before);
    assert.throws(() => session.set_condition_height({ condition_id: "c-wall", height }),
      UserError, `condition height ${String(height)}`);
    assert.equal(session.condition("c-wall").height_ft, 9);
  }
});

test("a condition height of 0 is a height", () => {
  const session = load();
  session.set_condition_height({ condition_id: "c-wall", height: 0 });
  assert.equal(session.shape("shp-wall-a").computed.area_sf, 0);
});

test("height operations on something that is not a wall are refused with a UserError", () => {
  const session = load();
  const floor = session.shape("shp-floor-a");
  assert.throws(() => session.set_measurement_height({ shape_id: "shp-floor-a", height: 9 }), UserError);
  assert.throws(() => session.clear_measurement_height({ shape_id: "shp-floor-a" }), UserError);
  assert.equal(session.shape("shp-floor-a"), floor);
});

// -- commit_measurement ------------------------------------------------------

const wallVerts = [[0.6, 0.6], [0.7, 0.6]];
const floorVerts = [[0.6, 0.6], [0.7, 0.6], [0.7, 0.7]];

test("a wall committed with height_ft 0 is a wall at 0, not at its condition's height", () => {
  const session = load();
  const res = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: wallVerts, height_ft: 0,
  });
  assert.equal(res.computed.area_sf, 0);
  assert.ok(res.computed.perimeter_lf > 0);
  assert.equal(session.shape(res.id).height_source, "override");
});

test("a wall committed without a height follows its condition", () => {
  const session = load();
  for (const height_ft of [undefined, null]) {
    const { id } = session.commit_measurement({
      sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
      verts_norm: wallVerts, height_ft,
    });
    const s = session.shape(id);
    assert.equal(s.height_source, "condition");
    assert.equal("height_ft" in s, false);
    assert.equal(s.computed.area_sf, +(s.computed.perimeter_lf * 9).toFixed(2));
  }
});

test("commit and set read a height argument by the same rule", () => {
  const session = load();
  const { id } = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: wallVerts, height_ft: "12",
  });
  assert.equal(session.shape(id).height_ft, 12, "stored as a number");
  const res = session.set_measurement_height({ shape_id: id, height: "0" });
  assert.equal(res.height_ft, 0);
  assert.equal(res.computed.area_sf, 0);
});

test("commit refuses, with a UserError, what it cannot honestly price", () => {
  const cases = [
    { measure_role: "bogus", verts_norm: floorVerts },
    { measure_role: undefined, verts_norm: floorVerts },
    { measure_role: "floor_area", verts_norm: wallVerts },
    { measure_role: "deduct", verts_norm: wallVerts },
    { measure_role: "surface_area", verts_norm: [[0.6, 0.6]] },
    { measure_role: "linear", verts_norm: [[0.6, 0.6]] },
    { measure_role: "floor_area", verts_norm: [[0.6, 0.6], [0.7, "x"], [0.7, 0.7]] },
    { measure_role: "floor_area", verts_norm: floorVerts, height_ft: 12 },
    { measure_role: "surface_area", verts_norm: wallVerts, height_ft: -1 },
    { measure_role: "surface_area", verts_norm: wallVerts, height_ft: "abc" },
    { measure_role: "surface_area", verts_norm: wallVerts, height_ft: true },
  ];
  for (const c of cases) {
    const session = load();
    const n = session.shapes.length;
    assert.throws(
      () => session.commit_measurement({ sheet_id: "A101", condition_id: "c-floor", ...c }),
      UserError, JSON.stringify(c),
    );
    assert.equal(session.shapes.length, n, `nothing stored for ${JSON.stringify(c)}`);
  }
});

test("everything commit accepts reaches the roll-up and survives a reload", () => {
  const session = load();
  const before = session.report().totals;
  const { computed } = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-floor", measure_role: "floor_area", verts_norm: floorVerts,
  });
  const after = session.report().totals;
  assert.ok(Math.abs(after.floor_sf - before.floor_sf - computed.area_sf) < 0.01);
  const { session: again, notes } = Session.load(JSON.parse(JSON.stringify(session.save())));
  assert.deepEqual(notes, []);
  assert.deepEqual(again.report().totals, after);
});

// -- what commit reports about a wall ------------------------------------------

test("committing a wall reports the height its area was priced at, and whose it is", () => {
  const session = load();
  const zero = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: wallVerts, height_ft: 0,
  });
  assert.equal(zero.height_ft, 0);
  assert.equal(zero.height_source, "override");
  assert.equal(zero.computed.area_sf, 0);

  const own = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    verts_norm: wallVerts, height_ft: 12,
  });
  assert.equal(own.height_ft, 12);
  assert.equal(own.height_source, "override");
  assert.equal(own.computed.area_sf, +(own.computed.perimeter_lf * 12).toFixed(2));

  const follows = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area", verts_norm: wallVerts,
  });
  assert.equal(follows.height_ft, 9);
  assert.equal(follows.height_source, "condition");
  assert.equal(follows.computed.area_sf, +(follows.computed.perimeter_lf * 9).toFixed(2));
});

test("what commit reports about a wall is what list_measurements shows for it", () => {
  const session = load();
  for (const height_ft of [0, 12, undefined]) {
    const res = session.commit_measurement({
      sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
      verts_norm: wallVerts, height_ft,
    });
    const row = session.list_measurements().find((r) => r.id === res.id);
    assert.deepEqual(
      { computed: res.computed, height_ft: res.height_ft, height_source: res.height_source },
      { computed: row.computed, height_ft: row.height_ft, height_source: row.height_source },
      `height_ft ${height_ft}`,
    );
  }
});

test("committing anything but a wall reports what it always did", () => {
  const session = load();
  const res = session.commit_measurement({
    sheet_id: "A101", condition_id: "c-floor", measure_role: "floor_area", verts_norm: floorVerts,
  });
  assert.deepEqual(Object.keys(res).sort(), ["computed", "id"]);
});
