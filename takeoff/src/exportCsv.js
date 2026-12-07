// CSV export -- the file an estimator hands to purchasing.
//
// Column headers are a contract with downstream spreadsheets: append, never
// rename or reorder. Values are written in the project's display unit
// system; the engine's internals stay in feet.

import { round2 } from "./num.js";
import { resolveWallHeight, isMeasured } from "./pricing.js";
import { areaVal, areaUnit, lenVal, lenUnit, heightVal, heightUnit } from "./units.js";

/** RFC-4180 field escaping. */
export function csvEsc(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const row = (cells) => cells.map(csvEsc).join(",");

/**
 * The condition roll-up, one row per condition. "Deduct over floor" (appended,
 * per the header contract) is deduct area that had no floor to cut on its
 * sheet: the floor stopped at 0 and the rest was not ordered. Anything but 0
 * there means a deduct to look at.
 */
export function conditionRowsToCsv(rows, { projectName = "", units = "imperial" } = {}) {
  const A = areaUnit(units);
  const L = lenUnit(units);
  const out = [];
  if (projectName) out.push(row([`Project`, projectName]), "");
  out.push(row([
    "Finish", "Measurements", "Multiplier", "Waste %",
    `Floor ${A}`, `Wall ${A}`, `Border ${A}`, `Total ${A}`,
    `Linear ${L}`, "Count EA", `Order ${A}`, `Deduct over floor ${A}`,
  ]));
  for (const r of rows) {
    out.push(row([
      r.finish_tag, r.shape_count, r.multiplier, r.waste_pct,
      round2(areaVal(r.floor_sf, units)),
      round2(areaVal(r.wall_sf, units)),
      round2(areaVal(r.border_sf, units)),
      round2(areaVal(r.total_sf, units)),
      round2(lenVal(r.lf, units)),
      r.ea,
      round2(areaVal(r.total_sf_net, units)),
      round2(areaVal(r.deduct_excess_sf || 0, units)),
    ]));
  }
  return out.join("\n");
}

/**
 * The wall schedule: every surface_area measurement with the numbers behind
 * it, so a reviewer can see WHY a wall total is what it is without opening
 * the drawing. The height is the one the wall was priced at -- its own when
 * it states one, 0 included -- and "Height source" (appended, per the header
 * contract) says whether that was the wall's own or its condition's.
 */
export function wallScheduleToCsv(shapes, conditions, { units = "imperial" } = {}) {
  const condById = new Map((conditions || []).map((c) => [c.id, c]));
  const A = areaUnit(units);
  const L = lenUnit(units);
  const H = heightUnit(units);
  const out = [row([
    "Sheet", "Finish", "Label", `Length ${L}`, `Height ${H}`, `Wall ${A}`, "Height source",
  ])];
  for (const s of shapes || []) {
    if (s.measure_role !== "surface_area") continue;
    const cond = condById.get(s.condition_id);
    const c = s.computed || {};
    const { height_ft, source } = resolveWallHeight(s, cond);
    // a wall not measured yet (its sheet has no scale) leaves its length and
    // area cells empty: a 0 there would be summed as a measured 0
    const measured = isMeasured(s);
    out.push(row([
      s.sheet_id,
      cond?.finish_tag || "",
      s.label || "",
      measured ? round2(lenVal(Number(c.perimeter_lf) || 0, units)) : "",
      round2(heightVal(height_ft, units)),
      measured ? round2(areaVal(Number(c.area_sf) || 0, units)) : "",
      source === "override" ? "wall" : "condition",
    ]));
  }
  return out.join("\n");
}

/** The per-sheet breakdown. */
export function sheetRowsToCsv(rows, { units = "imperial" } = {}) {
  const A = areaUnit(units);
  const L = lenUnit(units);
  const out = [row([
    "Sheet", "Finish", `Floor ${A}`, `Wall ${A}`, `Linear ${L}`, "Count EA",
    `Deduct over floor ${A}`,
  ])];
  for (const r of rows) {
    out.push(row([
      r.sheet_id, r.finish_tag,
      round2(areaVal(r.floor_sf, units)),
      round2(areaVal(r.wall_sf, units)),
      round2(lenVal(r.lf, units)),
      r.ea,
      round2(areaVal(r.deduct_excess_sf || 0, units)),
    ]));
  }
  return out.join("\n");
}
