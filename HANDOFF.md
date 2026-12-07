# Handoff

## Summary

**Takeoff (A).** The record already had per-wall height (`height_source`,
`setWallHeight`/`clearWallHeight`). But the pricer, save format,
copy/paste, reports and API did not follow it, and a stated 0 fell back to
the condition's height everywhere. The feature is finished (T1–T5, T11),
including loading older projects without moving a number. T6–T10 fix
defects outside the feature that produced wrong numbers:
- recalibration scaled areas linearly;
- an imported 1:N scale was 2× and posed as another standard scale;
- a duplicate near the sheet edge was squashed;
- an unscaled trace was stored as a measured 0;
- excess deducts ordered negative quantities.

The suite went from 98 to 201 tests, all passing. One thing needs a team
decision before shipping: projects already saved with an imported scale
(A16).

**CAD (B).** Not started yet.

## Findings

Grouped by the commit that fixes them. "Baseline" = commit `0b612e4`,
checked in a clean copy. *Not in the brief* = found while working on
something else. Unless a finding says otherwise, the example wall is
30 LF (300 px at 0.1 ft/px) in a condition 9 ft high, so it measures
270 SF at the condition's height.

### Assessment A: takeoff

**T1 — the wall-height rule**

> **A1. A stated wall height of 0 falls back to the condition's height.**
> `wallHeightFt` was `Number(own) || Number(cond)`, and ignored
> `height_source`.
> **Found:** reading `pricing.js` against "a stated height of zero is a
> stated height".
> **Confirmed:** `setWallHeight(wall, 0)` on a 30 LF wall gave 270 SF
> (30 × 9).

> **A2. A wall measuring 0 SF is re-priced on load.**
> `needsMetrics` used `!c.area_sf` for walls (other roles use `== null`),
> so heal treated a measured 0 as missing.
> **Found:** comparing roles in `needsMetrics`.
> **Confirmed:** it returned `true` for `{area_sf: 0, perimeter_lf: 30}`.

> **A3. Clearing a wall's height wrote `height_ft: 0` instead of removing it.**
> The record now said "0", not "no height of its own". The pricer (`||`)
> still used the condition's 9 ft, but the readout (`??`) quoted the
> stored 0.
> **Found:** reading `clearWallHeight`.
> **Confirmed:** on the baseline, a cleared 30 LF wall read `270.00 SF wall
> (30.00 LF x 0.00 ft)`, i.e. 30 × 0 = 270, which is impossible.

> **A4. Changing a condition's height re-priced walls with their own height.**
> **Found:** reading `changeConditionHeight`.
> **Confirmed:** a wall stated at 0 jumped to the new height. A test now
> requires overridden walls to come back as the same objects.

**T2 — save and load**

> **A5. `height_source` was not saved.** It was missing from `SHAPE_KEYS`.
> **Found:** comparing `SHAPE_KEYS` with `model.js`.
> **Confirmed:** a round trip of a 0 ft wall lost the source.

> **A6. Saving `height_source` would have made a bad value drop the whole measurement.** (prevented)
> The loader drops any shape that fails `validateShape`. On the baseline
> this never fired, because `pick` stripped the field first (A5).
> **Found:** following validation while fixing A5.
> **Confirmed:** on the baseline, a wall with `height_source: "sideways"`
> loads. A test pins that it still loads, repaired, with a note.

> **A7. A `null` entry in `shapes` crashed the loader.** *(Not in the brief.)*
> **Confirmed:** on the baseline, `parseTakeoffDocument({ shapes: [null] })`
> throws.

**T3 — what a copy carries**

> **A8. Copy, paste and duplicate lose a stated 0 and never carry `height_source`.**
> They used `shape.height_ft ? …`.
> **Found:** reading them for "a height of its own travels".
> **Confirmed:** a pasted 0 ft wall came out at 270 SF.

> **A9. Duplicating a derived floor-level run makes it longer.** *(Not in the brief.)*
> `origin` doesn't travel, so the copy is no longer "derived" and picks up
> the condition's rise and drop.
> **Found:** reading `copyShape` beside `linearVerticalFt`.
> **Confirmed:** a derived 40 LF run, in a condition with rise 2 ft and
> drop 8 ft, duplicated to 50 LF (40 + 2 + 8: the copy took the legs).

