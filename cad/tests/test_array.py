"""The parametric Draft Array."""

import math
import unittest

from tests import _path  # noqa: F401

import FreeCAD as App

from draftmake.make_wire import make_rectangle
from draftmake.make_array import (
    make_ortho_array, make_polar_array, make_circular_array,
)
from draftobjects.array import rect_placements, polar_placements


def positions(obj):
    return [(round(p.Base.x, 6), round(p.Base.y, 6), round(p.Base.z, 6))
            for p in obj.PlacementList]


class TestOrthoArray(unittest.TestCase):
    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)

    def test_count_is_the_product_of_the_three_numbers(self):
        a = make_ortho_array(self.rect, n_x=3, n_y=2, n_z=2, doc=self.doc)
        self.assertEqual(a.Count, 12)
        self.assertEqual(len(a.PlacementList), 12)

    def test_the_base_object_is_one_of_the_elements(self):
        a = make_ortho_array(self.rect, n_x=2, n_y=1, n_z=1, doc=self.doc)
        self.assertIn((0.0, 0.0, 0.0), positions(a))

    def test_elements_sit_on_the_interval_grid(self):
        a = make_ortho_array(self.rect, v_x=App.Vector(20, 0, 0),
                             v_y=App.Vector(0, 30, 0), n_x=2, n_y=2, n_z=1,
                             doc=self.doc)
        self.assertEqual(sorted(positions(a)),
                         sorted([(0, 0, 0), (0, 30, 0), (20, 0, 0), (20, 30, 0)]))

    def test_changing_a_parameter_reprices_the_array(self):
        a = make_ortho_array(self.rect, n_x=2, n_y=1, n_z=1, doc=self.doc)
        a.NumberX = 4
        self.doc.recompute()
        self.assertEqual(a.Count, 4)
        self.assertEqual(len(a.Shape.Children), 4)

    def test_the_shape_carries_one_copy_per_placement(self):
        a = make_ortho_array(self.rect, n_x=3, n_y=1, n_z=1, doc=self.doc)
        self.assertEqual(len(a.Shape.Children), a.Count)

    def test_moving_the_base_moves_every_element(self):
        a = make_ortho_array(self.rect, n_x=2, n_y=1, n_z=1, doc=self.doc)
        self.rect.Placement = App.Placement(App.Vector(0, 0, 9), App.Rotation())
        self.doc.recompute()
        for p in a.PlacementList:
            self.assertAlmostEqual(p.Base.z, 9)

    def test_rect_placements_is_pure(self):
        pls = rect_placements(App.Placement(), App.Vector(10, 0, 0),
                              App.Vector(0, 10, 0), App.Vector(0, 0, 10), 2, 2, 1)
        self.assertEqual(len(pls), 4)


