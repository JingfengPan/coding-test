# Handoff

## Summary

### Takeoff (A)

The record already had per-wall height (`height_source`,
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

### CAD (B)

The `PreviewSession` was part-built. Each new transformation stacked on
the last, commit applied it a second time, undo landed on the preview,
cancel left arrays stale, and a single group was not expanded. The
feature is finished (C1–C3, C2b, C8, C9, C13): one transformation, held
in one transaction for the session's life, so commit keeps exactly what
was shown and cancel gives the document back. The brief's downstream
arrays needed fixes in the array itself (C4–C7, C10):
- an array moved together with its base kept placements from the old base;
- an array that derived no elements kept its old ones;
- polar and circular counts of 0 still held the base, and polar 1 divided
  by zero;
- the circular array read its centre and axis in the base's frame.

C12 fixes one array defect outside the brief: its restore did not chain
up, so changes recorded before a save survived the reopen. C13 fixes a
regression of mine from C2: after another command's transaction, cancel
left the preview showing. C14 fixes one more defect outside the brief: a
Wire reduced below two points kept its old shape, and arrays copied it.

The suite went from 75 to 145 tests, all passing. Nothing needs a team
decision before shipping. One limit is worth knowing: a commit made after
another command opened its own transaction cannot be undone back past the
preview (*Unresolved*).

## Findings

Grouped by the commit that fixes them. "Baseline" = commit `0b612e4`,
checked in a clean copy. *Not in the brief* = a defect outside what the
brief asks for, found while working on it.

### Takeoff (A)

Unless a finding says otherwise, the example wall is 30 LF (300 px at
0.1 ft/px) in a condition 9 ft high, so it measures 270 SF at the
condition's height.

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
> had a scale), a "fast path" multiplied cached areas by the ratio, not
> the ratio². It also scaled runs' fixed vertical legs.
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

### CAD (B)

Baseline = `0b612e4` (`cad/` code is unchanged since; only its README
was added). Every baseline number was produced by a probe script on a
clean copy of that code; a number from a later commit's code says so.
Unless a finding says otherwise, the example is a 10 × 5 rectangle
(`make_rectangle`), and a "move" is `session.move(Vector(...))`.

**C1 — a session holds one transformation**

> **B1. A new transformation is added to the last one instead of replacing it.**
> `set_transform` wrote `transform * obj.Placement`, and `obj.Placement`
> already carried the previous preview.
> **Found:** reading `set_transform` against "setting a new one replaces
> the last".
> **Confirmed:** a rectangle at x 0, moved by 10 and then by 10 again,
> showed x 20 (0 + 10 + 10), not 10.

**C2 — commit and cancel**

