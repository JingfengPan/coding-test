// The agent-facing tool surface.
//
// This is the same engine the canvas drives, exposed as a small set of named
// operations with validated arguments and JSON-serializable results, so an
// assistant can do a takeoff without a browser. Two rules:
//
//   - every operation is total: it either does the whole thing or throws a
//     UserError naming what the caller has to change;
//   - what an operation reports is what the canvas would show. If the two can
//     disagree, the operation is wrong.

import { priceShape, describeShape, resolveWallHeight } from "./pricing.js";
import { repriceSheet } from "./recalibrate.js";
import { rollUpConditions, rollUpBySheet, grandTotals } from "./rollup.js";
import { setWallHeight, clearWallHeight, changeConditionHeight, duplicateShape } from "./editing.js";
import { buildTakeoffDocument, parseTakeoffDocument, healDocument } from "./document.js";
import { scaleFromLabel, scaleFromCalibration, scaleFromRatio, describeScale } from "./scale.js";
import { mintId, isRole } from "./model.js";
import { numOrNull } from "./num.js";
import { heightInputToFeet, heightUnit } from "./units.js";

export class UserError extends Error {}

/**
 * The fewest vertices each role can be priced from. Fewer is refused rather
 * than stored: a two-point "floor" would price as a measured 0 SF, which is
 * a number nobody measured.
 */
const MIN_VERTS = Object.freeze({
  floor_area: 3, deduct: 3, surface_area: 2, linear: 2, count: 1,
});

/**
 * A height argument as a number: a finite number 0 or more, or a string
 * that reads as one. Anything else (absent, "", a boolean, negative) is null.
 */
function nonNegativeOrNull(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const n = numOrNull(value);
  return n != null && n >= 0 ? n : null;
}

/** An in-memory project the tools operate on. */
export class Session {
  constructor(init = {}) {
    this.projectName = init.projectName || "";
    this.units = init.units === "metric" ? "metric" : "imperial";
    this.sheets = init.sheets || [];
    this.conditions = init.conditions || [];
    this.shapes = init.shapes || [];
  }

  sheet(sheetId) {
    const s = this.sheets.find((x) => x.sheet_id === sheetId);
    if (!s) throw new UserError(`No sheet "${sheetId}".`);
    return s;
  }

  condition(conditionId) {
    const c = this.conditions.find((x) => x.id === conditionId);
    if (!c) throw new UserError(`No condition "${conditionId}".`);
    return c;
  }

  shape(shapeId) {
    const s = this.shapes.find((x) => x.id === shapeId);
    if (!s) throw new UserError(`No measurement "${shapeId}".`);
    return s;
  }

  // -- scale ---------------------------------------------------------------

  /**
   * Set a sheet's scale. Exactly one of `label`, `calibrate` or `ratio`.
   * Existing dimensional quantities on that sheet are repriced.
   */
  set_sheet_scale({ sheet_id, label, calibrate, ratio }) {
    const sheet = this.sheet(sheet_id);
    const given = [label, calibrate, ratio].filter((v) => v !== undefined);
    if (given.length !== 1) {
      throw new UserError("Provide exactly one of: label, calibrate, ratio.");
    }
    const resolved =
      label !== undefined ? scaleFromLabel(label)
      : calibrate !== undefined ? scaleFromCalibration(calibrate)
      : scaleFromRatio(ratio);
    if (!resolved) throw new UserError("Could not read that as a drawing scale.");

    const prev = sheet.feet_per_px;
    if (prev === resolved.feet_per_px) {
      return { sheet_id, feet_per_px: prev, changed: false };
    }
    const onSheet = this.shapes.filter((s) => s.sheet_id === sheet_id);
    if (onSheet.some((s) => s.measure_role !== "count" && s.origin?.reviewed === true)) {
      throw new UserError(
        "This sheet carries human-reviewed measurements. Recalibrate it in the canvas.",
      );
    }
    const repriced = repriceSheet(onSheet, sheet.dims, resolved.feet_per_px, this.conditions, prev);
    const byId = new Map(repriced.map((s) => [s.id, s]));
    this.shapes = this.shapes.map((s) => byId.get(s.id) ?? s);

    sheet.feet_per_px = resolved.feet_per_px;
    sheet.scale_source = resolved.source;
    sheet.scale_confirmed = true;
    return {
      sheet_id,
      feet_per_px: resolved.feet_per_px,
      scale_source: resolved.source,
      standard_label: describeScale(resolved.feet_per_px),
      repriced: repriced.length,
      changed: true,
    };
  }

