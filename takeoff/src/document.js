// Persistence: the saved takeoff document.
//
// A saved file is the project. It is read back by this engine, by the agent
// API, and by other people's tooling, so the key set is a contract: additive,
// omit-when-empty, and stable. `TAKEOFF_SCHEMA` is its first key.
//
// Two rules that have cost us before:
//   1. Round-tripping must not change a number. Save then load then roll up
//      has to produce exactly what rolling up produced before the save.
//   2. A file written by an older build must load without its quantities
//      moving. Fields gained since are absent, not wrong.

import { TAKEOFF_SCHEMA } from "./constants.js";
import { priceShape, needsMetrics, resolveWallHeight } from "./pricing.js";
import { repairConditionMultipliers } from "./multiplier.js";
import { validateShape, validateCondition, isHeightSource } from "./model.js";
import { numOrNull, round2 } from "./num.js";

/** The condition keys a saved document carries. */
const CONDITION_KEYS = [
  "id", "finish_tag", "color", "fill", "hatch", "multiplier", "waste_pct",
  "height_ft", "rise_ft", "drop_ft", "thickness_in", "materials", "created_at",
];

/** The shape keys a saved document carries. */
const SHAPE_KEYS = [
  "id", "sheet_id", "condition_id", "measure_role", "verts_norm",
  "verts_norm_voids", "computed", "label", "height_ft", "height_source",
  "rise_ft", "drop_ft", "cuts_shape_id", "origin",
];

const pick = (obj, keys) => {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
};

/**
 * One shape as it is written to disk. A wall on its condition's height has
 * no height of its own, so a leftover `height_ft` is not written: on disk it
 * could only be misread as one.
 */
function serializeShape(s) {
  const out = pick(s, SHAPE_KEYS);
  if (out.measure_role === "surface_area" && out.height_source === "condition") {
    delete out.height_ft;
  }
  return out;
}

/**
 * Bring one wall's height fields to the current contract at load, WITHOUT
 * moving any number it carries.
 *
 *   - an unknown `height_source`, or "override" with no usable height, is
 *     read as a record that names no source (and the operator is told);
 *   - "condition" drops a leftover `height_ft`, which is not meaningful;
 *   - a record with no source (written before the field existed) gets the
 *     source the build that wrote it used: its own `height_ft` when that is
 *     a positive number, the condition's otherwise;
 *   - and for that last case only, the stored area is checked against the
 *     height just decided on. If they disagree, the stored area is what the
 *     operator has been looking at, so the height it implies becomes the
 *     wall's own and the operator is told. Otherwise the next recalibration
 *     or condition change would quietly re-price the wall.
 *
 * @returns {{ shape: object, note: string | null }}
 */
export function migrateWallHeight(shape, cond) {
  let s = { ...shape };
  const notes = [];

  if (s.height_source !== undefined && !isHeightSource(s.height_source)) {
    notes.push(`unknown height source ${JSON.stringify(s.height_source)}`);
    delete s.height_source;
  }
  if (s.measure_role !== "surface_area") {
    return { shape: s, note: notes.length ? `Measurement ${s.id}: ${notes.join("; ")}.` : null };
  }
  if (s.height_source === "override") {
    const own = numOrNull(s.height_ft);
    if (own == null || own < 0) {
      notes.push(`its own height ${JSON.stringify(s.height_ft)} is not a height`);
      delete s.height_source;
    } else {
      s.height_ft = own;
    }
  }
  if (s.height_source === "condition") {
    delete s.height_ft;
  } else if (s.height_source === undefined) {
    const { height_ft, source } = resolveWallHeight(s, cond);
    if (source === "override") s = { ...s, height_ft, height_source: "override" };
    else {
      delete s.height_ft;
      s.height_source = "condition";
    }
    const c = s.computed || {};
    const lf = numOrNull(c.perimeter_lf);
    const area = numOrNull(c.area_sf);
    if (lf != null && lf > 0 && area != null) {
      // area is LF x height from the UNROUNDED length, and perimeter_lf is
      // rounded to the cent: allow for that, and nothing more
      const tol = 0.005 * height_ft + 0.011;
      if (Math.abs(area - lf * height_ft) > tol) {
        const implied = Math.round((area / lf) * 1e4) / 1e4;
        s = { ...s, height_ft: implied, height_source: "override" };
        notes.push(
          `stored ${round2(area)} SF over ${round2(lf)} LF was priced at ${implied} ft, ` +
          `not the ${height_ft} ft its record names; kept at ${implied} ft as its own height`,
        );
      }
    }
  }
  return { shape: s, note: notes.length ? `Wall ${s.id}: ${notes.join("; ")}.` : null };
}