> **B2. Commit applied the transformation a second time.**
> It wrote `transform * obj.Placement` again, on top of the preview.
> **Found:** reading `commit` (its comment says the preview "is already
> showing the transformation").
> **Confirmed:** a move of 10 at x 0, then commit, ended at x 20 (10
> shown + 10 again), not 10.

> **B3. Undoing a commit returned to the previewed state, not to the
> document before the session.**
> The transaction (the undo snapshot) was opened inside `commit`, after
> the preview had already moved the objects.
> **Found:** reading `commit` against "undoing it returns the document to
> the state it was in before the session opened".
> **Confirmed:** move 10 at x 0, commit, undo: x 10, not 0.

> **B4. Cancel put the placements back but not the derived state.**
> It wrote the original placements and never recomputed, so whatever the
> preview had derived stayed, and every object it wrote back was left
> with a pending change.
> **Found:** reading `cancel` against "cancel restores ... derived state
> ... nothing left behind for a later recompute".
> **Confirmed:** two symptoms, one cause:
> - preview the base of a 2-element array by z 9, cancel: the base is
>   back at z 0, the array's `PlacementList` still at z [9, 9];
> - preview the array itself by x 100, cancel, then move the base to z 7
>   and recompute: `PlacementList` stays at z [0, 0], not [7, 7]. The
>   array still held its pending "Placement" change, so it read the
>   recompute as placement-only and skipped the rebuild.

**C3 — one object is a set of one**

> **B5. A single group was not expanded into its contents.**
> A non-list was wrapped as `[objects]` and never passed through
> `get_group_contents`; a list was.
> **Found:** reading `__init__` against "including for a group", then
> `move()`, which wraps a single object in a list first (`move.py:37`).
> **Confirmed:** `begin_preview(group)` held `['Group']` and its rectangle
> did not move; `begin_preview([group])` held `['Group', 'Wire']`.

**C4 — an array follows the objects it reads**

> **B6. An array skipped its rebuild when its own Placement changed in the
> same recompute as its base.**
> `Array.execute` returned early when "only Placement" had changed. But a
> change to the objects the array reads (its `Base`, its `AxisReference`)
> is never recorded in the array's own changed properties, so moving both
> together looked placement-only.
> **Found:** reading `execute` against "derived state is only as good as
> the last recompute", after the preview over a base and its array (the
> brief's two downstream cases at once) left the array stale.
> **Confirmed:** not preview-specific. A plain `move([base, array], z 9)`
> and one recompute left `PlacementList` at z [0, 0], not [9, 9]. Same
> with a polar array whose `AxisReference` moved to x 50 along with it:
> the copy stayed at x 0, not 100 (the base turned 180° about x 50;
> shown by the C4 test on the C3 code, where `array.py` is the baseline's).

**C5 — an array of zero elements says so**

> **B7. An array that derived no placements kept its old derived state.**
> `DraftLink.buildShape` published `Count`, `PlacementList` and the shape
> only `if placements:`. `rect_placements` correctly returns `[]` when any
> number is 0, and that answer was dropped.
> **Found:** reading `buildShape` against "a computed zero is an answer".
> **Confirmed:** an ortho array of 3 × 1 × 1 set to NumberX 0 kept Count
> 3 and 3 placements. One of 3 × 2 × 1 kept Count 6, and one made with
> NumberX 0 from the start had no shape at all (`Shape` None).

**C6 — polar and circular counts of 0 and 1**

> **B8. A polar or circular array of 0 still held the base.**
> `polar_placements` returned `[base]` for 0, and `circ_placements` always
> starts from `[base]`. Both numbers count the base (polar 2 → Count 2,
> circular 1 → the base alone), so 0 should be no elements, as ortho's 0
> already is.
> **Found:** probing the counts after B7, against "a computed zero is an
> answer".
> **Confirmed:** polar NumberPolar 0 → Count 1; circular 0 rings → Count 1.

> **B9. A polar array of 1 over less than 360° divided by zero.** *(Not in the brief.)*
> The step is `angle / (number - 1)` for a partial sweep, worked out even
> when there is nothing to step to.
> **Found:** reading `polar_placements` while checking B8.
> **Confirmed:** NumberPolar 1 with Angle 180 raised `ZeroDivisionError`
> (180 / (1 − 1)); with Angle 360 it worked (360 / 1).

**C7 — the circular array reads its centre and axis globally**

> **B10. The circular array turned its rings in the base's own frame.**
> It used `Placement.rotate(..., comp=False)`, which reads the centre and
> axis in the placement's frame. It converted the centre by `center −
> trans` only, never by the base's position, and did not convert the axis
> at all. A polar array reads both globally. The two agree only on an
> identity base, which is what the supplied tests use.
> **Found:** reading `circ_placements` against "frames matter", next to
> `polar_placements`, which composes on the left.
> **Confirmed** (ring 1 of r 50, tangential 100: floor(2π · 50 / 100) = 3
> elements, 120° apart; the base is pushed out along −x):
> - base at x 100, centre 0: (50, 0), (125, ±43.3). The ring circled the
>   base at (100, 0), so two elements were √(125² + 43.3²) = 132.3 from
>   the centre. Global reading: (50, 0), (−25, ±43.3), all 50 away;
> - base turned 90° about X, axis Z: element z 0, −43.3, 43.3, a ring
>   standing upright. Global reading: z 0 for all;
> - base on a centre at (100, 20): the ring elements were 50, 216.72 and
>   224.57 from the centre; global reading: 50 each.

**C8 — a group is moved the way Draft Move moves it**

> **B11. The preview moved a group's own Placement.**
> It wrote the transformation to every object it held, the group too.
> Draft Move and Rotate skip a group (`move.py:59`): it stands for its
> contents. A real `App::DocumentObjectGroup` has no Placement at all, so
> there the preview would raise; the stand-in gives every object one.
> **Found:** the end-to-end check after C7, comparing what a committed
> preview leaves with what Draft Move and Rotate leave.
> **Confirmed:** move a group holding a rectangle by x 7. Draft Move
> leaves the group at x 0. The preview left it at x 14 on the baseline
> (B2 doubled it) and at x 7 on the C7 code.

**C9 — one session, one document**

> **B12. A session over objects of two documents could not be cancelled
> in the second. Partly my regression (C2).**
> The session's transaction is opened in the first object's document
> only. Since C2, cancel aborts that transaction instead of writing the
> placements back, so the second document keeps the preview. Undo of a
> commit already missed the second document on the baseline.
> **Found:** the end-to-end edge probes after C7.
> **Confirmed:** one rectangle in each of two documents, previewed by
> x 5, then cancelled: on the C8 code the second stayed at x 5; on the
> baseline both went back to 0.

**C10 — an array with no base says so**

> **B13. An array whose `Base` was removed kept its old derived state.**
> `Array.execute` returned at once when there was no base, publishing
> nothing, so `Count`, `PlacementList` and the shape stayed as the last
> base left them.
> **Found:** the end-to-end edge probes after C7.
> **Confirmed:** a 3-element ortho array with `Base` set to None and
> recomputed kept Count 3, 3 placements and a 12-point shape (3 copies of
> a 4-point rectangle), on the baseline and on the C9 code.

**C12 — reopening an array drops what it recorded before the save**

> **B14. `Array.onDocumentRestored` did not chain up.** *(Not in the brief.)*
> `DraftObject.onDocumentRestored` drops the changes recorded before the
> save, and says every subclass that overrides it must chain up, on
> every path. The array's never did: for a file that already has `Count`
> and `PlacementList` (the usual case) it returned at once, so a recorded
> "Placement" survived the reopen. It also skipped `DraftLink`'s
> `linkSetup`, which is empty in this code.
> **Found:** reading the `DraftObject` rule against each subclass that
> overrides `onDocumentRestored`.
> **Confirmed:** set an array's Placement, save before any recompute,
> reopen: the array still records `['Placement']`, on the baseline and on
> the C11 code. On the baseline the next recompute read it as
> placement-only: a base then moved to z 7 left `PlacementList` at
> z [0, 0], not [7, 7]. Since C4 nothing reads it, and the same probe
> gives z [7, 7].

**C13 — cancel after another command's transaction**

> **B15. After another command opened its own transaction, cancel left
> the preview showing. My regression (C2).**
> The document holds one open transaction, and opening another replaces
> it. Since C2, cancel only aborts the open transaction, so once another
> command has replaced the session's, there is nothing left that leads
> back to the originals. The baseline's cancel wrote the placements back
> by hand, so it still worked here (though it left derived state stale,
> B4).
> **Found:** re-checking each *Unresolved* item on both versions, after
> C11.
> **Confirmed:** preview a move of 10 from x 0; another command opens a
> transaction and aborts it; cancel: x 10 on the C12 code, x 0 on the
> baseline.

**C14 — a wire of fewer than two points says so**

> **B16. A Wire reduced below two points kept its old shape.** *(Not in the brief.)*
> `Wire.execute` returned at once for fewer than two points, publishing
> nothing, so `Shape`, `Length` and `Area` stayed as the last two-point
> recompute left them, and an array of the wire kept copying that shape.
> **Found:** re-checking *Anything else* after C13. It was listed there
> as a small thing, but it is B13's defect in the wire.
> **Confirmed:** a 3-point wire (Length 15) with a 2-element array, its
> Points set to one point and recomputed: Length 15, 3 shape points, and
> the array 6 points (2 copies of 3), on the baseline and on the C13 code.

## Root causes

Each finding is listed once, under its main cause.

### Takeoff (A)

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

### CAD (B)

- **Working from the live placement, not the stored original** (B1, B2).
  `set_transform` and `commit` both composed the transformation onto
  `obj.Placement`, which already showed the preview. The session stored
  the originals, but only `cancel` used them.
- **The session did not own a transaction for its whole life** (B3, B4,
  B12). The undo snapshot was taken at commit, after the preview (B3).
  Cancel restored by hand what it had remembered, placements only, so
  derived state and pending changes stayed (B4). And a transaction lives
  in one document (B12). One transaction, opened before anything is
  shown, in the only document allowed, gives all three from the
  document's own snapshot.
- **Relying only on a snapshot that something else can replace** (B15).
  C2 made the transaction the only way back, but the document lets any
  caller replace it. Cancel now also checks the placements it stored.
- **The preview re-implemented Move's selection rules and drifted from
  them** (B5, B11). Move wraps a single object in a list before expanding
  groups, and skips a group's own Placement. The preview did neither.
- **A shortcut that trusted change tracking that cannot see other
  objects** (B6). `props_changed` records only the array's own
  properties, never its base's or its axis reference's.
- **An empty answer treated as nothing to publish** (B7, B13, B16).
  `if placements:`, the array's early return without a base, and the
  wire's early return under two points all left the previous answer
  showing.
- **The ends of the count range never handled** (B8, B9). 0 was turned
  into "the base", and 1 divided by zero.
- **A composition in the object's frame where the inputs are global**
  (B10). `comp=False` reads the centre and axis in the base's frame. The
  brief's "they agree only on an identity placement" is why the supplied
  tests, which use an identity base, passed.
- **An override that did not keep its parent's contract** (B14). The
  rule to chain up was written in `DraftObject`'s docstring, and the
  array's restore returned before reaching it.
- **Look-alikes that differ:**
  - **B7 and B8** look alike: both leave an array set to 0 showing
    elements. But B8 computed the wrong answer (`[base]`), while B7 threw
    the right one (`[]`) away when publishing. Ortho 0 needed only B7's
    fix. Polar 0 needed both: with B8 fixed alone, its `[]` would still
    have been dropped.
  - **B4 and B6** look alike: both end with an array's `PlacementList`
    stuck after a later base move. In B4 the session leaves a pending
    "Placement" change behind; in B6 the array reads any recompute that
    includes its own move as placement-only. Either fix alone stops the
    cancel case (C2 leaves no pending change; C4 stops reading it). But
    only C2 fixes B4's first symptom (the list left at z 9 right after
    cancel), and only C4 fixes a plain move of a base and its array.
  - **B4 and B14** look alike: both leave a "Placement" change recorded
    on the array, which the baseline's next recompute read as
    placement-only. In B4 the cancelled session wrote it; in B14 it was
    saved with the file and survived the reopen. C4 stopped both from
    showing; C2 and C12 each stop one from being left behind.
  - **B12 and B15** look alike: both are my C2 regressions, where cancel
    stopped restoring something the baseline's hand-written cancel did.
    But in B12 the transaction never covered the second document, while
    in B15 it covered everything and was replaced. B12 can only be
    refused (C9): one transaction cannot span documents. B15 can be
    repaired, because the session still holds the originals (C13).

## Feature implementation

### Takeoff (A): per-wall height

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

### CAD (B): previewable placement

* **Already in place:**
  - the session class, `begin_preview`, and its `move` and `rotate`
    as transformations in global coordinates (composed on the left, as
    Draft Rotate's `comp=True`);
  - the originals stored when the session opens;
  - refusing an empty selection and an ended session; selecting on commit.
* **Implemented:**
  - one transformation per session, always applied to the placements the
    objects had when the session opened (C1);
  - one transaction per session, opened before anything is shown: commit
    keeps what is shown as one undo step back to the document before the
    session, cancel aborts it (C2);
  - one open session per document, so a second cannot replace the
    first's transaction (C2b);
  - one object is a set of one, a group included (C3);
  - an array previewed together with its base is right while shown and
    after commit (C4, a fix in the array, not the session);
  - an array that derives nothing publishes nothing (C5);
  - polar and circular counts of 0 give nothing, and 1 the base (C6);
  - the circular array turns about its global centre and axis, as the
    polar one does (C7);
  - a group's contents move and the group's own Placement does not, as in
    Draft Move (C8);
  - a session covers one document (C9);
  - an array with no base publishes no elements (C10);
  - a reopened array drops the changes recorded before the save (C12);
  - cancel puts the placements and derived state back even after another
    command replaced the session's transaction (C13);
  - a wire of fewer than two points publishes an empty shape, Length 0
    and Area 0 (C14).
* **What it had to reach, and why:**
  - `preview.py`, for the session itself;
  - `array.py` and `draftlink.py`, because "objects downstream ... are
    correct once the session ends" is owed, and the array went wrong on
    its own: it skipped a rebuild it needed (B6), kept old answers (B7,
    B13), miscounted or misplaced elements (B8–B10), and kept recorded
    changes across a reopen (B14). These are wrong with or without a
    preview; a plain Move shows B6;
  - `wire.py`, for the same reason: a wire under two points kept its old
    shape, and arrays copy it (B16);
  - not the stand-ins (`FreeCAD.py`, `Part.py`): they model the real
    kernel, and the fixes have to work against it as it is.
* **Not implemented:** previewing a scale. The brief names Move, Rotate
  and Scale, but what it owes is a transformation, and a placement cannot
  hold a scale (Scale rewrites a Wire's points). The session offers
  `move`, `rotate` and `set_transform`.

## Changes made

By commit. Each fixes the findings under its heading above.

### Takeoff (A)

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

### CAD (B)

- **C1** (`preview.py`): `set_transform` writes `transform × original`
  for each object, using the placements stored when the session opened.
- **C2** (`preview.py`):
  - the session opens its transaction when it starts, before anything
    is shown, so the snapshot is the document as it was;
  - `commit` only closes the transaction: the shown state is already
    written and recomputed, so nothing is applied again;
  - `cancel` aborts the transaction, which restores every property of
    every object (placements, `Count`, `PlacementList`, `Shape`, the
    touched flags) and leaves the undo and redo stacks as they were.
- **C2b** (`preview.py`), a guard for a cost of C2's design, not a
  baseline defect: `begin_preview` raises `RuntimeError` while another
  session is open on the same document. The open sessions are kept in a
  `WeakKeyDictionary` keyed by document, and a session leaves it when it
  commits or cancels.
- **C3** (`preview.py`): a single object is wrapped in a list first, as
  `move()` does, so it goes through the same group expansion and
  de-duplication. The module and test docstrings no longer say the
  feature is unfinished.
- **C4** (`array.py`): `Array.execute` no longer skips the rebuild when
  only its own Placement changed; it derives and publishes every time it
  runs. Its docstring says why. The Wire keeps its skip: it reads no
  other object, so its changed properties are the whole story.
- **C5** (`draftlink.py`): `buildShape` always publishes `Count`,
  `PlacementList` and the shape, an empty compound when there are no
  placements. `Array` is its only caller.
- **C6** (`array.py`): `polar_placements` and `circ_placements` return
  `[]` for a number of 0 or less, as ortho already does for any 0 or
  negative number; polar returns the base alone for 1, before any step is
  computed. Their docstrings say what the number counts.
- **C7** (`array.py`): `circ_placements` composes the turn on the left of
  the pushed-out base, `Placement(0, Rotation(axis, a), center) × base`,
  as `polar_placements` does. The push-out itself was already global.
- **C8** (`preview.py`): the session transforms only what Move and
  Rotate transform: objects with a Placement that are not groups.
  `objects` still holds the groups, so commit selects what Move selects.
- **C9** (`preview.py`): `begin_preview` raises `ValueError` when the
  objects (after group expansion) belong to more than one document,
  before any transaction opens. The alternative, one transaction per
  document, would make one commit two undo steps on two stacks.
- **C10** (`array.py`): with no `Base`, `Array.execute` publishes an
  empty result through `buildShape` (Count 0, empty `PlacementList`, empty
  shape) instead of returning without publishing.
- **C11** (`preview.py`, `array.py`), comments only: the session's group
  comment matches C8 (a group brings in its contents and is not moved
  itself), and `circ_placements`' docstring says a ring sits
  `n × r_distance` from the centre only when the base sits on it.
- **C12** (`array.py`): `Array.onDocumentRestored` calls
  `super().onDocumentRestored(obj)` first, so every path drops the
  recorded changes and runs `DraftLink`'s restore. Its docstring says why.
- **C13** (`preview.py`), a fix to my own C2 regression: after the abort,
  `cancel` writes back the original placement of every moved object
  still in the document whose placement differs from it (compared
  exactly), then recomputes. When the session's transaction was still
  the open one, the abort has restored everything, nothing differs and
  nothing is written. The comment on the one-session guard now says what
  cancel and commit do after another transaction.
- **C14** (`wire.py`): with fewer than two points, `Wire.execute`
  publishes an empty compound, so `Length` and `Area` are 0, instead of
  returning without publishing. Its placement-only skip stays.
- **Changed without being asked:** B9 (a crash), B14 (a broken contract
  that nothing shows today) and B16 (stale derived state). B11–B13 came
  from the end-to-end check, not the brief's list, but each breaks one of
  its rules (commit what Move would; cancel restores; derived state after
  any recompute).

## Verification

### Takeoff (A)

**Supplied tests:** 98, passing at every commit. They never use a height
of 0 or `height_source`, recalibrate with the old scale known, or price
through the ratio input.

**Tests I added:** 103 in all, 201 with the supplied ones. The full
suite passes at each of the 11 commits. The last column shows the new
tests run against the old code: the baseline, except T9 (run on the T8
code) and T11 (run on the T10 code).

| Commit | File | Tests | Pins | Run on the old code |
| --- | --- | --- | --- | --- |
| T1 | `wall-height` | 11 | stated 0 → 0 SF with length kept; condition walls re-price, own ones (12, 0) don't; clear ≠ 0; stale own height ignored; no NaN; heal keeps 0 SF; older records | can't run (imports the new resolver); probe showed each bug |
| T2 | `wall-height-persistence` | 13 | own/0/cleared survive save→JSON→load and still behave differently; what is written; whole report identical; older files: fixture loads silently, own height kept, mismatched area kept and noted, bad source repaired | not run; probe showed each bug |
| T3 | `wall-height-copy` | 12 | paste at 2× scale: 30→60 LF, own 12 ft and 0 ft kept; condition walls keep following; duplicate is identical; reassign keeps own height; `duplicate_measurement` keeps 0; derived run keeps 40 LF | not run; probe showed each bug |
| T4 | `wall-height-reports` | 7 | every surface, for every height state, quotes the expected height and source **and** its length × height = its area to the cent (on a 30 LF wall; see *Anything else* for a length that rounds); CSV only grows at the end; metric | not run; probe showed each bug |
| T5 | `api-wall-height` | 12 | 0 accepted and survives condition change and reload; 9 bad heights and 11 bad commits each refused with a `UserError` and nothing changed; accepted commits reach the roll-up and reload with no notes | not run; probe showed each bug |
| T6 | `recalibrate-geometry` | 8 | old scale passed or not, same answer; area ×4 at 2×; legs fixed; own heights kept; equals fresh pricing after each step of a chain; cut-out restore at the new scale | 7 of 8 fail |
| T7 | `scale-doors` | 8 | note = import for every metric scale; 1:50 by hand; calibration agrees; 1:33 follows the formula; labelled "1:50", not "1:100" | 7 of 8 fail |
| T8 | `paste-nudge` | 11 | seven placements: duplicate has identical quantities and stays on the sheet; voids move with the room; usual nudge unchanged | 6 of 11 fail (the near-edge cases) |
| T9 | `unscaled-sheet` | 9 | every role and every kind of missing scale → `{}`; unmeasured ≠ measured 0; priced once scaled, including via reload; CSV and breakdown blank | 6 of 9 fail |
| T10 | `deduct-excess` | 9 | deduct-only orders 0 and reports 40 SF; normal netting unchanged; cross-sheet deduct reported; by-sheet rows sum to the condition; multiplier; cut-outs excluded; CSVs exact | 7 of 9 fail |
| T11 | `api-wall-height` (3 more, 15 in the file) | 3 | committing a wall at 0, at 12 and with no height reports that height and its source; it matches `list_measurements`; other roles return exactly `{ id, computed }` | 2 of 3 fail |

Tests that pass on the old code guard behaviour that was already right.

**Manual experiments:**
- probe scripts on a clean baseline copy produced every baseline number
  in *Findings*;
- re-pricing 5,000 synthetic shapes took 4.5 ms on average (synthetic
  data, not a real drawing).

**Independent calculations:**
- 300 px × 0.1 = 30 LF; × 9 ft = 270 SF;
- 1:50 = 50 / 12 / 144 = 0.028935 ft/px;
- a 10 m wall at 1:50 is 1,133.86 px, and 32.808 ft / 1,133.86 px gives
  the same 0.028935;
- 1/8" → 1/4": area × 0.25, so 1256.64 → 314.16.

### CAD (B)

**Supplied tests:** 75, passing at every commit. They never move a
session twice, undo a commit, preview anything near an array, set a count
to 0, remove a base, place a circular array's base off the origin,
reopen an array (they reopen a wire only), or reduce a wire below two
points.

**Tests I added:** 70 in all
(7 + 12 + 5 + 6 + 5 + 5 + 7 + 5 + 4 + 2 + 2 + 2 + 5 + 3), 145 with the
supplied ones. The full suite passes at each of the 14 code commits; C11
changes comments only. The last column shows the new tests run on the
code just before their commit.

| Commit | File | Tests | Pins | Run on the old code |
| --- | --- | --- | --- | --- |
| C1 | `test_preview` (`TestOneTransformation`) | 7 | on a rectangle at x 5 turned 30°: a second move or rotation replaces the first; a drag through 10, −5, 7, 3 shows only 3; a rotation after a move drops the move; a zero move or zero rotation after another shows the original exactly; `transform` is what is shown; an array downstream follows only the last move | 7 of 7 fail |
| C2 | `test_preview` (`TestCommitAndCancel`) | 12 | with the same rectangle as the base of a 2-element array, compared with no tolerance (placements, `Count`, `PlacementList`, shape points): commit keeps exactly what was shown, also after another recompute; a commit is one undo step whatever the drag; undo gives the document before the session and redo the committed one, also for a moved array; zero commit changes nothing; cancel restores the array downstream, adds no undo step, keeps the redo stack, and leaves a recompute nothing to do; after cancelling an array move the array still follows its base | 8 of 12 fail (run on the C1 code). The 4 that pass pin what was already right: one undo step, nothing on the stack after cancel, a zero commit, a cancel that showed nothing. The redo test fails there only through B2 |
| C2b | `test_preview` (`TestOneSessionPerDocument`) | 5 | a second session on the same document is refused; after the refusal the open session still cancels back to x 0 with nothing on the undo stack, or commits as one undo step; a new session opens once the last one ended; sessions on two documents run side by side | 3 of 5 fail (run on the C2 code). The 2 that pass pin that the guard does not block too much |
| C3 | `test_preview` (`TestOneObjectIsASetOfOne`) | 6 | over a group holding a rectangle and a nested group with another rectangle (the base of an array), plus a loose rectangle: the outer group, the inner group, a plain object and an array each give, alone and in a list, the same objects held, the same shown state, the same state after commit and after cancel, and the same undo stack; a group previews everything inside it and nothing outside; cancelling a group puts its contents back | 3 of 6 fail (run on the C2b code): the two group cases and "everything inside". The plain-object, array and cancel cases pin what was already right |
| C4 | `test_array` (`TestArrayFollowsItsInputs`) | 5 | with the array's own placement changed in the same recompute: base moved (z 9 → `PlacementList` z 9, shape at 9 + 100); base reshaped to 30 long (shape x 0, 30, 20, 50); polar `AxisReference` moved to x 50 (copy at x 100); base and array previewed together, committed and undone; the array moved alone keeps its derived placements and its shape moves | 4 of 5 fail (run on the C3 code). "Moved alone" passes there and pins that the rebuild changes nothing when nothing upstream changed |
| C5 | `test_array` (`TestZeroElementsIsAnAnswer`) | 5 | from a 3 × 2 × 1 array: NumberX, NumberY or NumberZ set to 0 each give Count 0, an empty `PlacementList`, a shape with no children and no points; made with 0 from the start, the same; an emptied array stays empty when its base moves, while previewed and after cancel; it fills again (Count 4) when the number comes back | 4 of 5 fail (run on the C4 code), all keeping Count 6 or having no shape. "Fills again" passes there |
| C6 | `test_array` (`TestPolarAndCircularCounts`) | 7 | polar 1 at 360°, 180° and 90° is the base alone; polar 0 and −2 at 360° and 180° are empty, also when set to 0 on an array of 5; polar 2 at 90° still puts the copy at the far end; `polar_placements` of 0 and 1 directly; circular 1 ring is the base; circular 0 and −1 rings are empty | 5 of 7 fail (run on the C5 code): Count 1 for every 0, and `ZeroDivisionError` for polar 1 at 180° and 90°. Polar 2 and circular 1 pass there |
| C7 | `test_array` (`TestCircularArrayFrames`) | 5 | ring 1 (3 elements): a base turned 90° about X keeps the ring flat and 50 from the centre; a base on a centre at (100, 20) has its ring 50 from it; a base at x 100 gives (50, 0), (−25, ±43.3); a base moved to (30, −20, 7) and turned 40° about (1, 1, 0) gives exactly the placements of a polar array of 3 of the pushed-out base about the same centre and axis; an identity base is unchanged | 4 of 5 fail (run on the C6 code). The identity base passes there: the one case where the two frames agree |
| C8 | `test_preview` (`TestAGroupIsMovedLikeDraftMoveMovesIt`) | 4 | a group placed at (1, 2, 3) and turned 10°, holding a rectangle: while shown and after commit the group stays put and the rectangle moves; a committed move and a committed rotation leave exactly what Draft Move and Draft Rotate leave, and select the same objects; an empty group commits nothing | 4 of 4 fail (run on the C7 code) |
| C9 | `test_preview` (`TestOneSessionPerDocument`, 2 more) | 2 | objects of two documents, in either order, are refused with nothing added to either undo stack; after the refusal each document still opens, previews and cancels its own session | 2 of 2 fail (run on the C8 code) |
| C10 | `test_array` (`TestZeroElementsIsAnAnswer`, 2 more) | 2 | a 3 × 2 × 1 array with its `Base` removed has Count 0, an empty `PlacementList` and an empty shape; given its base back it has Count 6 again | 1 of 2 fails (run on the C9 code). "Fills again" passes there |
| C12 | `test_array` (`TestReopeningAnArray`) | 2 | an array with a "Placement" change recorded and saved before any recompute, reopened from a file that carries `Count` and `PlacementList` and from one written before `PlacementList`: it records nothing after the reopen, follows its base moved to z 7, and (the older file) gets `PlacementList` back | 1 of 2 fails (run on the C11 code). The older file passes there: that path ran `execute`, which clears the changes |
| C13 | `test_preview` (`TestCancelAfterAnotherTransaction`) | 5 | on the C2 scene (a turned rectangle at x 5, the base of a 2-element array), compared with no tolerance: a move of 10, then another command opens a transaction and aborts it, commits it, or leaves it open; cancel gives back every placement and the array's derived state, leaves a recompute nothing to do, and adds no undo step of its own (the other command's commit stays); the array still follows its base afterwards; a usual cancel runs no recompute | 4 of 5 fail (run on the C12 code). The usual cancel passes there |
| C14 | `test_document` (`TestAWireOfFewerThanTwoPoints`) | 3 | a closed 10 × 5 rectangle (Length 30, Area 50), the base of a 2-element array: reduced to one point or to none, it has no shape points, Length 0 and Area 0, and the array's shape has no points; given two points again it builds again (Length 5, the array 4 points) | 2 of 3 fail (run on the C13 code). "Builds again" passes there |

**Manual experiments:**
- probe scripts on a clean baseline copy produced every baseline number
  in *Findings*;
- an end-to-end check of the brief, separate from the suite, on the final
  code. The scene has four rectangles with non-identity placements, ortho,
  polar and circular arrays, a polar array with an axis reference, and a
  group. Each of 8 selections (a base, its ortho array, the two together,
  a base two polar arrays share, a polar array, the axis reference, the
  group, everything) gets each of 4 transformations (move, rotate, zero
  move, zero rotation). "Consistent" means forcing every object to
  recompute changes nothing:
  - shows `transform × original` after another transformation: 32/32;
  - commit keeps exactly what was shown, and it is consistent: 64/64;
  - cancel restores every property, touched flags too; a recompute then
    has nothing to do; later edits of every input still propagate: 96/96;
  - one undo step; undo = before the session; redo = committed; cancel
    adds no step: 128/128;
  - one object = a list of one, for a rectangle, the ortho, polar and
    circular arrays, the group and the axis reference, each ending in
    commit and in cancel: 12/12;
  - a committed move or rotation equals Draft Move or Rotate: 10/10;
  - computed zero: 4/4; 300 random batches of edits to every input, one
    recompute each, all consistent;
- edge probes (two documents, no base, frozen recomputes, undo during a
  session, and more): what they found is under B12, B13, *Unresolved*
  and *Anything else*. Probing those items again on both versions, after
  C11, found B15 and B16.

**Independent calculations:**
- ring 1 at r 50, tangential 100: 2π × 50 = 314.16, / 100 → 3 elements,
  120° apart;
- 50 × cos 120° = −25 and 50 × sin 120° = 43.30, so a ring about the
  origin that starts at (50, 0) is (50, 0), (−25, ±43.3);
- (125, 43.3) from the origin: √(125² + 43.3²) = 132.29;
- polar 1 over 180°: 180 / (1 − 1).

## Regressions considered

How each was checked: **(supplied)** = the supplied tests (98 for
takeoff, 75 for CAD), passing at every commit; **(new test)** = a test I
added to pin that the old behaviour survives; **(reasoning)** = checked
by reading the code, not tested.

### Takeoff (A)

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

### CAD (B)

- **Supplied expectations are unchanged:** every array, document, kernel
  and preview test still passes, the circular ones included (they use an
  identity base) *(supplied)*.
- **A single object now goes through group expansion (C3).** A plain
  object or an array gives exactly what it gave before *(new test)*.
- **Numbers a user will see change** (intended):
  - an array set to 0, or with no base, now shows nothing (C5, C6, C10)
    *(new test)*;
  - polar 1 over less than 360° now works, as the base alone (C6)
    *(new test)*;
  - a circular array on a moved or turned base lands differently (C7).
    On an identity base it is unchanged *(new test, supplied)*;
  - a group's own Placement is no longer moved (C8) *(new test)*.
- **The session now holds a transaction open (C2).** Nothing else in
  `draftkit` opens one (searched for `Transaction`), so nothing inside
  it can replace the session's snapshot *(reasoning)*. A caller outside
  can; since C13 cancel copes with that, and commit's undo does not: see
  *Unresolved*.
- **Cancel can now write and recompute (C13),** but only for an object
  whose placement still differs after the abort. A usual cancel writes
  nothing and runs no recompute, so it leaves the touched flags exactly
  as the abort restored them *(new test, and the C2 tests unchanged)*.
- **A wire under two points now has an empty shape (C14),** where a
  fresh one had none (`Shape` None) and an edited one kept its old shape.
  An array copies the empty shape and shows no points *(new test)*.
  Every wire of two points or more builds as before *(supplied)*.
- **Commit no longer recomputes (C2).** Every `set_transform` already
  recomputed, so the document is in the shown state; a second recompute
  after commit changes nothing *(new test)*.
- **A session that is never ended now blocks its document (C2b).** A
  caller that drops a session without commit or cancel cannot open
  another on that document. That is intended: the dropped session still
  holds the open transaction and is still showing its transformation.
  No supplied test opens two sessions on one document *(supplied)*.
- **A selection spanning documents is now refused (C9).** It used to be
  accepted, and on the baseline cancel did put both documents back. But
  commit's undo covered only the first, so no caller could rely on it
  *(reasoning; no supplied test uses two documents)*.
- **An array now rebuilds when only it moved (C4).** The derived
  placements come out the same *(new test)*. The cost is one shape build
  per execute, a compound of `Count` copies of the base *(reasoning)*.
- **The array's restore now runs its parents' (C12).** `attach` calls it
  too, so a new or copied array also drops what it recorded while its
  properties were set; since C4 nothing reads those changes. It also
  calls `linkSetup`, which is empty here *(supplied, new test)*.

## Unresolved

### Takeoff (A)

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
- **A material with no coverage silently orders 0.** Each material on a
  condition says how much one unit covers: grout with `per: 50` is one
  bag per 50 SF, so a 100 SF floor orders 100 / 50 = 2 bags. When `per`
  is 0, missing or not a number, there is nothing to divide by, and the
  roll-up gives `qty: 0` with no note. The material stays on the order
  list at 0, which reads as "none needed", so it is not bought.
  - **Probe** (a 100 SF floor): `per: 50` orders 2; `per: 0`, no `per`
    and `per: "abc"` each order 0. The baseline does the same.
  - **Why it is wrong:** the brief treats "not measured yet" as different
    from 0 (A18). By the same rule, a quantity that can't be worked out
    is unknown, not 0.
  - **Needs a decision:** refuse such a material when it is entered, or
    return `qty: null` with a note that its coverage is missing. Either
    changes what callers receive. About an hour, once decided.
- **Forward compatibility (won't fix):** an older build opening a new
  file prices a stated 0 at the condition height (`||`). Worth telling
  users.

### CAD (B)

- **A commit made after another command opened its own transaction.**
  The document holds one open transaction, and opening another replaces
  the session's. C2b refuses a second session, and since C13 cancel puts
  things back itself. But a commit then has no snapshot left: it keeps
  what was shown, and undo cannot go back past it. Probe: preview a move
  of 10 from x 0, another command opens a transaction and aborts it (or
  commits it), commit: x 10, as shown; undo: still x 10. That is no
  worse than the baseline, where undoing any commit landed on the
  preview (B3). Nothing in `draftkit` opens a transaction. Catching it
  would need the document to refuse or nest transactions (the stand-in
  can't).
- **Undo pressed while a session is open.** The same single
  transaction: undo restores the step before, then cancel aborts back to
  the session's snapshot, and the earlier commit is gone from the undo
  stack. Probe: commit a move of 1, open a session, move 9, undo, cancel:
  the object is at x 1 with an empty undo stack. Fixing it needs the
  document to refuse undo while a transaction is open.
- **A circular array with TangentialDistance 0 raises
  `ZeroDivisionError`** on recompute (2π r / 0), so it keeps its old
  state. In the stand-in the error reaches the caller, so every recompute
  of that document raises while the array is there, a preview's
  included. Probe: preview a move of 5 of an unrelated rectangle in the
  same document: `move` raises with the rectangle shown at x 5 and the
  session still open; cancel puts it back at x 0. On the baseline too. It
  is an invalid input; refusing it, or reading it as "no copies", is a
  product choice. Minutes once decided.

## Assumptions

### Takeoff (A)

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

### CAD (B)

- **One transaction per session, one session per document, one document
  per session** (C2, C2b, C9). Commit, cancel and undo then come from the
  document's own snapshot. The cost: a session blocks its document until
  it ends, and a selection cannot span documents.
- **A zero transformation still commits as one undo step** that changes
  nothing: "a zero transformation is a transformation".
- **An array always rebuilds** (C4), rather than remembering what it was
  built from. Simpler, and right for inputs added later.
- **Counts:** a number of 0 or less gives no elements and 1 gives the
  base alone, for polar and circular as for ortho (C6). Negative is read
  as 0, as ortho already did.
- **The circular array's `Center` and `Axis` are global** (C7), like the
  polar array's and like the values an `AxisReference` fills in.
- **A group moves as Move moves it:** its contents, not itself (C8).
- **Cancel trusts the document's snapshot first** (C13). It writes back
  a stored placement only where the abort left something different, so
  a usual cancel is the abort alone.
- **A wire of fewer than two points is empty** (C14): no shape, Length 0
  and Area 0, as an array of 0 elements is.

## Confidence

### Takeoff (A)

| Claim | Confidence | Why |
| --- | --- | --- |
| A stated 0 is honoured everywhere, and clear ≠ 0, after reload too | High | One resolver; tested in pricer, edits, copy, save/load, reports, API |
| The height travels; lengths re-measure | High | Tested at two scales and through the agent |
| Older projects load without a number moving | High for tested cases, Moderate overall | No real older files to try |
| Every wall report quotes the height its area was priced at | High | A test checks length × height = area on every surface and state; a rounded length can differ by rounding (*Anything else*) |
| Recalibration equals fresh pricing, including the snapshot | High | Compared after every step; fails on the baseline |
| Removing the fast path costs nothing noticeable | Moderate–High | 4.5 ms on synthetic data, not a real drawing |
| A scale means the same through all three inputs | High | Every metric scale; by hand; independent calibration |
| A duplicate measures what its original does | High | Seven placements |
| Unscaled traces are unmeasured, not 0, and priced once scaled | High | Every role and every kind of missing scale |
| No roll-up row orders a negative quantity | High | Deduct-only, cross-sheet, mixed and multiplied cases |
| Stored areas never go stale against the resolver | Moderate | Every edit path re-prices; a caller hand-editing `height_ft` without re-pricing would break it |

### CAD (B)

| Claim | Confidence | Why |
| --- | --- | --- |
| A session shows one transformation, and commit keeps exactly what was shown | High | No-tolerance comparisons in tests and in 32 + 64 end-to-end cases |
| Cancel and undo give the document back exactly, downstream arrays included | High here | Every property and touched flag compared in 96 + 128 cases. It rests on the document's snapshot |
| The same holds in real FreeCAD | Moderate | Assumes its `abortTransaction` restores derived properties as the stand-in's does; not run against real FreeCAD |
| Arrays stay consistent with their inputs | High | 300 random edit batches, every recompute checked |
| The circular array reads its frames globally | High | Equals a polar array of the pushed-out base, on a moved and turned base |
| One object = a set of one; groups move as in Move | High | Every object kind, commit and cancel; equals Draft Move and Rotate exactly |
| Nothing outside can break an open session | Moderate | A second session is refused and cancel survives another transaction (C13); a commit after another transaction, or an undo during a session, still loses the way back (*Unresolved*) |

## AI and tools

### Both

- **Used for:**
  - reading both codebases and listing candidate defects;
  - probe scripts to confirm them;
  - drafting the code, tests and this handoff.
- **Mine:** I reviewed every change, made the design decisions, and
  committed each step.

### Takeoff (A)

- **Decisions:** how to read older wall records; per-sheet deducts;
  which findings to fix or leave.
- **Clear win:** going quickly from "looks wrong" to a number, e.g. the
  recalibration ×0.5 vs ×0.25.
- **Rejected or changed:**
  - its first recalibration test ("numbers come back after a round trip
    of scales") passed on the broken code, because the wrong ratios cancel
    out. I caught it by running new tests against the baseline, and
    replaced it with "equals fresh pricing after every step".
- **Verified independently:** the hand calculations above, and every
  finding checked on a clean baseline copy. That check caught a wrong
  claim in the drafted handoff: A6 was not a baseline bug but a
  regression the fix had to prevent.

### CAD (B)

- **Decisions:** the transaction model and the one-session guard; always
  rebuilding arrays; the counts of 0 and 1; the global circular frame;
  fixing B11–B13 after the end-to-end check, and B14–B16 rather than
  leaving them documented.
- **Clear win:** the end-to-end check of the brief, separate from the
  suite. It found B11–B13, which the suite had not caught, B12 among
  them my own regression.
- **Rejected or changed:**
  - the transaction-per-session design (C2) covered only the first
    object's document. Nothing in the suite used two documents; the
    edge probes found cancel no longer restored the second (B12),
    and I chose to refuse such selections (C9);
  - that check first reported 20 cancel and undo failures. They
    came from the check reading the stand-in's raw stored shape, not what
    `obj.Shape` returns; reading through the public API, all passed;
  - re-checking *Unresolved* on both versions showed that C2 had made
    cancel worse than the baseline after another command's transaction
    (B15). The handoff had described only two sessions breaking each
    other; I fixed it (C13).
- **Verified independently:** the hand calculations above, and rerunning
  the probes on a clean baseline copy. That corrected two claims in the
  drafted handoff: B10 (it said every ring element was 216.7 from the
  centre; they were 50, 216.72 and 224.57) and B4 (the array was moved by
  x 100, not y 100).

## Anything else

### Takeoff (A)

- `describeShape` (the readout and the agent's `describe`) always speaks
  imperial (SF, LF, ft), even in a metric project, while the CSV
  converts to m² and m. So one wall reads "270.00 SF" in the readout and
  25.08 m² in the CSV.
- A wall's length is stored to the cent and its area is worked from the
  unrounded length. So a 300 px wall at 1/4" reads 8.33 LF × 9 ft =
  75.00 SF (300 × 0.027778 = 8.333 LF; 8.333 × 9 = 75.00), while
  8.33 × 9 = 74.97. The height is the same; T4's tests use 30 LF, where
  nothing rounds.
- **Small things found and left** (none moves a quantity):
  - Older projects with traces on an unscaled sheet hold stored zeros,
    which read "0.00 SF" until the sheet is scaled; scaling re-prices
    them. T9 stops new ones.
  - Heal counts a shape on a sheet with an unusable scale as healed.
  - The project `totals` don't sum `deduct_excess_sf`; the condition and
    by-sheet rows carry it.
  - A material quantity of 0 is `-0` internally (`Math.ceil(0 − 1e-9)`).
    JSON writes it as 0, and no CSV carries material quantities.
  - `num()`, exported from `index.js`, shows a missing value as "0" (and
    `-0` as "-0"); nothing in this repo calls it. A UI that used it on
    T9's unmeasured nulls would show "0".

### CAD (B)

- **Small things found and left:**
  - With recomputes frozen, a preview shows stale downstream arrays.
    That is what freezing asks for.
  - The stand-in's `Compound.Edges` ignores the compound's own placement
    (points at z 100, edges at z 0). Only a test counting edges uses it.
  - `filter_objects`' docstring says it drops array elements; it only
    removes duplicates. `is_modification_allowed` is never called;
    wired in, it would refuse to move an array's base, which the brief's
    downstream cases need.

### Both

- Node 24 (takeoff) and Python 3.12 (CAD). Nothing to install.
- The brief's `assessment_opentakeoff/` and `assessment_freecad/` are
  `takeoff/` and `cad/` here.