**T4 — reports**

> **A10. Each wall report worked out its height on its own, so it could quote a height different from the area beside it.**
> The CSV and `list_measurements` always used the condition's height. The
> breakdown used `||`, and the readout ignored the source. None of them
> said where the height came from.
> **Found:** reading how each of the four surfaces the brief lists gets
> its height.
> **Confirmed:** for a 30 LF wall with its own 12 ft on the baseline:
> - the CSV row read Length 30, Height 9, Wall 360. The area was priced
>   at the wall's own 12 ft (30 × 12 = 360), but the row quotes 9 ft,
>   and 30 × 9 is 270;
> - a `list_measurements` row said 9 ft while its `describe` said 12 ft;
> - the breakdown gave `h: 9` for a 0 ft wall.

**T5 — the agent's tool surface**

> **A11. The API refuses a height of 0, and fails on bad input with the wrong error.**
> `if (!height) throw`. Bad input gave a plain `Error`, not the promised
> `UserError`, and clear on a floor silently "succeeded".
> **Found:** reading `api.js` against its own header rules.
> **Confirmed:** on the baseline: 0 refused; "abc", −3 and a floor gave a
> plain `Error`.

> **A12. A height passed to `commit_measurement` was not checked.**
> **Confirmed:** a floor committed with `height_ft: 12` was stored as an
> override.

> **A13. `commit_measurement` stored what it couldn't honestly price.**
> **Confirmed:** on the baseline:
> - `measure_role: "bogus"` was listed at 59.84 SF but never reached the
>   roll-up, and was dropped on reload;
> - a 2-point floor was stored as a measured 0 SF.

**T6 — recalibration**

> **A14. Recalibrating scaled floor areas linearly.**
> When the old scale is known (via the API, whenever the sheet already
> had a scale), a "fast path"
> multiplied cached areas by the ratio, not the ratio². It also scaled
> runs' fixed vertical legs.
> **Found:** the supplied "quadruples" test never passes the old scale,
> so it never ran that path.
> **Confirmed:** recalibrating demo sheet A101 from 1/8" to 1/4"
> halves the feet per pixel, so lengths ×0.5 and areas ×0.25. Its
> 1256.64 SF floor should become 1256.64 × 0.25 = 314.16 SF, but it
> became 628.32 SF (× 0.5). The new tests fail 7 of 8 on the baseline.

> **A15. The cut-out's pre-cut snapshot was not re-priced on recalibration.**
> Deleting the cut-out after a rescale restored old-scale numbers.
> **Confirmed:** `parent_prev.computed` stayed at 598.4 SF across the
> rescale.

**T7 — the ratio scale input**

> **A16. `scaleFromRatio` is 2× (4× areas), and the result passes as another standard scale.**
> It divided by 72 pt/in, not 144 px/in. Twice 1:50 is exactly 1:100, so
> the agent reported an imported 1:50 sheet as "1:100".
> **Found:** reading the three scale inputs side by side.
> **Confirmed:**
> - note 0.028935 vs import 0.057870 ft/px; by hand 50 / 12 / 144 =
>   0.028935;
> - the same 800 × 500 px room measured 334.90 SF through the note and
>   1,339.59 SF through the import, exactly 4×;
> - a calibrated 10 m wall agrees with the corrected import;
> - the new tests fail 7 of 8 on the baseline.

**T8 — the paste nudge**

> **A17. Duplicating near the sheet edge squashes the copy.** *(Not in the brief.)*
> Each vertex was clamped to 0.999 separately.
> **Found:** reading `pasteShapes`.
> **Confirmed:** on a 1000 × 1000 px sheet at 0.1 ft/px, a room from
> x 0.90 to 0.99 and y 0.10 to 0.30 is 90 × 200 px = 9 × 20 ft = 180 SF.
> The +0.03 nudge moved its left edge to 0.93, but its right edge
> (0.99 + 0.03 = 1.02) was clamped to 0.999. The copy is 6.9 × 20 ft =
> 138 SF. All 6 near-edge tests fail on the baseline.

**T9 — a sheet with no scale**