class TestPolarArray(unittest.TestCase):
    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)
        self.rect.Placement = App.Placement(App.Vector(100, 0, 0), App.Rotation())
        self.doc.recompute()

    def test_a_full_circle_of_four_puts_one_element_every_ninety_degrees(self):
        a = make_polar_array(self.rect, number=4, angle=360, doc=self.doc)
        self.assertEqual(a.Count, 4)
        got = sorted((round(p.Base.x, 6), round(p.Base.y, 6)) for p in a.PlacementList)
        want = sorted([(100, 0), (0, 100), (-100, 0), (-0, -100)])
        for (gx, gy), (wx, wy) in zip(got, want):
            self.assertAlmostEqual(gx, wx, places=6)
            self.assertAlmostEqual(gy, wy, places=6)

    def test_every_element_keeps_its_distance_from_the_centre(self):
        a = make_polar_array(self.rect, number=7, angle=360, doc=self.doc)
        for p in a.PlacementList:
            self.assertAlmostEqual(p.Base.Length, 100, places=6)

    def test_a_partial_sweep_puts_the_last_element_on_the_far_end(self):
        a = make_polar_array(self.rect, number=3, angle=90, doc=self.doc)
        self.assertEqual(a.Count, 3)
        angles = sorted(round(math.degrees(p.Rotation.Angle), 6) for p in a.PlacementList)
        self.assertEqual(angles, [0.0, 45.0, 90.0])

    def test_the_elements_are_turned_as_well_as_moved(self):
        a = make_polar_array(self.rect, number=4, angle=360, doc=self.doc)
        turned = [round(math.degrees(p.Rotation.Angle), 6) for p in a.PlacementList]
        self.assertIn(90.0, turned)

    def test_an_interval_along_the_axis_lifts_each_successive_element(self):
        a = make_polar_array(self.rect, number=4, angle=360,
                             interval_axis=App.Vector(0, 0, 10), doc=self.doc)
        self.assertEqual(sorted(round(p.Base.z, 6) for p in a.PlacementList),
                         [0.0, 10.0, 20.0, 30.0])

    def test_a_centre_away_from_the_origin_is_respected(self):
        a = make_polar_array(self.rect, number=2, angle=360,
                             center=App.Vector(50, 0, 0), doc=self.doc)
        self.assertTrue(a.PlacementList[1].Base.isEqual(App.Vector(0, 0, 0), 1e-6))

    def test_polar_placements_is_pure(self):
        pls = polar_placements(App.Placement(App.Vector(10, 0, 0), App.Rotation()),
                               App.Vector(0, 0, 0), 360, 4,
                               App.Vector(0, 0, 1), App.Vector(0, 0, 0))
        self.assertEqual(len(pls), 4)


class TestCircularArray(unittest.TestCase):
    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)

    def test_the_base_is_the_first_element(self):
        a = make_circular_array(self.rect, r_distance=50, tan_distance=25,
                                number=2, doc=self.doc)
        self.assertTrue(a.PlacementList[0].Base.isEqual(App.Vector(), 1e-9))

    def test_each_ring_sits_at_its_radius(self):
        a = make_circular_array(self.rect, r_distance=50, tan_distance=100,
                                number=3, doc=self.doc)
        radii = sorted({round(p.Base.Length, 3) for p in a.PlacementList})
        self.assertEqual(radii, [0.0, 50.0, 100.0])

    def test_symmetry_rounds_the_ring_population_down(self):
        plain = make_circular_array(self.rect, r_distance=50, tan_distance=25,
                                    number=2, symmetry=1, doc=self.doc)
        four = make_circular_array(self.rect, r_distance=50, tan_distance=25,
                                   number=2, symmetry=4, doc=self.doc)
        self.assertEqual((four.Count - 1) % 4, 0)
        self.assertLessEqual(four.Count, plain.Count)

    def test_a_ring_too_tight_to_hold_a_copy_is_skipped(self):
        a = make_circular_array(self.rect, r_distance=50, tan_distance=100000,
                                number=3, doc=self.doc)
        self.assertEqual(a.Count, 1)


