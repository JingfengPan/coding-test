// The editing operations an estimator performs on measurements after they
// exist: copy, duplicate, paste, change a wall's height, change a
// condition's default, convert a measurement from one role to another, and
// undo a cut-out.
//
// Every operation here returns NEW records; nothing mutates in place. The
// caller owns the shape list.

import { priceShape, resolveWallHeight } from "./pricing.js";
import { mintId } from "./model.js";

/**
 * What a wall states about its own height, made explicit, for a copy to
 * carry. A wall with a height of its own (0 included) carries it; a wall on
 * its condition carries only that fact, so it keeps following whichever
 * condition it lands on.
 */
function ownHeightFields(shape) {
  if (shape.measure_role !== "surface_area") return {};
  // the condition does not enter into WHETHER a wall has its own height
  const { height_ft, source } = resolveWallHeight(shape, undefined);
  return source === "override"
    ? { height_ft, height_source: "override" }
    : { height_source: "condition" };
}

/**
 * The vertical legs a linear run states for itself. A DERIVED run (a base
 * minted from a room's perimeter) is a floor-level line by construction and
 * never takes its condition's legs. Its derivation does not travel with a
 * copy, so the copy states "no legs" outright -- otherwise the copy would
 * quietly pick up the condition's rise and drop and measure longer than the
 * run it was copied from.
 */
function ownLegFields(shape) {
  if (shape.measure_role !== "linear") return {};
  if (shape.origin?.derived) return { rise_ft: 0, drop_ft: 0 };
  return {
    ...(shape.rise_ft != null ? { rise_ft: shape.rise_ft } : {}),
    ...(shape.drop_ft != null ? { drop_ft: shape.drop_ft } : {}),
  };
}

/**
 * Lift a shape onto the clipboard. The clipboard entry is deliberately not a
 * whole shape: ids, provenance and cut-out links do not travel with a copy.
 * What the shape states about itself does -- a wall's own height, a run's
 * own legs -- because that is not measured off the drawing.
 */
export function copyShape(shape) {
  if (!shape) return null;
  return {
    condition_id: shape.condition_id,
    measure_role: shape.measure_role,
    verts_norm: shape.verts_norm.map((v) => [...v]),
    verts_norm_voids: (shape.verts_norm_voids || []).map((r) => r.map((v) => [...v])),
    label: shape.label,
    from_sheet: shape.sheet_id,
    ...ownHeightFields(shape),
    ...ownLegFields(shape),
  };
}

/** Furthest a nudged copy may reach on the sheet, in normalized units. */
const NUDGE_MAX = 0.999;

/**
 * How far to nudge a same-sheet paste so it is visible, per axis. The copy
 * moves as ONE rigid piece -- outer ring and voids by the same amount -- so
 * it measures exactly what the original measured. It goes `offset` down and
 * right when that keeps it on the sheet, up or left when that does instead,
 * and otherwise as far as the sheet allows (0 for a shape spanning the
 * axis). Clamping each vertex separately would squash a shape near an edge
 * and quietly change its quantity.
 */
function nudgeFor(rings, offset) {
  const axis = (i) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const ring of rings) {
      for (const v of ring) {
        lo = Math.min(lo, v[i]);
        hi = Math.max(hi, v[i]);
      }
    }
    if (!Number.isFinite(lo)) return 0;
    if (hi + offset <= NUDGE_MAX) return offset;   // the usual case
    if (lo - offset >= 0) return -offset;          // against the far edge
    // too wide for a full nudge either way: use the larger gap left
    const after = NUDGE_MAX - hi;
    const before = lo;
    if (after <= 0 && before <= 0) return 0;
    return after >= before ? after : -before;
  };
  return [axis(0), axis(1)];
}

/**
 * Drop clipboard entries onto a sheet.
 *
 * Pasting onto the SAME sheet nudges the copy so it is visible; pasting onto
 * another sheet keeps the same relative position. Either way the copy is
 * priced from its geometry against the TARGET sheet's scale: lengths are
 * re-measured, stated values (a wall's own height) are kept.
 */
export function pasteShapes(clipboard, target, conditions, offset = 0.03) {
  const conds = new Map((conditions || []).map((c) => [c.id, c]));
  return (clipboard || []).map((entry) => {
    const sameSheet = entry.from_sheet === target.sheet_id;
    const rings = [entry.verts_norm, ...(entry.verts_norm_voids || [])];
    const [dx, dy] = sameSheet ? nudgeFor(rings, offset) : [0, 0];
    const move = (ring) => ring.map(([x, y]) => [x + dx, y + dy]);
    const verts = move(entry.verts_norm);
    const voids = (entry.verts_norm_voids || []).map(move);
    const shape = {
      id: mintId("shp"),
      sheet_id: target.sheet_id,
      condition_id: entry.condition_id,
      measure_role: entry.measure_role,
      verts_norm: verts,
      ...(voids.length ? { verts_norm_voids: voids } : {}),
      ...(entry.label ? { label: entry.label } : {}),
      ...(entry.height_source ? { height_source: entry.height_source } : {}),
      ...(entry.height_ft != null ? { height_ft: entry.height_ft } : {}),
      ...(entry.rise_ft != null ? { rise_ft: entry.rise_ft } : {}),
      ...(entry.drop_ft != null ? { drop_ft: entry.drop_ft } : {}),
      origin: { method: "manual", copied: true },
    };
    return {
      ...shape,
      computed: priceShape(shape, target.dims, target.feet_per_px, conds.get(shape.condition_id)),
    };
  });
}

