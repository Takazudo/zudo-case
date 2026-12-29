// Quote-only partition of the reviewed rim(), guardTab() and guardLip() solids.
import assert from 'node:assert/strict';
import { Vector3 } from '../public/previews/viewer/shared/vendor/three.module.js';
import init from 'manifold-3d';
const kernel = await init();
kernel.setup();
const { Mesh, Manifold } = kernel;
export function solid(coords) {
  const points = new Map(),
    vertices = [],
    triangles = [];
  for (let i = 0; i < coords.length; i += 3) {
    const key = coords.slice(i, i + 3).join();
    if (!points.has(key)) {
      points.set(key, points.size);
      vertices.push(coords[i], coords[i + 1], coords[i + 2]);
    }
    triangles.push(points.get(key));
  }
  return new Manifold(
    new Mesh({
      numProp: 3,
      vertProperties: new Float32Array(vertices),
      triVerts: new Uint32Array(triangles),
    }),
  );
}

export function guards(parts) {
  const groups = new Map(),
    owned = [];
  const keep = (m) => {
    owned.push(m);
    return m;
  };
  const result = [],
    audits = [];
  try {
    for (const [index, p] of parts.entries()) {
      if (p.tag !== 'pa') continue;
      const axis = p.move[0] ? 1 : 0;
      const key =
        p.layer + '/' + (axis === 1 ? (p.move[0] < 0 ? 'left' : 'right') : p.move[1] < 0 ? 'front' : 'rear');
      if (!groups.has(key)) groups.set(key, []);
      const [lo, hi] = p.bounds;
      groups
        .get(key)
        .push({
          index,
          p,
          lo: lo[axis],
          hi: hi[axis],
          center: (lo[axis] + hi[axis]) / 2,
          m: keep(solid(p.geo.attributes.position.array)),
        });
    }
    // walls() emits left and right before front and rear. Give side
    // seats priority at corners, keeping each moving layer separate.
    const prior = [];
    for (const [face, items] of groups) {
      // rim() emits four long slabs per span, plus 8 mm corner posts.
      const spans = [];
      for (const item of items) {
        if (!item.p.name.endsWith('ガード') || item.hi - item.lo <= 8.01) continue;
        if (!spans.some((s) => s.lo === item.lo)) spans.push({ ...item, items: [] });
      }
      spans.sort((a, b) => a.lo - b.lo);
      assert.ok(spans.length);
      for (const span of spans)
        assert.equal(items.filter((x) => x.lo === span.lo && x.hi === span.hi).length, 4);
      for (const item of items) {
        const span = spans.find((s, i) => !spans[i + 1] || item.center <= (s.hi + spans[i + 1].lo) / 2);
        span.items.push(item);
      }

      // Prioritise the outer spans on 84HP so neither end tab is cut by the
      // middle strip. Otherwise the negative span owns a centred screw tab.
      if (spans.length === 3) spans.push(spans.splice(1, 1)[0]);
      for (const span of spans) {
        const raw = keep(Manifold.union(span.items.map((x) => x.m)));
        let unit = raw;
        const deductions = [];
        for (const prev of prior) {
          if (prev.layer !== span.p.layer) continue;
          const overlap = keep(unit.intersect(prev.shell)).volume();
          if (overlap <= 1e-6) continue;
          deductions.push({ owner: prev.id, volume_mm3: overlap });
          unit = keep(unit.subtract(prev.shell));
        }
        const shells = unit.decompose().map(keep);
        for (const shell of shells) {
          const members = span.items.filter((x) => keep(shell.intersect(x.m)).volume() > 1e-5);
          const holes = members.filter((x) => x.p.name.includes('ねじ受け'));
          const layer = span.p.layer;
          const id = prior.length;
          prior.push({ id, layer, shell });
          const info = {
            id,
            face,
            span_mm: [span.lo, span.hi],
            indices: members.map((x) => x.index),
            tab_indices: holes.map((x) => x.index),
            volume_mm3: shell.volume(),
          };
          const { mesh, offset, sign } = toLocal(shell, face);
          info.offset_mm = offset;
          info.sign = sign;
          result.push({ info, mesh, holes: holes.map((x) => x.p) });
        }
        span.audit = {
          face,
          span_mm: [span.lo, span.hi],
          indices: span.items.map((x) => x.index),
          sum_mm3: span.items.reduce((sum, x) => sum + x.m.volume(), 0),
          union_mm3: raw.volume(),
          deductions,
          net_mm3: unit.volume(),
        };
      }
      audits.push(...spans.map((s) => s.audit));
    }
    return { result, audits };
  } finally {
    for (const m of owned) m.delete();
  }
}

// STL local axes point in the same direction on opposite faces after a
// proper half-turn. world = offset + sign * local, in mm.
function toLocal(shell, face) {
  const sign = /right|rear/.test(face) ? [-1, -1, 1] : [1, 1, 1];
  const { min, max } = shell.boundingBox();
  const offset = sign.map((s, i) => (s === 1 ? min[i] : max[i]));
  const { vertProperties, triVerts } = shell.getMesh64();
  const points = [];
  for (let i = 0; i < vertProperties.length; i += 3) {
    points.push(new Vector3(...sign.map((s, j) => Math.fround(s * (vertProperties[i + j] - offset[j])))));
  }
  const coordinates = Array.from(triVerts, (i) => points[i]);
  const dimensions = max.map((n, i) => Math.fround(n - min[i]));
  return { mesh: { coordinates, points, dimensions, genus: shell.genus() }, offset, sign };
}

// Equal solids can have different triangulation near booleans. Compare both
// directed differences instead of assuming that similar volumes imply equality.
export function sameGuard(a, b) {
  if (a.genus !== b.genus || a.dimensions.some((n, i) => Math.abs(n - b.dimensions[i]) > 0.00004))
    return false;
  const [x, y] = [a, b].map((mesh) => solid(mesh.coordinates.flatMap((p) => p.toArray())));
  const left = x.subtract(y),
    right = y.subtract(x);
  try {
    return Math.abs(left.volume()) + Math.abs(right.volume()) < 1e-6;
  } finally {
    for (const m of [x, y, left, right]) m.delete();
  }
}
export { Manifold };