class TestZeroElementsIsAnAnswer(unittest.TestCase):
    """An array that derives no elements says so: Count 0, an empty
    PlacementList and a shape with nothing in it -- never what an earlier
    recompute left behind."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)
        self.arr = make_ortho_array(self.rect, n_x=3, n_y=2, n_z=1, doc=self.doc)

    def assertEmpty(self, arr):
        self.assertEqual(arr.Count, 0)
        self.assertEqual(list(arr.PlacementList), [])
        self.assertEqual(len(arr.Shape.Children), 0)
        self.assertEqual(arr.Shape.Points, [])

    def test_setting_any_number_to_zero_empties_the_array(self):
        for prop in ("NumberX", "NumberY", "NumberZ"):
            with self.subTest(prop=prop):
                self.setUp()
                setattr(self.arr, prop, 0)
                self.doc.recompute()
                self.assertEmpty(self.arr)

    def test_an_array_made_with_zero_elements_is_empty(self):
        arr = make_ortho_array(self.rect, n_x=0, n_y=1, n_z=1, doc=self.doc)
        self.assertEmpty(arr)

    def test_an_empty_array_fills_again_when_the_number_comes_back(self):
        self.arr.NumberX = 0
        self.doc.recompute()
        self.arr.NumberX = 2
        self.doc.recompute()
        self.assertEqual(self.arr.Count, 4)
        self.assertEqual(len(self.arr.PlacementList), 4)
        self.assertEqual(len(self.arr.Shape.Children), 4)

    def test_an_empty_array_stays_empty_when_its_base_moves(self):
        self.arr.NumberZ = 0
        self.doc.recompute()
        self.rect.Placement = App.Placement(App.Vector(0, 0, 9), App.Rotation())
        self.doc.recompute()
        self.assertEmpty(self.arr)

    def test_an_array_without_a_base_is_empty(self):
        # nothing to stamp is no elements, not the last base's copies
        self.arr.Base = None
        self.doc.recompute()
        self.assertEmpty(self.arr)

    def test_an_array_given_its_base_back_fills_again(self):
        self.arr.Base = None
        self.doc.recompute()
        self.arr.Base = self.rect
        self.doc.recompute()
        self.assertEqual(self.arr.Count, 6)
        self.assertEqual(len(self.arr.Shape.Children), 6)

    def test_emptying_an_array_is_undone_with_its_session(self):
        from draftfunctions.preview import begin_preview
        self.arr.NumberX = 0
        self.doc.recompute()
        s = begin_preview([self.rect])
        s.move(App.Vector(0, 0, 9))
        self.assertEmpty(self.arr)
        s.cancel()
        self.assertEmpty(self.arr)


class TestPolarAndCircularCounts(unittest.TestCase):
    """The number of a polar array counts its elements, the base included,
    and the number of a circular array counts its rings, the base being the
    first. So 0 (or less) is no elements, and 1 is the base alone -- for
    any sweep angle."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)
        self.rect.Placement = App.Placement(App.Vector(100, 0, 0), App.Rotation())
        self.doc.recompute()

    def assertJustTheBase(self, arr):
        self.assertEqual(arr.Count, 1)
        self.assertEqual(len(arr.PlacementList), 1)
        self.assertTrue(arr.PlacementList[0].isSame(self.rect.Placement, 1e-9))

    def assertEmpty(self, arr):
        self.assertEqual(arr.Count, 0)
        self.assertEqual(list(arr.PlacementList), [])
        self.assertEqual(len(arr.Shape.Children), 0)

    def test_a_polar_array_of_one_is_the_base_for_any_angle(self):
        for angle in (360, 180, 90):
            with self.subTest(angle=angle):
                self.assertJustTheBase(
                    make_polar_array(self.rect, number=1, angle=angle, doc=self.doc))

    def test_a_polar_array_of_zero_or_less_is_empty_for_any_angle(self):
        for number in (0, -2):
            for angle in (360, 180):
                with self.subTest(number=number, angle=angle):
                    self.assertEmpty(
                        make_polar_array(self.rect, number=number, angle=angle, doc=self.doc))

    def test_a_polar_array_set_to_zero_empties(self):
        a = make_polar_array(self.rect, number=5, angle=360, doc=self.doc)
        a.NumberPolar = 0
        self.doc.recompute()
        self.assertEmpty(a)

    def test_a_polar_array_of_two_still_spans_the_angle(self):
        a = make_polar_array(self.rect, number=2, angle=90, doc=self.doc)
        self.assertTrue(a.PlacementList[1].Base.isEqual(App.Vector(0, 100, 0), 1e-6))

    def test_polar_placements_of_zero_and_one(self):
        base = App.Placement(App.Vector(10, 0, 0), App.Rotation())
        args = (App.Vector(0, 0, 0), 180)
        self.assertEqual(polar_placements(base, *args, 0, App.Vector(0, 0, 1), None), [])
        one = polar_placements(base, *args, 1, App.Vector(0, 0, 1), None)
        self.assertEqual(len(one), 1)
        self.assertTrue(one[0].isSame(base, 1e-9))

    def test_a_circular_array_of_one_ring_is_the_base(self):
        self.assertJustTheBase(
            make_circular_array(self.rect, r_distance=50, tan_distance=25,
                                number=1, center=App.Vector(100, 0, 0), doc=self.doc))

    def test_a_circular_array_of_zero_rings_or_less_is_empty(self):
        for number in (0, -1):
            with self.subTest(number=number):
                self.assertEmpty(
                    make_circular_array(self.rect, r_distance=50, tan_distance=25,
                                        number=number, center=App.Vector(100, 0, 0),
                                        doc=self.doc))