/** Copy a shape and immediately paste it back onto its own sheet. */
export function duplicateShape(shape, sheet, conditions, offset = 0.03) {
  const entry = copyShape(shape);
  if (!entry) return [];
  return pasteShapes([entry], sheet, conditions, offset);
}

/**
 * Give one wall its own height.
 *
 * @param heightFt the height in internal FEET
 */
export function setWallHeight(shape, heightFt, sheet, cond) {
  if (shape.measure_role !== "surface_area") {
    throw new Error("Only a wall measurement carries a height.");
  }
  const h = Number(heightFt);
  if (!Number.isFinite(h) || h < 0) {
    throw new Error("A wall height must be a finite, non-negative number of feet.");
  }
  const next = { ...shape, height_ft: h, height_source: "override" };
  return { ...next, computed: priceShape(next, sheet.dims, sheet.feet_per_px, cond) };
}

/**
 * Put a wall back on its condition's height. The wall's own height is
 * REMOVED, not zeroed: "no height of its own" and "a height of 0" are
 * different states and a zero left behind would read as the second one.
 */
export function clearWallHeight(shape, sheet, cond) {
  if (shape.measure_role !== "surface_area") return shape;
  const { height_ft: _dropped, ...rest } = shape;
  const next = { ...rest, height_source: "condition" };
  return { ...next, computed: priceShape(next, sheet.dims, sheet.feet_per_px, cond) };
}

/**
 * Change a condition's default wall height and re-flow the walls that follow
 * it. A wall that states its own height does not follow it and is returned
 * untouched. Sheets are keyed by id so each wall reprices against its own
 * scale.
 */
export function changeConditionHeight(conditions, shapes, conditionId, heightFt, sheets) {
  const h = Number(heightFt);
  if (!Number.isFinite(h) || h < 0) {
    throw new Error("A condition height must be a finite, non-negative number of feet.");
  }
  const nextConditions = conditions.map((c) =>
    c.id === conditionId ? { ...c, height_ft: h } : c,
  );
  const condById = new Map(nextConditions.map((c) => [c.id, c]));
  const sheetById = new Map((sheets || []).map((s) => [s.sheet_id, s]));

  const nextShapes = shapes.map((s) => {
    if (s.condition_id !== conditionId) return s;
    if (s.measure_role !== "surface_area") return s;
    if (resolveWallHeight(s, condById.get(s.condition_id)).source === "override") return s;
    const sheet = sheetById.get(s.sheet_id);
    if (!sheet || !sheet.feet_per_px) return s;
    return {
      ...s,
      computed: priceShape(s, sheet.dims, sheet.feet_per_px, condById.get(s.condition_id)),
    };
  });

  return { conditions: nextConditions, shapes: nextShapes };
}

/**
 * Move a measurement to a different condition. The measurement keeps its
 * geometry and its own stated values; what it inherits changes.
 */
export function reassignCondition(shape, conditionId, sheet, conditions) {
  const conds = new Map((conditions || []).map((c) => [c.id, c]));
  const next = { ...shape, condition_id: conditionId };
  return {
    ...next,
    computed: priceShape(next, sheet.dims, sheet.feet_per_px, conds.get(conditionId)),
  };
}

/**
 * Delete a deduct that was reconciled into a parent, and put the parent back
 * the way it was before the cut. The parent's pre-cut state was frozen onto
 * the deduct at cut time precisely so this can work after the undo journal
 * is gone.
 *
 * @returns {{ shapes: any[], restored: string | null }}
 */
export function deleteCutout(shapes, deductId) {
  const deduct = shapes.find((s) => s.id === deductId);
  if (!deduct) return { shapes, restored: null };
  const snap = deduct.origin?.parent_prev;
  const parentId = deduct.cuts_shape_id;
  const out = shapes.filter((s) => s.id !== deductId);
  if (!snap || !parentId) return { shapes: out, restored: null };
  return {
    shapes: out.map((s) =>
      s.id === parentId
        ? {
            ...s,
            verts_norm: snap.verts_norm,
            verts_norm_voids: snap.verts_norm_voids,
            computed: snap.computed,
          }
        : s,
    ),
    restored: parentId,
  };
}
