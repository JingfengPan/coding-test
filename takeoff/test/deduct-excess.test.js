// A deduct cuts floor on its own sheet, and never below 0. Deduct area that
// had no floor to cut is reported as `deduct_excess_sf`, not ordered as a
// negative quantity.
import test from "node:test";
import assert from "node:assert/strict";
import { rollUpConditions, rollUpBySheet, grandTotals } from "../src/rollup.js";
import { conditionRowsToCsv, sheetRowsToCsv } from "../src/exportCsv.js";
import { Session } from "../src/api.js";

const floor = (id, sheet, sf, cond = "c") =>
  ({ id, condition_id: cond, sheet_id: sheet, measure_role: "floor_area", computed: { area_sf: sf } });
const deduct = (id, sheet, sf, cond = "c", extra = {}) =>
  ({ id, condition_id: cond, sheet_id: sheet, measure_role: "deduct", computed: { area_sf: sf }, ...extra });
const cond = (extra = {}) => ({ id: "c", finish_tag: "LVT-1", waste_pct: 10, ...extra });

test("a condition holding only a deduct orders nothing, and says how much cut nothing", () => {
  const c = cond({ materials: [{ name: "adhesive", per: 10, unit: "pail" }] });
  const [r] = rollUpConditions([c], [deduct("d", "A", 40)]);
  assert.equal(r.floor_sf, 0);
  assert.equal(r.total_sf, 0);
  assert.equal(r.total_sf_net, 0);
  assert.equal(r.sy_net, 0);
  assert.equal(r.deduct_excess_sf, 40);
  const [m] = r.materials;
  assert.ok(m.qty >= 0 && m.qty < 1, `material qty ${m.qty}`);
  assert.ok(m.basis_qty >= 0);
});

test("deducts inside their floor net as before, and the row carries no excess", () => {
  const [r] = rollUpConditions([cond()], [floor("f", "A", 100), deduct("d", "A", 30)]);
  assert.equal(r.floor_sf, 70);
  assert.equal(r.total_sf_net, 77);
  assert.equal("deduct_excess_sf" in r, false);
});

test("a deduct cuts only the floor on its own sheet", () => {
  const shapes = [floor("f", "A", 100), deduct("d", "B", 40)];
  const [r] = rollUpConditions([cond()], shapes);
  assert.equal(r.floor_sf, 100, "nothing on sheet B to cut");
  assert.equal(r.deduct_excess_sf, 40);
  const rows = rollUpBySheet([cond()], shapes);
  assert.deepEqual(rows.map((x) => [x.sheet_id, x.floor_sf, x.deduct_excess_sf]),
    [["A", 100, undefined], ["B", 0, 40]]);
});

test("the by-sheet rows add up to the condition row", () => {
  const shapes = [
    floor("f1", "A", 100), deduct("d1", "A", 30),
    floor("f2", "B", 20), deduct("d2", "B", 50),
  ];
  const [r] = rollUpConditions([cond()], shapes);
  const rows = rollUpBySheet([cond()], shapes);
  assert.equal(r.floor_sf, 70);
  assert.equal(r.deduct_excess_sf, 30);
  const sum = (k) => rows.reduce((t, x) => t + (x[k] || 0), 0);
  assert.equal(sum("floor_sf"), r.floor_sf);
  assert.equal(sum("total_sf_net"), r.total_sf_net);
  assert.equal(sum("deduct_excess_sf"), r.deduct_excess_sf);
});

test("the excess is multiplied like the floor it would have cut", () => {
  const [r] = rollUpConditions([cond({ multiplier: 3 })], [floor("f", "A", 10), deduct("d", "A", 50)]);
  assert.equal(r.floor_sf, 0);
  assert.equal(r.deduct_excess_sf, 120);
});

test("a deduct reconciled into its parent never counts as excess", () => {
  const [r] = rollUpConditions([cond()], [
    floor("f", "A", 84),
    deduct("d", "A", 16, "c", { cuts_shape_id: "f" }),
  ]);
  assert.equal(r.floor_sf, 84);
  assert.equal("deduct_excess_sf" in r, false);
});

test("one condition's stray deduct no longer pulls down the project total", () => {
  const conds = [{ id: "x", finish_tag: "CPT-1" }, { id: "y", finish_tag: "LVT-1" }];
  const rows = rollUpConditions(conds, [floor("f", "A", 100, "x"), deduct("d", "A", 40, "y")]);
  assert.equal(grandTotals(rows).floor_sf, 100);
});

test("both roll-up CSVs append the excess as the last column", () => {
  const shapes = [floor("f", "A", 100), deduct("d", "B", 40)];
  const [head, line] = conditionRowsToCsv(rollUpConditions([cond()], shapes)).split("\n");
  assert.match(head, /,Order SF,Deduct over floor SF$/);
  assert.equal(line, "LVT-1,2,1,10,100,0,0,100,0,0,110,40");
  const sheet = sheetRowsToCsv(rollUpBySheet([cond()], shapes)).split("\n");
  assert.match(sheet[0], /,Count EA,Deduct over floor SF$/);
  assert.deepEqual(sheet.slice(1), ["A,LVT-1,100,0,0,0,0", "B,LVT-1,0,0,0,0,40"]);
});

test("the agent's report carries the excess on the condition and by-sheet rows", () => {
  const session = new Session({
    sheets: [{ sheet_id: "A", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 }],
    conditions: [cond()],
  });
  session.commit_measurement({
    sheet_id: "A", condition_id: "c", measure_role: "deduct",
    verts_norm: [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]],
  });
  const report = session.report();
  assert.equal(report.conditions[0].floor_sf, 0);
  assert.equal(report.conditions[0].deduct_excess_sf, 100);
  assert.equal(report.by_sheet[0].deduct_excess_sf, 100);
  assert.equal(report.totals.total_sf_net, 0);
});