  // -- measurements --------------------------------------------------------

  /**
   * Record one measurement. `height_ft` (internal FEET, as the name says) is
   * a wall's own height and is accepted only on a wall; 0 is a height.
   * Leaving it out, or passing null, puts the wall on its condition's height.
   * Returns `{ id, computed }`; for a wall also `height_ft` (feet) and
   * `height_source`, the height its area was priced at.
   */
  commit_measurement({ sheet_id, condition_id, measure_role, verts_norm, label, height_ft }) {
    const sheet = this.sheet(sheet_id);
    const cond = this.condition(condition_id);
    if (!isRole(measure_role)) {
      throw new UserError(
        `Unknown measure_role ${JSON.stringify(measure_role)}; use one of ` +
        `floor_area, deduct, surface_area, linear, count.`,
      );
    }
    if (!Array.isArray(verts_norm) || verts_norm.length < 1) {
      throw new UserError("verts_norm must carry at least one vertex.");
    }
    const need = MIN_VERTS[measure_role];
    if (verts_norm.length < need) {
      throw new UserError(
        `A ${measure_role} measurement needs at least ${need} vertices; got ${verts_norm.length}.`,
      );
    }
    if (!verts_norm.every((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) {
      throw new UserError("Every vertex in verts_norm must be an [x, y] pair of finite numbers.");
    }
    const hasHeight = height_ft !== undefined && height_ft !== null;
    if (hasHeight && measure_role !== "surface_area") {
      throw new UserError("Only a wall (surface_area) measurement carries a height.");
    }
    const ownFt = hasHeight ? nonNegativeOrNull(height_ft) : null;
    if (hasHeight && ownFt == null) {
      throw new UserError(`height_ft must be a number of feet, 0 or more (got ${JSON.stringify(height_ft)}).`);
    }
    const shape = {
      id: mintId("shp"),
      sheet_id,
      condition_id,
      measure_role,
      verts_norm,
      ...(label ? { label } : {}),
      ...(measure_role === "surface_area"
        ? hasHeight ? { height_ft: ownFt, height_source: "override" } : { height_source: "condition" }
        : {}),
      origin: { method: "agent_v1", actor: "agent", reviewed: false },
    };
    shape.computed = priceShape(shape, sheet.dims, sheet.feet_per_px, cond);
    this.shapes.push(shape);
    // a wall reports the height its area was priced at, and whose it is,
    // as every other operation that reports a wall does
    if (measure_role === "surface_area") return this.wallResult(shape);
    return { id: shape.id, computed: shape.computed };
  }

  /** The wall `shape_id`, or a UserError if it is not a wall. */
  wall(shapeId) {
    const shape = this.shape(shapeId);
    if (shape.measure_role !== "surface_area") {
      throw new UserError(`Measurement "${shapeId}" is not a wall; only a wall carries a height.`);
    }
    return shape;
  }

  /**
   * A height argument in the project's display units, as internal feet.
   * 0 is a height. Absent, non-numeric, negative or non-finite is not.
   */
  heightArg(value, what) {
    const n = nonNegativeOrNull(value);
    if (n == null) {
      throw new UserError(
        `Provide ${what} as a number of ${heightUnit(this.units)}, 0 or more ` +
        `(got ${JSON.stringify(value)}).`,
      );
    }
    return heightInputToFeet(n, this.units);
  }

  /** What a wall reports about its height after an edit. */
  wallResult(shape) {
    const { height_ft, source } = resolveWallHeight(shape, this.condition(shape.condition_id));
    return { id: shape.id, computed: shape.computed, height_ft, height_source: source };
  }

  /**
   * Set one wall's own height, in the project's display units. 0 is a
   * height: the wall keeps its length and has no wall area.
   */
  set_measurement_height({ shape_id, height }) {
    const shape = this.wall(shape_id);
    const sheet = this.sheet(shape.sheet_id);
    const cond = this.condition(shape.condition_id);
    const feet = this.heightArg(height, "a wall height");
    const next = setWallHeight(shape, feet, sheet, cond);
    this.shapes = this.shapes.map((s) => (s.id === shape_id ? next : s));
    return this.wallResult(next);
  }

  /** Put a wall back on its condition's height. */
  clear_measurement_height({ shape_id }) {
    const shape = this.wall(shape_id);
    const sheet = this.sheet(shape.sheet_id);
    const cond = this.condition(shape.condition_id);
    const next = clearWallHeight(shape, sheet, cond);
    this.shapes = this.shapes.map((s) => (s.id === shape_id ? next : s));
    return this.wallResult(next);
  }

  /**
   * Change a condition's default wall height, in display units. The walls
   * that follow it re-price; walls with a height of their own do not.
   */
  set_condition_height({ condition_id, height }) {
    this.condition(condition_id);
    const feet = this.heightArg(height, "a condition height");
    const res = changeConditionHeight(this.conditions, this.shapes, condition_id, feet, this.sheets);
    this.conditions = res.conditions;
    this.shapes = res.shapes;
    return { condition_id, height_ft: feet };
  }

  duplicate_measurement({ shape_id }) {
    const shape = this.shape(shape_id);
    const sheet = this.sheet(shape.sheet_id);
    const made = duplicateShape(shape, sheet, this.conditions);
    this.shapes.push(...made);
    return { ids: made.map((s) => s.id) };
  }

  /** Everything the canvas would show about the measurements on a sheet. */
  list_measurements({ sheet_id } = {}) {
    const condById = new Map(this.conditions.map((c) => [c.id, c]));
    return this.shapes
      .filter((s) => (sheet_id ? s.sheet_id === sheet_id : true))
      .map((s) => {
        const cond = condById.get(s.condition_id);
        // the height a wall was priced at, and whose it is
        const wall = s.measure_role === "surface_area" ? resolveWallHeight(s, cond) : null;
        return {
          id: s.id,
          sheet_id: s.sheet_id,
          finish_tag: cond?.finish_tag,
          measure_role: s.measure_role,
          label: s.label,
          computed: s.computed,
          ...(wall ? { height_ft: wall.height_ft, height_source: wall.source } : {}),
          describe: describeShape(s, cond),
        };
      });
  }

  // -- reporting -----------------------------------------------------------

  report() {
    const rows = rollUpConditions(this.conditions, this.shapes);
    return {
      project_name: this.projectName,
      units: this.units,
      conditions: rows,
      by_sheet: rollUpBySheet(this.conditions, this.shapes),
      totals: grandTotals(rows),
    };
  }

  // -- persistence ---------------------------------------------------------

  save() {
    return buildTakeoffDocument({
      projectName: this.projectName,
      units: this.units === "metric" ? "metric" : undefined,
      sheets: this.sheets,
      conditions: this.conditions,
      shapes: this.shapes,
    });
  }

  static load(raw) {
    const { doc, notes } = parseTakeoffDocument(raw);
    const { shapes, healed } = healDocument(doc);
    const session = new Session({
      projectName: doc.project_name,
      units: doc.units,
      sheets: doc.sheets,
      conditions: doc.conditions,
      shapes,
    });
    return { session, notes, healed };
  }
}
