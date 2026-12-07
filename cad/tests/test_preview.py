"""The preview session.

These cover what the session already does. The feature is not finished --
see TASK_SPECIFICATION.md.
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


if __name__ == "__main__":
    unittest.main()
