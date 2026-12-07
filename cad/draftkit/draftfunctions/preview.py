# SPDX-License-Identifier: LGPL-2.1-or-later
# ***************************************************************************
# *   Copyright (c) 2026 FreeCAD Developers                                  *
# *   This program is free software under the LGPL; see LICENCE.             *
# ***************************************************************************
"""Previewable placement.

Move, Rotate and Scale each apply their transformation the moment they are
called. The interactive tools want to SHOW a transformation first and only
write it into the document when the user accepts it, and they want to do that
for a whole selection at once rather than one object at a time.

A `PreviewSession` holds a transformation over a set of objects. While the
session is open the document shows the transformed state; `commit` makes it
permanent as a single undoable step and `cancel` puts everything back.

A session holds one transformation, measured from the placements the
objects had when it opened; a new one replaces the last. The session runs
inside one document transaction, opened before anything is shown, so commit
keeps exactly what was shown and cancel aborts back to the document as it
was. One object is a set of one, and a group stands for its contents.
A document has at most one open session.
"""

import weakref

import FreeCAD as App

from draftutils import gui_utils
from draftutils import utils


# The open session of each document. A document holds one open transaction,
# and opening a second replaces the first, so two sessions on one document
# would break each other: the first could no longer cancel or undo.
_open_sessions = weakref.WeakKeyDictionary()


class PreviewSession:
    """A transformation shown over a set of objects before it is committed."""

    def __init__(self, objects, label="Preview"):
        # One object is a set of one, as in Move: a group, alone or in a
        # list, brings in everything inside it (the group itself is held,
        # for selection, but not moved; see `_moving` below).
        if not isinstance(objects, list):
            objects = [objects]
        self.objects = utils.filter_objects(utils.get_group_contents(objects))

        if not self.objects:
            raise ValueError("A preview needs at least one object.")

        self.label = label
        self.document = self.objects[0].Document
        # The session is one transaction in one document: across two, cancel
        # and undo could only ever cover the first.
        if any(obj.Document is not self.document for obj in self.objects):
            raise ValueError("A preview covers objects of one document only.")
        self.transform = App.Placement()
        # What is transformed is what Move and Rotate transform: a group
        # stands for its contents, which are in the set already, and its own
        # Placement is left alone (a real App::DocumentObjectGroup has none).
        self._moving = [
            obj for obj in self.objects
            if not obj.isDerivedFrom("App::DocumentObjectGroup") and hasattr(obj, "Placement")
        ]
        self._originals = {obj.Name: App.Placement(obj.Placement) for obj in self._moving}
        # The session's one transaction opens before anything is shown, so
        # its snapshot is the document as it was: committing makes the whole
        # session one undo step back to that state, and cancelling aborts it,
        # which restores every property of every object, derived state and
        # downstream objects included, without touching the undo stack.
        # The document holds one open transaction at a time, so a second
        # session is refused here. A command that opens its own transaction
        # while this session is open still replaces its snapshot; `cancel`
        # then puts the placements back itself, but a commit has no snapshot
        # left to undo to.
        if self.document in _open_sessions:
            raise RuntimeError(
                "A preview session is already open on this document; "
                "commit or cancel it first."
            )
        self.document.openTransaction(self.label)
        _open_sessions[self.document] = self
        self._active = True

    # -- state -------------------------------------------------------------
    @property
    def is_active(self):
        return self._active

    def original_placement(self, obj):
        """The placement `obj` had when the session opened."""
        return App.Placement(self._originals[obj.Name])

    def placements(self):
        """What the preview is currently showing, per transformed object."""
        return {obj.Name: App.Placement(obj.Placement) for obj in self._moving}

    # -- driving the preview ----------------------------------------------
    def set_transform(self, placement):
        """Show `placement`, applied in global coordinates, over the set.

        It replaces whatever was shown before: it is applied to the
        placements the objects had when the session opened, never to what
        the last preview left them at.
        """
        self._check_active()
        self.transform = App.Placement(placement)
        for obj in self._moving:
            obj.Placement = self.transform * self.original_placement(obj)
        self.document.recompute()
        return self

    def move(self, vector):
        """Show a translation by `vector`."""
        return self.set_transform(App.Placement(App.Vector(vector), App.Rotation()))

    def rotate(self, angle, center=App.Vector(0, 0, 0), axis=App.Vector(0, 0, 1)):
        """Show a rotation of `angle` degrees about `axis` through `center`."""
        return self.set_transform(
            App.Placement(App.Vector(0, 0, 0), App.Rotation(axis, angle), App.Vector(center))
        )

    # -- ending the session ------------------------------------------------
    def commit(self):
        """Keep what the preview is showing, as one undoable step.

        The document already shows the transformation, recomputed, so
        nothing is written again: what is kept is exactly what was shown.
        """
        self._check_active()
        self.document.commitTransaction()
        self._end()
        gui_utils.select(self.objects)
        return self.objects

    def cancel(self):
        """Put every object back the way it was when the session opened."""
        if not self._active:
            return self.objects
        self.document.abortTransaction()
        # The abort restores everything when the session's transaction is
        # still the open one. If a command opened its own meanwhile, that one
        # replaced it, and the abort cannot reach back to the session's
        # snapshot: so whatever still differs from the originals is written
        # back and recomputed, which is at least what the session showed
        # undone. In the usual case nothing differs and nothing is written.
        moved = [
            obj for obj in self._moving
            if self.document.getObject(obj.Name) is obj
            and not obj.Placement.isSame(self._originals[obj.Name], 0)
        ]
        for obj in moved:
            obj.Placement = self.original_placement(obj)
        if moved:
            self.document.recompute()
        self._end()
        return self.objects

    def _end(self):
        self._active = False
        if _open_sessions.get(self.document) is self:
            del _open_sessions[self.document]

    def _check_active(self):
        if not self._active:
            raise RuntimeError("This preview session has already ended.")


def begin_preview(objects, label="Preview"):
    """Open a preview session over `objects`."""
    return PreviewSession(objects, label=label)
