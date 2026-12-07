// Recalibration: what happens to a sheet's stored quantities when its scale
// changes.
//
// Geometry does NOT move. `verts_norm` is normalized to the sheet frame and
// is the source of truth; changing the scale changes only what those
// vertices are worth. Counts are untouched -- a count is not a dimension.
// Stated values (a wall's own height, a run's own legs) are not measured off
// the drawing and do not change either.

import { priceShape } from "./pricing.js";

/**
 * Reprice one sheet's shapes for a new scale, as a unit.
 *
 * Every dimensional shape is priced again from its geometry. There is
 * deliberately no shortcut that rescales the cached numbers by the ratio of
 * the two scales: the cache is not linear in the scale (a plan area goes with
 * its square, a run's vertical legs not at all), and it is rounded, so
 * rescaling it compounds error with every recalibration. Pricing walks each
 * ring once, which is cheap next to anything that draws it.
 *
 * @param shapes        every shape on the sheet
 * @param dims          the sheet's logical image size
 * @param feetPerPx     the NEW scale
 * @param conditions    all conditions (for the defaults a shape inherits)
 * @param _prevFeetPerPx the scale being replaced. Accepted for callers that
 *                       pass it; not needed, because nothing is derived
 *                       from the old numbers.
 */
export function repriceSheet(shapes, dims, feetPerPx, conditions, _prevFeetPerPx = null) {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const conds = new Map((conditions || []).map((c) => [c.id, c]));
  const price = (s) => priceShape(s, dims, feetPerPx, conds.get(s.condition_id));

  return shapes.map((shape) => {
    if (shape.measure_role === "count") return shape;

    const next = { ...shape, computed: price(shape) };

    // A deduct that was reconciled into a parent carries the parent's frozen
    // pre-cut snapshot, so deleting the deduct can put the parent back. That
    // snapshot holds quantities too, and they are priced at the scale of the
    // moment: re-price them from the snapshot's own geometry, as the parent
    // (same role, same condition, same stated values) would be.
    const prevSnap = shape.origin?.parent_prev;
    const parent = prevSnap && byId.get(shape.cuts_shape_id);
    if (prevSnap && parent) {
      const uncut = {
        ...parent,
        verts_norm: prevSnap.verts_norm,
        verts_norm_voids: prevSnap.verts_norm_voids,
      };
      next.origin = { ...shape.origin, parent_prev: { ...prevSnap, computed: price(uncut) } };
    }
    return next;
  });
}

/**
 * The shapes on a sheet that a recalibration would change. Used to warn
 * before a destructive recalibrate and to decide whether the change is worth
 * a journal entry at all.
 */
export function shapesAffectedByRecalibration(shapes, sheetId) {
  return (shapes || []).filter(
    (s) => s.sheet_id === sheetId && s.measure_role !== "count",
  );
}