class TestCircularArrayFrames(unittest.TestCase):
    """A circular array's Center and Axis are global, as a polar array's
    are: each ring is the base pushed out by the ring's radius, then turned
    about the global axis through the global centre. The answer must not
    depend on where the base sits or how it is turned -- the identity
    placement is the one case where a local reading would agree."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)

    def place(self, base, rot=App.Rotation()):
        self.rect.Placement = App.Placement(base, rot)
        self.doc.recompute()

    def ring(self, center=App.Vector(0, 0, 0), axis=App.Vector(0, 0, 1)):
        """Ring 1 of a circular array, r 50 and tangential 100: 3 elements,
        since floor(2 * pi * 50 / 100) = 3."""
        a = make_circular_array(self.rect, r_distance=50, tan_distance=100,
                                number=2, center=center, axis=axis, doc=self.doc)
        self.assertEqual(a.Count, 4)
        return a.PlacementList[1:]

    def test_a_turned_base_keeps_the_ring_square_to_the_axis(self):
        self.place(App.Vector(0, 0, 0), App.Rotation(App.Vector(1, 0, 0), 90))
        for p in self.ring():
            self.assertAlmostEqual(p.Base.z, 0, places=9)
            self.assertAlmostEqual(p.Base.Length, 50, places=9)

    def test_a_base_on_the_centre_has_its_rings_at_their_radius(self):
        centre = App.Vector(100, 20, 0)
        self.place(centre)
        for p in self.ring(center=centre):
            self.assertAlmostEqual((p.Base - centre).Length, 50, places=9)

    def test_a_base_off_the_centre_turns_about_the_centre(self):
        # pushed out by 50 along -x from x 100 is x 50, then turned about
        # the origin in steps of 120 degrees
        self.place(App.Vector(100, 0, 0))
        got = sorted((round(p.Base.x, 6), round(p.Base.y, 6)) for p in self.ring())
        h = round(50 * math.sin(math.radians(120)), 6)
        self.assertEqual(got, sorted([(50.0, 0.0), (-25.0, h), (-25.0, -h)]))

    def test_a_ring_matches_a_polar_array_of_the_pushed_out_base(self):
        # base moved and turned; a polar array of 3 over 360 degrees of the
        # base pushed out by 50 must give exactly ring 1
        rot = App.Rotation(App.Vector(1, 1, 0), 40)
        start = App.Vector(30, -20, 7)
        centre = App.Vector(5, 5, 0)
        axis = App.Vector(0, 0, 1)
        self.place(start, rot)
        ring = self.ring(center=centre, axis=axis)
        pushed = make_rectangle(10, 5, doc=self.doc)
        pushed.Placement = App.Placement(start + App.Vector(-50, 0, 0), rot)
        self.doc.recompute()
        polar = make_polar_array(pushed, number=3, angle=360, center=centre,
                                 axis=axis, doc=self.doc)
        self.assertEqual(len(ring), len(polar.PlacementList))
        for want in polar.PlacementList:
            self.assertTrue(any(p.isSame(want, 1e-9) for p in ring), f"{want} not in ring")

    def test_an_identity_base_is_unchanged(self):
        self.place(App.Vector(0, 0, 0))
        got = sorted((round(p.Base.x, 6), round(p.Base.y, 6)) for p in self.ring())
        h = round(50 * math.sin(math.radians(120)), 6)
        self.assertEqual(got, sorted([(-50.0, 0.0), (25.0, h), (25.0, -h)]))


class TestArrayFollowsItsInputs(unittest.TestCase):
    """An array's derived state follows every input after a recompute,
    including the objects it reads (its base, its axis reference), however
    many things changed in the same recompute -- its own placement too."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)
        self.arr = make_ortho_array(self.rect, v_x=App.Vector(20, 0, 0),
                                    n_x=2, n_y=1, n_z=1, doc=self.doc)

    def lift(self, obj, z):
        obj.Placement = App.Placement(App.Vector(0, 0, z), App.Rotation())

    def test_base_and_array_moved_in_one_recompute(self):
        self.lift(self.rect, 9)
        self.lift(self.arr, 100)
        self.doc.recompute()
        self.assertEqual(positions(self.arr), [(0, 0, 9), (20, 0, 9)])
        # the shape is the derived placements with the array's own on top
        self.assertEqual({round(p.z, 6) for p in self.arr.Shape.Points}, {109})

    def test_base_reshaped_and_array_moved_in_one_recompute(self):
        self.rect.Points = [App.Vector(0, 0, 0), App.Vector(30, 0, 0),
                            App.Vector(30, 5, 0), App.Vector(0, 5, 0)]
        self.lift(self.arr, 100)
        self.doc.recompute()
        xs = {round(p.x, 6) for p in self.arr.Shape.Points}
        self.assertEqual(xs, {0, 30, 20, 50})

    def test_the_array_moved_alone_keeps_its_derived_placements(self):
        before = positions(self.arr)
        self.lift(self.arr, 100)
        self.doc.recompute()
        self.assertEqual(positions(self.arr), before)
        self.assertEqual({round(p.z, 6) for p in self.arr.Shape.Points}, {100})

    def test_axis_reference_and_array_moved_in_one_recompute(self):
        ref = make_rectangle(1, 1, doc=self.doc)
        polar = make_polar_array(self.rect, number=2, angle=360, doc=self.doc)
        polar.AxisReference = ref
        self.doc.recompute()
        ref.Placement = App.Placement(App.Vector(50, 0, 0), App.Rotation())
        self.lift(polar, 100)
        self.doc.recompute()
        # two elements over 360 degrees: the copy is the base turned 180
        # degrees about the reference's origin, x 50, so it sits at x 100
        self.assertEqual(positions(polar), [(0, 0, 0), (100, 0, 0)])

    def test_previewing_base_and_array_together(self):
        from draftfunctions.preview import begin_preview
        before = positions(self.arr)
        s = begin_preview([self.rect, self.arr])
        s.move(App.Vector(0, 0, 9))
        self.assertEqual(positions(self.arr), [(0, 0, 9), (20, 0, 9)])
        s.commit()
        self.assertEqual(positions(self.arr), [(0, 0, 9), (20, 0, 9)])
        self.doc.undo()
        self.assertEqual(positions(self.arr), before)