> **A18. A trace on an unscaled sheet is stored as a measured 0.**
> `Number(feetPerPx) || 0`. It read "0.00 SF", and because 0 isn't a gap,
> heal never priced it once a scale arrived.
> **Found:** the brief's "no measurement yet is a different thing".
> **Confirmed:** a room committed unscaled was stored as 0 SF. After
> save, adding a scale in the file and reload: `healed: 0`. The new tests
> fail 6 of 9 on the T8 code.

**T10 — deducts with no floor to cut**

> **A19. Deducts larger than their floor roll up to a negative order.** *(Not in the brief.)*
> Deducts were subtracted from the condition's floor across sheets, with
> no floor at 0.
> **Found:** reading `rollup.js` for impossible numbers.
> **Confirmed:** on the baseline:
> - a condition with 10% waste holding only a 40 SF deduct gave
>   `floor_sf -40`, order −44 (−40 × 1.1) and `sy_net -4.89` (−44 / 9);
> - a 100 SF floor on sheet A with a 40 SF deduct on sheet B gave
>   by-sheet rows A 100 and B −40.
>
> The new tests fail 7 of 9.

**T11 — what committing a wall reports**

> **A20. `commit_measurement` reported a wall's area but not its height or source.**
> The brief requires the agent surface to say both. Set, clear and list
> already did.
> **Found:** re-reading every API operation after T10.
> **Confirmed:** a wall committed at 0 returned only `{ id, computed }`.
> The new tests fail 2 of 3.

### Assessment B: CAD

Not started.

## Root causes

Each finding is listed once, under its main cause.

- **"Truthy" used to mean "present"** (A1, A2, A3, A8). `||`, `!x` and
  `x ? …` treat 0 as missing. That was harmless until the feature made 0
  a real height. `numOrNull` and the linear run's legs already did it
  right. A8 also lost `height_source` because copy works from a field
  list (see below), so its fix had to deal with both.
- **A field added to the record but not to the code that acts on it**
  (A4, A5, A6). `height_source` reached `constants.js`, `model.js` and
  validation. But save left it out (A5), and a condition change never
  asked whether a wall had its own height (A4). A6 is the same gap seen
  from validation: it had never met real input, because the loader
  stripped the field first.
- **Copy rebuilds the record from a field list** (A9). Anything the price
  depends on and the list leaves out is lost: here, a derived run's "no
  legs". The rule for both A8 and A9: a copy carries what was stated, and
  re-measures what comes off the drawing.
- **The same rule written in several places** (A10, A16, A20). The four
  reports each had their own height rule, and `commit_measurement` was
  left out when the others were aligned. The ratio input did its own
  arithmetic instead of using the shared `ratio()`. Only the shared
  versions were right. A16 was disguised because 5 of the 9 metric
  scales double into another standard scale.
- **The cache treated as the truth** (A14, A15). Cached numbers were
  rescaled linearly and the snapshot was copied, against "geometry is the
  source of truth".
- **Boundary code written for well-formed input** (A7, A11, A12, A13).
  The loader crashed on a `null` entry. The API refused a 0 (`!height`),
  threw plain `Error`s instead of the promised `UserError`, and accepted
  records the same engine drops on reload.
- **"Missing" written down as 0** (A18). `Number(feetPerPx) || 0` turns
  no scale into a scale of 0. This is the mirror image of the first
  cause, breaking the same rule from the brief from the other side.
- **An edit applied per vertex that should apply per shape** (A17).
  Clamping each vertex on its own deforms the shape near an edge. A move
  has to be one offset for the whole shape.
- **A subtraction that assumed it fits** (A19). Nothing checked that a
  deduct had a floor to cut.