/** Serialize the in-memory project into the saved document shape. */
export function buildTakeoffDocument({
  projectName = "",
  units,
  sheets = [],
  conditions = [],
  shapes = [],
} = {}) {
  return {
    schema: TAKEOFF_SCHEMA,
    project_name: projectName,
    ...(units === "metric" ? { units: "metric" } : {}),
    sheets: sheets.map((s) => ({
      sheet_id: s.sheet_id,
      dims: { w: s.dims.w, h: s.dims.h },
      feet_per_px: s.feet_per_px ?? null,
      ...(s.scale_source ? { scale_source: s.scale_source } : {}),
      ...(s.scale_confirmed === false ? { scale_confirmed: false } : {}),
    })),
    conditions: conditions.map((c) => pick(c, CONDITION_KEYS)),
    shapes: shapes.map(serializeShape),
  };
}

/**
 * Read a saved document back.
 *
 * @returns {{ doc: object, notes: string[] }} `notes` carries anything the
 *   operator has to be told about -- a repaired value, a dropped record.
 */
export function parseTakeoffDocument(raw) {
  const notes = [];
  if (!raw || typeof raw !== "object") {
    return { doc: emptyDocument(), notes: ["File is not a takeoff document."] };
  }
  if (raw.schema !== TAKEOFF_SCHEMA) {
    notes.push(`Unexpected schema "${raw.schema}" - loading anyway.`);
  }

  const sheets = (raw.sheets || []).map((s) => ({
    sheet_id: s.sheet_id,
    dims: { w: Number(s.dims?.w) || 0, h: Number(s.dims?.h) || 0 },
    feet_per_px: s.feet_per_px ?? null,
    scale_source: s.scale_source,
    scale_confirmed: s.scale_confirmed !== false,
  }));

  const { conditions, repaired } = repairConditionMultipliers(
    (raw.conditions || []).map((c) => pick(c, CONDITION_KEYS)),
  );
  if (repaired.length) {
    notes.push(`Repaired ${repaired.length} condition multiplier(s).`);
  }
  for (const c of conditions) {
    const errs = validateCondition(c);
    if (errs.length) notes.push(`Condition ${c?.id}: ${errs.join("; ")}`);
  }

  const condById = new Map(conditions.map((c) => [c?.id, c]));
  const shapes = [];
  for (const s of raw.shapes || []) {
    if (!s || typeof s !== "object") {
      notes.push("Dropped a measurement: shape is not an object");
      continue;
    }
    const { shape: kept, note } = migrateWallHeight(pick(s, SHAPE_KEYS), condById.get(s.condition_id));
    if (note) notes.push(note);
    const errs = validateShape(kept);
    if (errs.length) {
      notes.push(`Dropped a measurement: ${errs.join("; ")}`);
      continue;
    }
    shapes.push(kept);
  }

  return {
    doc: {
      schema: TAKEOFF_SCHEMA,
      project_name: raw.project_name || "",
      units: raw.units === "metric" ? "metric" : undefined,
      sheets,
      conditions,
      shapes,
    },
    notes,
  };
}

export function emptyDocument() {
  return {
    schema: TAKEOFF_SCHEMA,
    project_name: "",
    units: undefined,
    sheets: [],
    conditions: [],
    shapes: [],
  };
}

/**
 * Load-time heal. A shape that ARRIVES without `computed` -- an import that
 * carried geometry only -- draws fine but reads as 0 in every summer and
 * silently zeroes its condition's totals. Price those, and only those.
 *
 * @returns {{ shapes: any[], healed: number }}
 */
export function healDocument(doc) {
  const sheetById = new Map((doc.sheets || []).map((s) => [s.sheet_id, s]));
  const condById = new Map((doc.conditions || []).map((c) => [c.id, c]));
  let healed = 0;
  const shapes = (doc.shapes || []).map((s) => {
    if (!needsMetrics(s)) return s;
    const sheet = sheetById.get(s.sheet_id);
    if (!sheet || !sheet.feet_per_px) return s;
    healed += 1;
    return {
      ...s,
      computed: priceShape(s, sheet.dims, sheet.feet_per_px, condById.get(s.condition_id)),
    };
  });
  return { shapes, healed };
}

/** Serialize to the JSON text that actually lands on disk. */
export const toJson = (doc) => JSON.stringify(doc, null, 2);

/** Parse JSON text from disk and run it through `parseTakeoffDocument`. */
export function fromJson(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { doc: emptyDocument(), notes: [`Could not parse the file: ${e.message}`] };
  }
  return parseTakeoffDocument(raw);
}
