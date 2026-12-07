// Every surface that reports a wall quotes the height the wall was actually
// priced at, and says whether it came from the wall or its condition. A
// report that quotes one height beside an area computed from another is a
// bug whichever number is "right".
import test from "node:test";
import assert from "node:assert/strict";
import { priceShape, describeShape } from "../src/pricing.js";
import { setWallHeight, clearWallHeight } from "../src/editing.js";
import { measurementBreakdown } from "../src/rollup.js";
import { wallScheduleToCsv } from "../src/exportCsv.js";
import { M_PER_FT } from "../src/units.js";
import { Session } from "../src/api.js";

const sheet = { sheet_id: "A101", dims: { w: 1000, h: 1000 }, feet_per_px: 0.1 };
const cond = { id: "c-wall", finish_tag: "P-2", height_ft: 9 };

// 300 px at 0.1 ft/px = 30 LF
const bare = (id) => {
  const s = { id, sheet_id: "A101", condition_id: "c-wall", measure_role: "surface_area",
    label: id, verts_norm: [[0.1, 0.1], [0.4, 0.1]] };
  return { ...s, computed: priceShape(s, sheet.dims, sheet.feet_per_px, cond) };
};

/** One of each state, with the height and source each must be reported at. */
const walls = () => [
  { s: bare("follows"), h: 9, source: "condition" },
  { s: setWallHeight(bare("own12"), 12, sheet, cond), h: 12, source: "override" },
  { s: setWallHeight(bare("own0"), 0, sheet, cond), h: 0, source: "override" },
  { s: clearWallHeight(setWallHeight(bare("cleared"), 0, sheet, cond), sheet, cond), h: 9, source: "condition" },
];

const readout = (text) => {
  const m = text.match(/([\d.]+) SF wall \(([\d.]+) LF x ([\d.]+) ft, (wall|condition) height\)/);
  assert.ok(m, `readout not understood: ${text}`);
  return { sf: Number(m[1]), lf: Number(m[2]), h: Number(m[3]), from: m[4] };
};

const csvRows = (text) => {
  const [head, ...rows] = text.split("\n").map((l) => l.split(","));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};

test("the readout quotes the height the area was priced at, and its source", () => {
  for (const { s, h, source } of walls()) {
    const r = readout(describeShape(s, cond));
    assert.equal(r.h, h, s.id);
    assert.equal(r.from, source === "override" ? "wall" : "condition", s.id);
    assert.equal(r.sf, s.computed.area_sf, s.id);
    assert.ok(Math.abs(r.lf * r.h - r.sf) < 0.01, `${s.id}: ${r.lf} x ${r.h} != ${r.sf}`);
  }
});

test("the breakdown quotes the height the area was priced at, and its source", () => {
  const all = walls();
  const rows = measurementBreakdown(all.map((w) => w.s), "c-wall", cond);
  all.forEach(({ s, h, source }, i) => {
    assert.equal(rows[i].id, s.id);
    assert.equal(rows[i].h, h, `${s.id}: a stated 0 must be quoted as 0`);
    assert.equal(rows[i].height_source, source, s.id);
    assert.ok(Math.abs(rows[i].lf * rows[i].h - rows[i].sf) < 0.01, s.id);
  });
});

test("the CSV wall schedule quotes the height the area was priced at, and its source", () => {
  const all = walls();
  const rows = csvRows(wallScheduleToCsv(all.map((w) => w.s), [cond]));
  all.forEach(({ s, h, source }, i) => {
    const r = rows[i];
    assert.equal(r.Label, s.id);
    assert.equal(Number(r["Height ft"]), h, s.id);
    assert.equal(r["Height source"], source === "override" ? "wall" : "condition", s.id);
    assert.ok(Math.abs(Number(r["Length LF"]) * Number(r["Height ft"]) - Number(r["Wall SF"])) < 0.01, s.id);
  });
});

test("the CSV header only grows at the end", () => {
  const [head] = wallScheduleToCsv([], [cond]).split("\n");
  assert.deepEqual(head.split(","), [
    "Sheet", "Finish", "Label", "Length LF", "Height ft", "Wall SF", "Height source",
  ]);
});

test("in metric the CSV height is the wall's own, converted, not the condition's", () => {
  const own = setWallHeight(bare("own12"), 12, sheet, cond);
  const [r] = csvRows(wallScheduleToCsv([own], [cond], { units: "metric" }));
  assert.equal(Number(r["Height m"]), Math.round(12 * M_PER_FT * 100) / 100);
});

test("the agent tool reports the same height and source as every other surface", () => {
  const all = walls();
  const session = new Session({ sheets: [sheet], conditions: [cond], shapes: all.map((w) => w.s) });
  const listed = session.list_measurements({ sheet_id: "A101" });
  all.forEach(({ s, h, source }, i) => {
    assert.equal(listed[i].height_ft, h, s.id);
    assert.equal(listed[i].height_source, source, s.id);
    assert.equal(readout(listed[i].describe).h, h, "describe agrees with the field beside it");
  });
});

test("a non-wall row carries no height", () => {
  const floor = { id: "f", sheet_id: "A101", condition_id: "c-wall", measure_role: "floor_area",
    verts_norm: [[0, 0], [0.1, 0], [0.1, 0.1]], height_ft: 12 };
  const session = new Session({ sheets: [sheet], conditions: [cond], shapes: [floor] });
  const [row] = session.list_measurements();
  assert.equal("height_ft" in row, false);
  assert.equal("height_source" in row, false);
});
