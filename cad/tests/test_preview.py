"""The preview session.

The first class covers what the part-built session already did; the
others state what the brief owes.
"""

import unittest

from tests import _path  # noqa: F401

import FreeCAD as App

from draftfunctions.preview import PreviewSession, begin_preview
from draftmake.make_wire import make_rectangle
from draftutils import gui_utils


class TestPreviewSession(unittest.TestCase):
    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.a = make_rectangle(10, 5, doc=self.doc)
        self.b = make_rectangle(4, 4, doc=self.doc)
        self.b.Placement = App.Placement(App.Vector(0, 50, 0), App.Rotation())
        self.doc.recompute()

    def test_a_session_needs_at_least_one_object(self):
        with self.assertRaises(ValueError):
            PreviewSession([])

    def test_a_new_session_is_active_and_shows_nothing_yet(self):
        s = begin_preview([self.a])
        self.assertTrue(s.is_active)
        self.assertTrue(s.transform.isIdentity())
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(), 1e-9))

    def test_the_originals_are_remembered(self):
        s = begin_preview([self.a, self.b])
        self.assertTrue(s.original_placement(self.b).Base.isEqual(App.Vector(0, 50, 0), 1e-9))

    def test_a_previewed_move_shows_on_every_object_in_the_set(self):
        s = begin_preview([self.a, self.b])
        s.move(App.Vector(10, 0, 0))
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(10, 0, 0), 1e-9))
        self.assertTrue(self.b.Placement.Base.isEqual(App.Vector(10, 50, 0), 1e-9))

    def test_a_previewed_rotation_turns_the_set_about_one_centre(self):
        s = begin_preview([self.a, self.b])
        s.rotate(90, App.Vector(0, 0, 0), App.Vector(0, 0, 1))
        self.assertTrue(self.b.Placement.Base.isEqual(App.Vector(-50, 0, 0), 1e-6))

    def test_cancel_puts_the_previewed_objects_back(self):
        s = begin_preview([self.a, self.b])
        s.move(App.Vector(10, 0, 0))
        s.cancel()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(), 1e-9))
        self.assertTrue(self.b.Placement.Base.isEqual(App.Vector(0, 50, 0), 1e-9))

    def test_cancel_ends_the_session(self):
        s = begin_preview([self.a])
        s.cancel()
        self.assertFalse(s.is_active)

    def test_cancel_is_safe_to_call_twice(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.cancel()
        s.cancel()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(), 1e-9))

    def test_commit_ends_the_session(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.commit()
        self.assertFalse(s.is_active)

    def test_an_ended_session_refuses_further_transforms(self):
        s = begin_preview([self.a])
        s.commit()
        with self.assertRaises(RuntimeError):
            s.move(App.Vector(1, 0, 0))

    def test_commit_selects_what_it_committed(self):
        s = begin_preview([self.a, self.b])
        s.move(App.Vector(1, 0, 0))
        s.commit()
        self.assertEqual(gui_utils.get_selection(), [self.a, self.b])

    def test_a_session_over_one_object_is_accepted_without_a_list(self):
        s = begin_preview(self.a)
        self.assertEqual(s.objects, [self.a])


class TestOneTransformation(unittest.TestCase):
    """A session holds one transformation, not a history: whatever is set
    last is what the document shows, always measured from the placements
    the objects had when the session opened."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.a = make_rectangle(10, 5, doc=self.doc)
        # not at the origin and turned, so "from the original" and "from
        # wherever the last preview left it" give different answers
        self.a.Placement = App.Placement(App.Vector(5, 0, 0), App.Rotation(App.Vector(0, 0, 1), 30))
        self.doc.recompute()
        self.original = App.Placement(self.a.Placement)

    def assertShows(self, session, transform):
        want = App.Placement(transform) * self.original
        self.assertTrue(self.a.Placement.isSame(want, 1e-9),
                        f"shows {self.a.Placement}, want {want}")

    def test_a_second_move_replaces_the_first(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.move(App.Vector(10, 0, 0))
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(15, 0, 0), 1e-9))

    def test_dragging_back_and_forth_shows_only_where_the_drag_ends(self):
        s = begin_preview([self.a])
        for x in (10, -5, 7, 3):
            s.move(App.Vector(x, 0, 0))
        self.assertShows(s, App.Placement(App.Vector(3, 0, 0), App.Rotation()))

    def test_a_second_rotation_replaces_the_first(self):
        s = begin_preview([self.a])
        s.rotate(90)
        s.rotate(90)
        self.assertShows(s, App.Placement(App.Vector(), App.Rotation(App.Vector(0, 0, 1), 90)))

    def test_a_rotation_after_a_move_drops_the_move(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.rotate(90, App.Vector(5, 0, 0))
        rot = App.Placement(App.Vector(), App.Rotation(App.Vector(0, 0, 1), 90), App.Vector(5, 0, 0))
        self.assertShows(s, rot)

    def test_a_zero_transformation_after_a_move_shows_the_original(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.move(App.Vector(0, 0, 0))
        self.assertTrue(self.a.Placement.isSame(self.original, 1e-9))
        s.rotate(45)
        s.rotate(0)
        self.assertTrue(self.a.Placement.isSame(self.original, 1e-9))

    def test_the_session_reports_the_transformation_it_shows(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.move(App.Vector(2, 0, 0))
        self.assertTrue(s.transform.Base.isEqual(App.Vector(2, 0, 0), 1e-9))
        self.assertShows(s, s.transform)

    def test_an_array_downstream_follows_only_the_last_transformation(self):
        from draftmake.make_array import make_ortho_array
        arr = make_ortho_array(self.a, n_x=2, n_y=1, n_z=1, doc=self.doc)
        s = begin_preview([self.a])
        s.move(App.Vector(0, 0, 9))
        s.move(App.Vector(0, 0, 9))
        self.assertEqual([round(p.Base.z, 9) for p in arr.PlacementList], [9, 9])


def _exact(pl):
    """A placement as plain numbers, for comparisons that allow no tolerance."""
    return (pl.Base.x, pl.Base.y, pl.Base.z) + tuple(pl.Rotation.Q)


class TestCommitAndCancel(unittest.TestCase):
    """Commit keeps exactly what was shown, as one undoable step whose undo
    is the document before the session opened. Cancel gives back that
    document, downstream objects included, and leaves no trace: nothing on
    the undo stack and nothing for a later recompute to find."""

    def setUp(self):
        from draftmake.make_array import make_ortho_array
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.a = make_rectangle(10, 5, doc=self.doc)
        self.a.Placement = App.Placement(App.Vector(5, 0, 0), App.Rotation(App.Vector(0, 0, 1), 30))
        self.arr = make_ortho_array(self.a, n_x=2, n_y=1, n_z=1, doc=self.doc)
        self.doc.recompute()
        self.before = self.state()
        self.undo_before = list(self.doc.UndoNames)

    def state(self):
        """Everything a session may change: placements and derived state."""
        return {
            "a": _exact(self.a.Placement),
            "arr": _exact(self.arr.Placement),
            "count": self.arr.Count,
            "list": [_exact(p) for p in self.arr.PlacementList],
            "points": [(p.x, p.y, p.z) for p in self.arr.Shape.Points],
        }

    # -- commit ------------------------------------------------------------
    def test_commit_keeps_exactly_what_was_shown(self):
        s = begin_preview([self.a])
        s.move(App.Vector(3, 0, 0))
        s.rotate(37, App.Vector(1, 2, 0))
        shown = self.state()
        s.commit()
        self.assertEqual(self.state(), shown)
        self.doc.recompute()
        self.assertEqual(self.state(), shown)

    def test_a_committed_move_of_ten_moves_ten(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        s.commit()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(15, 0, 0), 1e-9))

    def test_a_commit_is_one_undo_step_however_long_the_drag(self):
        s = begin_preview([self.a], label="Drag")
        for x in (1, 2, 3, 4):
            s.move(App.Vector(x, 0, 0))
        s.commit()
        self.assertEqual(self.doc.UndoNames, self.undo_before + ["Drag"])

    def test_undoing_a_commit_returns_the_document_before_the_session(self):
        s = begin_preview([self.a])
        s.move(App.Vector(0, 0, 9))
        s.move(App.Vector(0, 0, 4))
        s.commit()
        committed = self.state()
        self.assertTrue(self.doc.undo())
        self.assertEqual(self.state(), self.before)
        self.assertTrue(self.doc.redo())
        self.assertEqual(self.state(), committed)

    def test_undoing_a_committed_move_of_the_array_itself(self):
        s = begin_preview([self.arr])
        s.move(App.Vector(0, 100, 0))
        s.commit()
        self.assertTrue(self.arr.Placement.Base.isEqual(App.Vector(0, 100, 0), 1e-9))
        self.doc.undo()
        self.assertEqual(self.state(), self.before)

    def test_committing_a_zero_transformation_changes_nothing_and_undoes_cleanly(self):
        s = begin_preview([self.a, self.arr])
        s.move(App.Vector(0, 0, 0))
        s.commit()
        self.assertEqual(self.state(), self.before)
        self.assertEqual(len(self.doc.UndoNames), len(self.undo_before) + 1)
        self.doc.undo()
        self.assertEqual(self.state(), self.before)

    # -- cancel ------------------------------------------------------------
    def test_cancel_restores_the_array_downstream_of_a_moved_base(self):
        s = begin_preview([self.a])
        s.move(App.Vector(0, 0, 9))
        s.cancel()
        self.assertEqual(self.state(), self.before)

    def test_cancel_leaves_nothing_on_the_undo_stack(self):
        s = begin_preview([self.a])
        s.move(App.Vector(0, 0, 9))
        s.cancel()
        self.assertEqual(self.doc.UndoNames, self.undo_before)

    def test_cancel_does_not_throw_away_the_redo_stack(self):
        s = begin_preview([self.a])
        s.move(App.Vector(1, 0, 0))
        s.commit()
        self.doc.undo()
        s = begin_preview([self.a])
        s.move(App.Vector(0, 0, 9))
        s.cancel()
        self.assertTrue(self.doc.redo())
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(6, 0, 0), 1e-9))

    def test_after_cancel_a_recompute_has_nothing_to_do(self):
        s = begin_preview([self.a, self.arr])
        s.move(App.Vector(0, 0, 9))
        s.cancel()
        self.assertEqual(self.doc.recompute(), 0)
        self.assertEqual(self.state(), self.before)

    def test_after_cancelling_an_array_move_the_array_still_follows_its_base(self):
        s = begin_preview([self.arr])
        s.move(App.Vector(0, 100, 0))
        s.cancel()
        self.a.Placement = App.Placement(App.Vector(0, 0, 7), App.Rotation())
        self.doc.recompute()
        self.assertEqual([round(p.Base.z, 9) for p in self.arr.PlacementList], [7, 7])

    def test_cancelling_a_session_that_showed_nothing(self):
        s = begin_preview([self.a])
        s.cancel()
        self.assertEqual(self.state(), self.before)
        self.assertEqual(self.doc.UndoNames, self.undo_before)


class TestOneObjectIsASetOfOne(unittest.TestCase):
    """Passing one object and passing a list holding just it do the same
    thing, a group included: a group stands for itself and its contents."""

    def build(self):
        """A fresh document: a group holding a rectangle and a nested group
        holding another; a rectangle outside the groups; an array of the
        inner rectangle."""
        from draftmake.make_array import make_ortho_array
        doc = App.newDocument("test")
        App.ActiveDocument = doc
        outer = doc.addObject("App::DocumentObjectGroup", "Outer")
        inner = doc.addObject("App::DocumentObjectGroup", "Inner")
        a = make_rectangle(10, 5, doc=doc)
        b = make_rectangle(4, 4, doc=doc)
        loose = make_rectangle(2, 2, doc=doc)
        outer.addObject(a)
        outer.addObject(inner)
        inner.addObject(b)
        arr = make_ortho_array(b, n_x=2, n_y=1, n_z=1, doc=doc)
        doc.recompute()
        return doc, {"outer": outer, "inner": inner, "a": a, "b": b, "loose": loose, "arr": arr}

    def run_session(self, pick, end):
        """Preview a move and a rotation over `pick(objs)`, end the session,
        and return what the session held and the document's state."""
        doc, objs = self.build()
        s = begin_preview(pick(objs))
        s.move(App.Vector(3, 0, 0))
        s.rotate(30, App.Vector(1, 1, 0))
        held = sorted(o.Name for o in s.objects)
        shown = self.state(objs)
        getattr(s, end)()
        return held, shown, self.state(objs), list(doc.UndoNames)

    @staticmethod
    def state(objs):
        out = {k: _exact(o.Placement) for k, o in objs.items()}
        out["list"] = [_exact(p) for p in objs["arr"].PlacementList]
        return out

    def assertSameAsList(self, name):
        for end in ("commit", "cancel"):
            single = self.run_session(lambda o: o[name], end)
            listed = self.run_session(lambda o: [o[name]], end)
            self.assertEqual(single, listed, f"{name}, {end}")

    def test_a_group_behaves_like_a_list_holding_it(self):
        self.assertSameAsList("outer")

    def test_a_nested_group_behaves_like_a_list_holding_it(self):
        self.assertSameAsList("inner")

    def test_a_plain_object_behaves_like_a_list_holding_it(self):
        self.assertSameAsList("loose")

    def test_an_array_behaves_like_a_list_holding_it(self):
        self.assertSameAsList("arr")

    def test_a_group_previews_everything_inside_it(self):
        doc, objs = self.build()
        s = begin_preview(objs["outer"])
        self.assertEqual(sorted(o.Name for o in s.objects),
                         sorted(objs[k].Name for k in ("outer", "inner", "a", "b")))
        s.move(App.Vector(0, 0, 9))
        for k in ("a", "b"):
            self.assertTrue(objs[k].Placement.Base.isEqual(App.Vector(0, 0, 9), 1e-9), k)
        self.assertTrue(objs["loose"].Placement.Base.isEqual(App.Vector(), 1e-9))
        s.cancel()

    def test_cancelling_a_group_puts_its_contents_back(self):
        doc, objs = self.build()
        before = self.state(objs)
        s = begin_preview(objs["outer"])
        s.move(App.Vector(0, 0, 9))
        s.cancel()
        self.assertEqual(self.state(objs), before)


class TestAGroupIsMovedLikeDraftMoveMovesIt(unittest.TestCase):
    """What a session commits is what Draft Move or Rotate would have done.
    A group stands for its contents: they move, the group's own Placement
    does not (a real App::DocumentObjectGroup has none)."""

    def build(self):
        doc = App.newDocument("test")
        App.ActiveDocument = doc
        g = doc.addObject("App::DocumentObjectGroup", "G")
        # a group placement that is not the identity, so a moved one shows
        g.Placement = App.Placement(App.Vector(1, 2, 3), App.Rotation(App.Vector(0, 0, 1), 10))
        a = make_rectangle(10, 5, doc=doc)
        a.Placement = App.Placement(App.Vector(5, 0, 0), App.Rotation(App.Vector(1, 0, 0), 30))
        g.addObject(a)
        doc.recompute()
        return doc, g, a

    @staticmethod
    def state(g, a):
        return _exact(g.Placement), _exact(a.Placement)

    def test_the_group_stays_put_while_its_contents_move(self):
        doc, g, a = self.build()
        group_before = _exact(g.Placement)
        s = begin_preview(g)
        s.move(App.Vector(7, 0, 0))
        self.assertEqual(_exact(g.Placement), group_before)
        self.assertTrue(a.Placement.Base.isEqual(App.Vector(12, 0, 0), 1e-9))
        s.commit()
        self.assertEqual(_exact(g.Placement), group_before)

    def test_a_committed_move_equals_draft_move(self):
        from draftfunctions.move import move
        doc, g, a = self.build()
        move([g], App.Vector(7, -4, 3))
        want, selected = self.state(g, a), [o.Name for o in gui_utils.get_selection()]
        doc, g, a = self.build()
        s = begin_preview([g])
        s.move(App.Vector(7, -4, 3))
        s.commit()
        self.assertEqual(self.state(g, a), want)
        self.assertEqual([o.Name for o in gui_utils.get_selection()], selected)

    def test_a_committed_rotation_equals_draft_rotate(self):
        from draftfunctions.rotate import rotate
        doc, g, a = self.build()
        rotate([g], 33, App.Vector(4, 5, 6), App.Vector(1, 2, 3))
        want = self.state(g, a)
        doc, g, a = self.build()
        s = begin_preview([g])
        s.rotate(33, App.Vector(4, 5, 6), App.Vector(1, 2, 3))
        s.commit()
        self.assertEqual(self.state(g, a), want)

    def test_a_session_over_an_empty_group_shows_and_commits_nothing(self):
        doc = App.newDocument("test")
        App.ActiveDocument = doc
        g = doc.addObject("App::DocumentObjectGroup", "G")
        s = begin_preview(g)
        s.move(App.Vector(7, 0, 0))
        s.commit()
        self.assertTrue(g.Placement.Base.isEqual(App.Vector(), 1e-9))


class TestOneSessionPerDocument(unittest.TestCase):
    """A document holds one open transaction, so it can hold one open
    session. A second one is refused, and the refusal changes nothing."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.a = make_rectangle(10, 5, doc=self.doc)
        self.b = make_rectangle(4, 4, doc=self.doc)
        self.doc.recompute()

    def test_a_second_session_on_the_same_document_is_refused(self):
        first = begin_preview([self.a])
        with self.assertRaises(RuntimeError):
            begin_preview([self.b])
        first.cancel()

    def test_the_refusal_leaves_the_open_session_able_to_cancel(self):
        first = begin_preview([self.a])
        first.move(App.Vector(10, 0, 0))
        with self.assertRaises(RuntimeError):
            begin_preview([self.a])
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(10, 0, 0), 1e-9))
        first.cancel()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(0, 0, 0), 1e-9))
        self.assertEqual(self.doc.UndoNames, [])

    def test_the_refusal_leaves_the_open_session_able_to_commit(self):
        first = begin_preview([self.a])
        first.move(App.Vector(10, 0, 0))
        with self.assertRaises(RuntimeError):
            begin_preview(self.b)
        first.commit()
        self.assertEqual(len(self.doc.UndoNames), 1)
        self.doc.undo()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(0, 0, 0), 1e-9))

    def test_a_new_session_may_open_once_the_last_one_ended(self):
        begin_preview([self.a]).cancel()
        s = begin_preview([self.a])
        s.move(App.Vector(1, 0, 0))
        s.commit()
        s = begin_preview([self.a])
        s.cancel()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(1, 0, 0), 1e-9))

    def test_a_selection_spanning_two_documents_is_refused(self):
        # one session is one transaction in one document: across two, cancel
        # and undo could only ever cover the first
        other = App.newDocument("other")
        c = make_rectangle(3, 3, doc=other)
        other.recompute()
        for objs in ([self.a, c], [c, self.a]):
            with self.assertRaises(ValueError):
                begin_preview(objs)
        self.assertEqual(self.doc.UndoNames, [])
        self.assertEqual(other.UndoNames, [])

    def test_the_refusal_leaves_both_documents_free(self):
        other = App.newDocument("other")
        c = make_rectangle(3, 3, doc=other)
        other.recompute()
        with self.assertRaises(ValueError):
            begin_preview([self.a, c])
        for obj in (self.a, c):
            s = begin_preview(obj)
            s.move(App.Vector(5, 0, 0))
            s.cancel()
            self.assertTrue(obj.Placement.Base.isEqual(App.Vector(), 1e-9))

    def test_sessions_on_different_documents_are_independent(self):
        other = App.newDocument("other")
        c = make_rectangle(3, 3, doc=other)
        other.recompute()
        s1 = begin_preview([self.a])
        s2 = begin_preview([c])
        s1.move(App.Vector(10, 0, 0))
        s2.move(App.Vector(0, 7, 0))
        s1.cancel()
        s2.commit()
        self.assertTrue(self.a.Placement.Base.isEqual(App.Vector(0, 0, 0), 1e-9))
        self.assertTrue(c.Placement.Base.isEqual(App.Vector(0, 7, 0), 1e-9))


class TestCancelAfterAnotherTransaction(unittest.TestCase):
    """A command that opens its own transaction during a session replaces
    the session's (the document holds one). Cancel still gives back the
    placements and the derived state, whatever that command did with its
    transaction, and adds no undo step of its own."""

    # the same scene: a turned rectangle at x 5, the base of a 2-element array
    setUp = TestCommitAndCancel.setUp
    state = TestCommitAndCancel.state

    def other_command(self, end):
        self.doc.openTransaction("Other")
        if end:
            getattr(self.doc, end)()

    def cancelled_after(self, end):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        self.other_command(end)
        s.cancel()
        self.assertEqual(self.state(), self.before)
        self.assertEqual(self.doc.recompute(), 0)  # nothing left behind

    def test_the_other_transaction_was_aborted(self):
        self.cancelled_after("abortTransaction")
        self.assertEqual(self.doc.UndoNames, self.undo_before)

    def test_the_other_transaction_was_committed(self):
        self.cancelled_after("commitTransaction")
        self.assertEqual(self.doc.UndoNames, self.undo_before + ["Other"])

    def test_the_other_transaction_is_still_open(self):
        self.cancelled_after(None)
        self.assertEqual(self.doc.UndoNames, self.undo_before)

    def test_the_array_still_follows_its_base_afterwards(self):
        self.cancelled_after("abortTransaction")
        self.a.Placement = App.Placement(App.Vector(0, 0, 7), App.Rotation())
        self.doc.recompute()
        self.assertEqual([round(p.Base.z, 9) for p in self.arr.PlacementList], [7, 7])

    def test_a_usual_cancel_writes_nothing_back(self):
        s = begin_preview([self.a])
        s.move(App.Vector(10, 0, 0))
        recomputes = self.doc.recompute_count
        s.cancel()
        self.assertEqual(self.doc.recompute_count, recomputes)
        self.assertEqual(self.state(), self.before)


if __name__ == "__main__":
    unittest.main()