class TestReopeningAnArray(unittest.TestCase):
    """Reopening drops the changes recorded before the save, on every path
    through the array's restore, as `DraftObject.onDocumentRestored` asks
    of every subclass."""

    def setUp(self):
        self.doc = App.newDocument("test")
        App.ActiveDocument = self.doc
        self.rect = make_rectangle(10, 5, doc=self.doc)
        self.arr = make_ortho_array(self.rect, v_x=App.Vector(20, 0, 0),
                                    n_x=2, n_y=1, n_z=1, doc=self.doc)
        # a change recorded and saved before any recompute ran
        self.arr.Placement = App.Placement(App.Vector(100, 0, 0), App.Rotation())
        self.assertEqual(self.arr.Proxy.props_changed, ["Placement"])

    def reopen_and_follow_the_base(self):
        self.doc.restoreFromBuffer(self.doc.saveToBuffer())
        self.assertFalse(hasattr(self.arr.Proxy, "props_changed"))
        self.rect.Placement = App.Placement(App.Vector(0, 0, 7), App.Rotation())
        self.doc.recompute()
        self.assertEqual(positions(self.arr), [(0, 0, 7), (20, 0, 7)])

    def test_a_file_that_carries_count_and_placementlist(self):
        self.reopen_and_follow_the_base()

    def test_a_file_from_before_placementlist(self):
        self.arr.removeProperty("PlacementList")
        self.reopen_and_follow_the_base()
        self.assertTrue(hasattr(self.arr, "PlacementList"))


if __name__ == "__main__":
    unittest.main()