- **Look-alikes that differ:**
  - **A1 and A2** look alike: both read a wall's 0 as "missing" (`||` in
    one, `!x` in the other), and both end with a 0 ft wall priced at the
    condition's height. But they fail at different moments, in different
    code:
    - A1 is the pricer choosing the height, so the number is wrong the
      moment the wall is priced;
    - A2 is the load-time heal choosing what to re-price. A 0 SF wall
      saved correctly is treated as never measured, thrown away on
      reopen and re-priced. Through A1, that re-price gave 270 SF.

    They are separate fixes in separate code. Fixing A2 alone leaves the
    pricer wrong. With A1 fixed, the re-price usually lands back on 0,
    but the heal is still overruling a stored number it must leave alone.
    T9's "not measured" test (`isMeasured`) also relies on 0 being read
    as a number.
  - **A14 and A15** look alike: both are recalibration leaving numbers
    that don't match the geometry at the new scale. But A14 is a wrong
    formula (areas scaled by the ratio, not the ratio²), while A15 is a
    step never done (the snapshot wasn't re-priced at all). Correcting
    the formula would not have touched the snapshot.

## Feature implementation

**Assessment A — per-wall height**

* **Already in place:**
  - the `height_source` vocabulary and validation;
  - `setWallHeight` (wrong only through A1);
  - `clearWallHeight` and the API set/clear (both wrong: A3, A11).
* **Implemented:**
  - one resolver, `resolveWallHeight → { height_ft, source }`, used by
    every pricer, edit and report (T1);
  - save and load of the source, and the reading of older files (T2);
  - copy, paste, duplicate and reassign carry the height (T3);
  - every report quotes the height used and its source (T4, T11);
  - the API accepts 0 and refuses bad input cleanly (T5);
  - T6–T10 fix defects outside the feature (see *Changes made*). Two
    touch it: T6's tests pin "recalibrating keeps a stated height", and
    T8 stops a duplicated wall changing length near the sheet edge.
* **What it had to reach, and why:**
  - the pricer, because it decides the number;
  - editing, because that's where the state changes;
  - persistence, because the two states must survive save, and older
    files must not move;
  - copy/paste, because the height must travel;
  - the four reports, because each had its own rule;
  - the API, because the agent states and commits heights through it.

  `reassignCondition` already kept the record's own fields, so it needed
  only tests.
* **Not implemented:** nothing in the feature that I know of.

**Assessment B — previewable placement**

* Not started.

## Changes made

By commit. Each fixes the findings under its heading above.

- **T1** (`pricing.js`, `editing.js`, `model.js`):
  - `resolveWallHeight`: `"override"` → the wall's own height, 0
    included; `"condition"` → the condition's, ignoring any leftover own
    height; no source → the older build's rule (*Assumptions*);
  - a missing or negative condition height gives 0, never NaN;
  - `needsMetrics` uses `== null`;
  - clear removes `height_ft`;
  - a condition change skips overridden walls.
- **T2** (`document.js`):
  - `height_source` is saved, and a "condition" wall is saved without a
    leftover `height_ft`;
  - `migrateWallHeight` runs at load: a bad source is repaired with a
    note, not dropped;
  - a `null` shape becomes a note.
- **T3** (`editing.js`):
  - the clipboard states the height explicitly: `{height_ft,
    "override"}` (0 included) or `{"condition"}`;
  - paste tests for presence, not truthiness;
  - a derived run is copied with `rise_ft: 0, drop_ft: 0`.
- **T4** (`pricing.js`, `rollup.js`, `exportCsv.js`, `api.js`): all four
  reports use the resolver and give the source.
  - The readout adds `, wall height` / `, condition height` after the
    existing `(… LF x … ft`.
  - The CSV wall schedule appends a `Height source` column, as its header
    contract allows.
  - Human-facing outputs say wall/condition; machine-facing ones use the
    record's override/condition.
- **T5** (`api.js`):
  - set/clear read heights through `heightInputToFeet`, accept 0 and
    numeric strings, throw `UserError` for anything else (including a
    non-wall), and return `height_ft` and `height_source`;
  - `commit_measurement` refuses, storing nothing: an unknown role, too
    few vertices (floor/deduct 3, wall/linear 2, count 1), a bad vertex,
    a height on a non-wall, or a bad height.
- **T6** (`recalibrate.js`):
  - removed the fast path: every shape and the cut-out snapshot are
    re-priced from geometry;
  - `prevFeetPerPx` is kept but ignored, so callers don't change.

  A correct fast path would need a rule per role and would still compound
  rounding. Full re-pricing measured 4.5 ms for 5,000 shapes.
- **T7** (`scale.js`): `scaleFromRatio` uses the shared `ratio()`. One
  line.
- **T8** (`editing.js`): a same-sheet paste moves rigidly, voids
  included. Per axis: +0.03 if it fits, else −0.03, else the larger gap.
  Cross-sheet pastes are not nudged.
- **T9** (`pricing.js`, `rollup.js`, `exportCsv.js`):
  - `priceShape` returns `{}` without a usable scale (counts are still 1);
  - new `isMeasured`, and `needsMetrics` is "not measured and enough
    vertices";
  - the readout says "not measured yet";
  - breakdown rows get `measured: false` and null quantities;
  - the CSV leaves the cells blank;
  - totals are unchanged.
- **T10** (`rollup.js`, `exportCsv.js`):
  - floors and deducts net per sheet (not per condition, so by-sheet rows
    add up to the condition), never below 0;
  - the deduct area that cut nothing is reported as `deduct_excess_sf`,
    only when > 0;
  - both roll-up CSVs append "Deduct over floor SF".
- **T11** (`api.js`): `commit_measurement` returns `height_ft` and
  `height_source` for a wall, as set/clear do. Other roles are unchanged.
- **Changed without being asked** (not in the brief, each a wrong or
  impossible number or a crash): A6, A7, A9, A17, A19. A18 is arguably in
  the brief.

## Verification

**Supplied tests:** 98, passing at every commit. They never use a height
of 0 or `height_source`, recalibrate with the old scale known, or price
through the ratio input.

**Tests I added:** 103 in all. The full suite passes at each of the 11
commits. The last column shows the new tests run against the old code:
the baseline, except T9 (run on the T8 code) and T11 (run on the T10
code).

| Commit | File | Tests | Pins | Run on the old code |
| --- | --- | --- | --- | --- |
| T1 | `wall-height` | 11 | stated 0 → 0 SF with length kept; condition walls re-price, own ones (12, 0) don't; clear ≠ 0; stale own height ignored; no NaN; heal keeps 0 SF; older records | can't run (imports the new resolver); probe showed each bug |
| T2 | `wall-height-persistence` | 13 | own/0/cleared survive save→JSON→load and still behave differently; what is written; whole report identical; older files: fixture loads silently, own height kept, mismatched area kept and noted, bad source repaired | not run; probe showed each bug |
| T3 | `wall-height-copy` | 12 | paste at 2× scale: 30→60 LF, own 12 ft and 0 ft kept; condition walls keep following; duplicate is identical; reassign keeps own height; `duplicate_measurement` keeps 0; derived run keeps 40 LF | not run; probe showed each bug |
| T4 | `wall-height-reports` | 7 | every surface, for every height state, quotes the expected height and source **and** its length × height = its area to the cent; CSV only grows at the end; metric | not run; probe showed each bug |
| T5 | `api-wall-height` | 12 | 0 accepted and survives condition change and reload; 9 bad heights and 11 bad commits each refused with a `UserError` and nothing changed; accepted commits reach the roll-up and reload with no notes | not run; probe showed each bug |
| T6 | `recalibrate-geometry` | 8 | old scale passed or not, same answer; area ×4 at 2×; legs fixed; own heights kept; equals fresh pricing after each step of a chain; cut-out restore at the new scale | 7 of 8 fail |
| T7 | `scale-doors` | 8 | note = import for every metric scale; 1:50 by hand; calibration agrees; 1:33 follows the formula; labelled "1:50", not "1:100" | 7 of 8 fail |
| T8 | `paste-nudge` | 11 | seven placements: duplicate has identical quantities and stays on the sheet; voids move with the room; usual nudge unchanged | 6 of 11 fail (the near-edge cases) |
| T9 | `unscaled-sheet` | 9 | every role and every kind of missing scale → `{}`; unmeasured ≠ measured 0; priced once scaled, including via reload; CSV and breakdown blank | 6 of 9 fail |
| T10 | `deduct-excess` | 9 | deduct-only orders 0 and reports 40 SF; normal netting unchanged; cross-sheet deduct reported; by-sheet rows sum to the condition; multiplier; cut-outs excluded; CSVs exact | 7 of 9 fail |
| T11 | `api-wall-height` (3 more, 15 in the file) | 3 | committing a wall at 0, at 12 and with no height reports that height and its source; it matches `list_measurements`; other roles return exactly `{ id, computed }` | 2 of 3 fail |

Tests that pass on the old code guard behaviour that was already right.

**Manual experiments:**
- probe scripts on a clean baseline copy produced every number in
  *Findings*;
- re-pricing 5,000 synthetic shapes took 4.5 ms on average (synthetic
  data, not a real drawing).

**Independent calculations:**
- 300 px × 0.1 = 30 LF; × 9 ft = 270 SF;
- 1:50 = 50 / 12 / 144 = 0.028935 ft/px;
- a 10 m wall at 1:50 is 1,133.86 px, and 32.808 ft / 1,133.86 px gives
  the same 0.028935;
- 1/8" → 1/4": area × 0.25, so 1256.64 → 314.16.

## Regressions considered

How each was checked: **(supplied)** = the 98 supplied tests, passing at
every commit; **(new test)** = a test I added to pin that the old
behaviour survives; **(reasoning)** = checked by reading the code, not
tested.

- **The fixture still loads with no notes.** Its walls have no source;
  they are read as "condition" silently. *(supplied, new test)*
- **Supplied expectations are unchanged:** editing (270 → 360, reassign
  at 14 ft), copy/paste, recalibration, the API, and the readout's
  `(… LF x … ft` text all still pass. *(supplied)*
- **Copies of runs and non-walls:**
  - a non-derived run copies its legs exactly as before *(new test)*;
  - a non-wall copy no longer carries `height_ft` *(new test)*. Nothing
    prices a non-wall by height *(reasoning)*.
- **Output shapes grow only additively:**
  - the CSVs append columns (wall schedule 7, roll-ups +1). Headers only
    grow at the end *(new test)*. Readers by column position are fine,
    and a column-count check would see the change *(reasoning: external
    spreadsheets can't be tested here)*;
  - set/clear/commit results gain two fields for walls. Other roles'
    results are exactly as before *(new test)*;
  - a measured breakdown row is unchanged *(new test)*. An unmeasured
    one has `null` where it had 0, and `5 + null = 5` keeps sums the
    same *(reasoning)*.
- **A stricter commit:**
  - valid commits are accepted as before *(supplied)*;
  - what it now refuses was priced as a fake 0 or dropped on reload
    *(reasoning, from A13's probe)*;
  - numeric-string heights are still accepted *(new test)*.
- **`repriceSheet`** keeps its signature *(supplied)*. A cut-out whose
  parent is on another sheet keeps its snapshot *(reasoning)*.
- **Numbers an estimator will see change** (intended):
  - a duplicate near an edge lands up or left. Elsewhere it is still
    +0.03, +0.03 *(new test)*;
  - a condition whose deducts exceeded its floor now reads 0, not
    negative *(new test)*;
  - a deduct on a sheet with less floor than the deduct no longer cuts
    another sheet's floor *(new test)*.

  A project with every deduct inside a floor on its own sheet is
  unchanged *(supplied, new test)*.
- **Unscaled sheets:** a caller outside the engine that reads
  `computed.area_sf` gets `undefined`, not 0. That is intended
  *(reasoning)*.
- **No import cycle:** `pricing.js` imports only `geometry`, `num` and
  `model` *(reasoning; the suite loading every module would also catch
  a broken cycle)*.

## Unresolved

- **Projects already saved with an imported ratio scale (A16). Needs a
  team decision before shipping.** Such sheets keep their 2× scale on
  load, because loading must not move numbers, so their quantities stay
  4× too large. They can't be detected (2 × 1:100 = 1:200 is also real).
  Next: list every sheet with `scale_source: "imported"` for someone to
  check against the drawing. About 30 minutes of script, plus review
  time. Material may already have been ordered from these numbers.
- **Stray deducts are still accepted (A19).** T10 reports them; refusing
  or warning at commit or reassign would change what the agent and
  editor accept. About an hour, once decided.
- **A deduct outside every floor outline** but within the sheet's floor
  total still cuts it. The roll-up works from totals; catching it needs
  a geometry test.
- **Forward compatibility (won't fix):** an older build opening a new
  file prices a stated 0 at the condition height (`||`). Worth telling
  users.
- **CAD:** not started.

## Assumptions

- **Older wall records (confirm before shipping).** With no source, a
  wall uses its own `height_ft` if it is > 0, else the condition's: what
  the old build priced. At load the stored area is checked against length
  × height (tolerance `0.005 × h + 0.011` SF, i.e. rounding only). On a
  mismatch, the implied height (4 dp) becomes the wall's own, with a note,
  so no later re-price moves it. The alternative, "always the condition",
  would re-price older walls that had their own height.
- **`"override"` with no usable height** is treated as no source, with a
  note, not as 0.
- **A condition with no height** gives its walls 0 SF; the length still
  counts.
- **API height units, left as found:** `commit_measurement.height_ft` is
  in feet, while set heights are in display units. Worth confirming with
  whoever writes the tool descriptions.
- **Minimum vertices** (floor/deduct 3, wall/linear 2, count 1): below
  these only a fake 0 is possible. The same as `needsMetrics`.
- **T10 nets deducts per sheet,** not per condition (chosen so by-sheet
  rows add up), and reports the excess in an appended CSV column.

## Confidence

| Claim | Confidence | Why |
| --- | --- | --- |
| A stated 0 is honoured everywhere, and clear ≠ 0, after reload too | High | One resolver; tested in pricer, edits, copy, save/load, reports, API |
| The height travels; lengths re-measure | High | Tested at two scales and through the agent |
| Older projects load without a number moving | High for tested cases, Moderate overall | No real older files to try |
| Every wall report agrees with its own area | High | A test checks length × height = area on every surface and state |
| Recalibration equals fresh pricing, including the snapshot | High | Compared after every step; fails on the baseline |
| Removing the fast path costs nothing noticeable | Moderate–High | 4.5 ms on synthetic data, not a real drawing |
| A scale means the same through all three inputs | High | Every metric scale; by hand; independent calibration |
| A duplicate measures what its original does | High | Seven placements |
| Unscaled traces are unmeasured, not 0, and priced once scaled | High | Every role and every kind of missing scale |
| No roll-up row orders a negative quantity | High | Deduct-only, cross-sheet, mixed and multiplied cases |
| Stored areas never go stale against the resolver | Moderate | Every edit path re-prices; a caller hand-editing `height_ft` without re-pricing would break it |

## AI and tools

*Draft — review and correct to match what actually happened.*

- **Used for:**
  - reading both codebases and listing candidate defects;
  - probe scripts to confirm them;
  - drafting the code, tests and this handoff.
- **Mine:** I reviewed every change, made the design decisions (how to
  read older wall records; per-sheet deducts; which findings to fix or
  leave) and committed each step.
- **Clear win:** going quickly from "looks wrong" to a number, e.g. the
  recalibration ×0.5 vs ×0.25.
- **Rejected or changed:**
  - its first recalibration test ("numbers come back after a round trip
    of scales") passed on the broken code, because the wrong ratios cancel
    out. I caught it by running new tests against the baseline, and
    replaced it with "equals fresh pricing after every step";
  - *(add your own)*.
- **Verified independently:** the hand calculations above, and every
  finding checked on a clean baseline copy. That check caught a wrong
  claim in the drafted handoff: A6 was not a baseline bug but a
  regression the fix had to prevent.

## Anything else

- `describeShape` (the readout and the agent's `describe`) always speaks
  imperial (SF, LF, ft), even in a metric project, while the CSV
  converts to m² and m. So one wall reads "270.00 SF" in the readout and
  25.08 m² in the CSV.
- **Small things found and left** (none moves a quantity):
  - Older projects with traces on an unscaled sheet hold stored zeros,
    which read "0.00 SF" until the sheet is scaled; scaling re-prices
    them. T9 stops new ones.
  - Heal counts a shape on a sheet with an unusable scale as healed.
  - The project `totals` don't sum `deduct_excess_sf`; the condition and
    by-sheet rows carry it.
  - A material with `per: 0` orders 0 silently. An empty quantity shows
    as `-0` internally and as 0 in JSON and the CSV.
  - `num()` shows a missing value as "0"; nothing in the engine uses it.
- Node 24 and Python 3.12. Nothing to install.
- The brief's `assessment_opentakeoff/` and `assessment_freecad/` are
  `takeoff/` and `cad/` here.
