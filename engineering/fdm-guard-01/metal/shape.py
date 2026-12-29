"""FDM-GUARD-01. Work in (panel station, height, outward distance) mm."""

from dataclasses import dataclass

import cadquery as cq
import numpy as np
from audit import check
from sheets import SHEETS, patterns

FACES = ("front", "back", "left", "right")


def box(a, b, c, d, e, f):
    return cq.Solid.makeBox(b - a, d - c, f - e, (a, c, e))


def rect(a, b, c, d, e, f, axis="Z", r=1.5):
    shape = box(a, b, c, d, e, f)
    return cq.Workplane(obj=shape).edges("|" + axis).fillet(r).val()


def join(parts):
    return parts[0].fuse(*parts[1:]).clean()


def wall_slot(u, z, angle):
    p = cq.Workplane("XY", origin=(u, z, -4))
    return (
        (p.circle(2.75) if angle is None else p.slot2D(8.5, 5.5, 90)).extrude(9).val()
    )


def floor_slot(u, z):
    return (
        cq.Workplane("XZ", origin=(u, z + 1, -14.7))
        .slot2D(8.5, 5.5, 90)
        .extrude(6)
        .val()
    )


@dataclass
class Face:
    model: str
    name: str

    def __post_init__(self):
        self.side = self.name in ("left", "right")
        self.sign = 1 if self.name in ("right", "back") else -1
        self.ten = self.model.startswith("10")
        self.short = self.model.startswith("3")
        x, y, self.h, _ = SHEETS[self.model]
        self.t, self.wall = (y, x) if self.side else (x, y)
        self.backers = not self.side and self.t < 200
        self.axis = int(not self.side)
        self.u = 1 - self.axis
        self.normal = np.eye(3)[self.axis] * self.sign
        self.holes = next(
            holes for name, _, holes in patterns(self.model) if name == self.name
        )
        self.extent = self.t - 3.4 if self.side else self.t + 3
        self.top = self.h - (5 if self.ten else 6)
        self.z0 = 36 if self.ten and self.name == "front" else 0

    def world(self, s):
        # (u,z,n) -> (u,wall+n,z) or (wall+n,u,z)
        s = s.rotate((0, 0, 0), (1, 0, 0), 90)
        if self.side:
            s = s.rotate((0, 0, 0), (0, 0, 1), 90)
            if self.sign < 0:
                s = s.mirror("YZ")
        elif self.sign > 0:
            s = s.mirror("XZ")
        return s.translate(tuple(self.normal * self.wall))

    def purpose(self, u, v, angle):
        if angle is not None:
            return "floor bracket"
        if v < 20:
            return "guard"
        if self.side and (self.ten or (abs(u) == 45 if self.short else abs(u) != 95)):
            return "rail"
        return "guard"

    def bare(self, u, v, angle):
        return self.purpose(u, v, angle) == "rail" and (
            self.short or (-21 < u < -20 if self.ten else abs(u) > 1)
        )

    def tabs(self):
        for u, v, angle in self.holes:
            if self.bare(u, v, angle):
                continue
            lower = v < 20 or angle is not None
            center = self.side and not self.ten and not self.short and abs(u) < 1
            half = (
                (10 if self.side else 11)
                if self.ten and not lower
                else (12 if self.ten and self.side and abs(u) == 31 else 14)
            )
            if lower:
                base = 36 if v > 40 else 0
                end = base + (23.5 if self.ten and self.side and u == -31 else 25)
            else:
                base = None
                end = 56.5 if self.ten else self.h - 26.5
                if center:
                    end = max(40, v - 65.5 + 55) if self.h > 70 else 40
            yield u, v, angle, half, base, end, center

    def build(self):
        t, h, e = self.t, self.h, self.extent
        solids = [box(-e, e, self.top, h, 0.3, 3), box(-e, e, h - 1, h, -2.1, 3)]
        cuts = []
        if self.side:
            for s in (-1, 1):
                a, b = sorted((s * (e - 1.2), s * e))
                base = 36 if self.ten and s < 0 else 0
                solids.append(box(a, b, base, h, 0.3, 3))
                # Pocket behind the jamb for the end frame's inner leaf.
                # 0.20 radial/vertical relief and 0.40 at the blind end.
                cuts.append(box(a, b, base, h - 0.7, 0.3, 1.7))
                # 0.40 external butt, two horizontal leaves with 0.16 vertical relief.
                a, b = sorted((s * (e - 2), s * (e + 0.1)))
                cuts.append(box(a, b, h - 1.01, h - 0.42, -3, 0.3))
        else:
            for sign in (-1, 1):

                def edge(a, b, c, d, f, g, sign=sign):
                    return box(*sorted((sign * (t + a), sign * (t + b))), c, d, f, g)

                solids.extend(
                    [
                        edge(-3.7, 3, self.z0, h, 0.3, 3),
                        edge(0.3, 3, self.z0, h, -3, 3),
                        # Back the 0.40 seam, overlapping the jamb by 0.80.
                        edge(0.3, 1.5, self.z0, h - 0.9, -4.2, -3),
                        edge(-2.1, 0.3, h - 1, h - 0.58, -5, -2),
                    ]
                )
                # Close the underside underneath each narrow corner return.
                if self.ten:
                    solids.append(edge(-3.2, 3, self.z0 - 1.4, self.z0, -5, -2))
                else:
                    x = sign * (t - 5)
                    solids.extend(
                        [
                            rect(x - 7.5, x + 7.5, -6, 0, -12.5, 2.5, "Y", 2),
                            edge(-3.2, 3, -1.4, 0, -15, -2),
                        ]
                    )
        steps = (
            [(-e, 0, 36), (0, e, 0)] if self.side and self.ten else [(-e, e, self.z0)]
        )
        for a, b, z in steps:
            solids.append(box(a, b, z, z + 3.7, 0.3, 3))
            lo, hi = (a, b) if not self.side or self.ten else (a + 10, b - 10)
            solids.append(box(lo, hi, z - 3, z, -3.2, 3))
            if self.side:
                for q in [lo, hi]:
                    if q == 0:
                        continue
                    m, n = sorted((q, q - (2 if q > 0 else -2)))
                    cuts.append(box(m, n, z - 1.6, z, -4, 4))
            if self.ten and self.side and z == 0:
                # Guard the vertical cut, leaving the centre opening clear.
                solids.extend(
                    [box(-2.4, 1.2, 0, 39.7, 0.3, 3), box(-2.4, 0, 2.5, 34, -2.1, 3)]
                )
        for u, v, angle, w, z, end, center in self.tabs():
            a, b = u - w, u + w
            if z is None:
                if self.ten or (center and self.h < 70):
                    solids.append(box(a, b, end, h, 0, 3))
                else:
                    solids.append(
                        rect(a, b, end, h + 4, 0, 3).intersect(box(a, b, end, h, -1, 4))
                    )
                if self.purpose(u, v, angle) == "guard" and not self.backers:
                    # Preserve the actual inner bearing for the immutable screw stack.
                    solids.append(
                        box(u - 10, u + 10, end, h - 1, -2.5, -1.5)
                        if self.ten
                        else rect(u - 10, u + 10, end, h + 3, -2.5, -1.5).intersect(
                            box(a, b, end, h - 1, -3, 0)
                        )
                    )
            else:
                solids.append(
                    rect(a, b, z - 5, end, 0, 3).intersect(box(a, b, z, end, -1, 4))
                )
                if angle is not None:
                    solids.append(
                        rect(a, b, z - 3, z, -25, 7, "Y").intersect(
                            box(a, b, z - 4, z + 1, -26, 3)
                        )
                    )
                    cuts.append(floor_slot(u, z))
            cuts.append(wall_slot(u, v, angle))
        result = join(solids).cut(*cuts).clean()
        if self.side:
            # All retained OD15 side bearing faces lie 0.000003 inside nominal.
            # Register the complete bed face, never notch an individual washer.
            result = result.cut(box(-300, 300, -10, 100, 2.999997, 4)).clean()
        check(
            result.isValid() and len(result.Solids()) == 1,
            (self.name, "frame", len(result.Solids())),
        )
        return result

    def pads(self):
        if self.backers:
            for u, v, angle, w, base, end, center in self.tabs():
                if base is not None:
                    continue
                # Same 1 mm internal bearing at the existing upper bolt. A 0.4 mm
                # clearance to the cap lets the backing plate be placed from inside.
                pad = rect(u - 10, u + 10, end, self.h - 1.4, -2.5, -1.5)
                yield u, v, self.world(pad.cut(wall_slot(u, v, None)).clean())

    def divide(self, shape, station):
        # Cut once through the two bands. Keep the full tab and hole on one side.
        # First part carries the recessed skirt, lower cap leaf and upper floor leaf.
        k = station
        h = self.h
        z = self.z0
        left = join(
            [
                box(-300, k - 0.2, -10, 100, -40, 5),
                box(k - 0.3, k + 2, z, h - 1, 0.3, 1.5),
                box(k - 0.3, k + 2, h - 1, h - 0.58, -3, 1.5),
                box(k - 0.3, k + 2, z - 1.4, z, -4, 1.5),
            ]
        )
        right = join(
            [
                box(k + 2.4, 300, -10, 100, -40, 5),
                box(k + 0.2, k + 2.5, -10, 100, 1.7, 5),
                box(k + 0.2, k + 2.5, h - 0.42, h, -4, 5),
                box(k + 0.2, k + 2.5, z - 3, z - 1.6, -4, 5),
            ]
        )
        result = [shape.intersect(tool).clean() for tool in (left, right)]
        for sign, s in zip((-1, 1), result):
            check(s.isValid() and len(s.Solids()) == 1, (self.name, k, sign, "split"))
        return result
