// Panel coordinates are assembly U,V and thickness above the bed, in mm.
import assert from 'node:assert/strict';
import { prism, rect } from '../../../public/previews/acrylic-case/solids.js';
import { bounds, middle, size, meshPoints, round } from '../../fdm-guard-01/acrylic/geometry.mjs';
import { readStl, sha, transform } from '../../fdm-guard-01/acrylic/formats.mjs';

export const fit = { bedMm: [300, 320], brimMm: 3, stepDeg: 0.01 };
const span = size => size.map(round);
const minus = (a,b) => a.map((v,i) => v - b[i]);

function binary(points) {
  const b = Buffer.alloc(84 + 50 * points.length / 3);
  b.write('H2D-RIGHT-01 mm / study');
  b.writeUInt32LE(points.length / 3, 80);
  for (let i = 0; i < points.length; i += 3) {
    const [a,c,d] = points.slice(i,i+3);
    const u = minus(c,a), v = minus(d,a);
    const n = u.map((_,j) => u[(j+1)%3]*v[(j+2)%3] - u[(j+2)%3]*v[(j+1)%3]);
    const length = Math.hypot(...n);
    assert(length > 0, 'degenerate panel facet');
    [...n.map(x=>x/length),...a,...c,...d].forEach((x,j)=>b.writeFloatLE(x,84+i/3*50+j*4));
  }
  return b;
}

// Recover every inside contour from the vertical walls, independently of the
// hole ledger and the triangulation of the two large faces.
function contours(points, t) {
  const links = new Map();
  for (let i = 0; i < points.length; i += 3) {
    const tri = points.slice(i,i+3);
    assert(tri.every(p=>p[2] === 0 || p[2] === t), 'non-prismatic board');
    const edge = tri.filter(p=>p[2] === 0);
    if (edge.length !== 2) continue;
    for (const [a,b] of [edge,edge.toReversed()]) {
      if (!links.has(a.join())) links.set(a.join(),[]);
      links.get(a.join()).push(b);
    }
  }
  const paths = [];
  while (links.size) {
    const start = links.keys().next().value;
    let k = start;
    const path = [];
    do {
      const next = links.get(k);
      assert.equal(next?.length, 2, 'broken contour');
      links.delete(k);
      const p = next.find(p=>links.has(p.join())) ?? next.find(p=>p.join() === start);
      assert(p);
      path.push(p.slice(0,2));
      k = p.join();
    } while (k !== start);
    paths.push(path);
  }
  const area = path => size(bounds(path)).reduce((a,b)=>a*b);
  const [outer,...holes] = paths.sort((a,b)=>area(b)-area(a));
  return {outer,holes};
}

function dimensions(loop) {
  const box = bounds(loop);
  return { centerMm: span(middle(box)), sizeMm: span(size(box)) };
}

function checkHoles(holes, expected) {
  const actual = holes.map(dimensions);
  assert.equal(actual.length, expected.length, 'hole count');
  for (const h of expected) {
    const match = actual.findIndex(a=>['centerMm','sizeMm'].every(
      key=>minus(a[key],h[key]).every(v=>Math.abs(v)<0.001)));
    assert(match >= 0, 'hole mismatch '+JSON.stringify(h));
    actual.splice(match,1);
  }
}

function panel(bytes, expected) {
  const {m,points} = readStl(bytes);
  const box = bounds(points);
  const profile = contours(points,box[1][2]);
  checkHoles(profile.holes,expected);
  const volumeMm3 = round(m.volume());
  m.delete();
  return {bytes,volumeMm3,bboxMm:span(size(box)),...profile};
}

function extrude(outer,holes,t) {
  const geometry = prism(2,t/2,t,outer,holes);
  const bytes = binary(meshPoints(geometry));
  geometry.dispose();
  return bytes;
}

function toAssembly(axis,mid,t) {
  // U,V = Y,Z on the ends, X,Z on front/back and X,Y on horizontal sheets.
  // A negative Y normal keeps the transform right-handed.
  const rows = [[1,0,0,0],[0,1,0,0]];
  const sign = axis === 1 ? -1 : 1;
  rows.splice(axis,0,[0,0,sign,mid-sign*t/2]);
  return rows;
}

export function metalBoard(p) {
  const axis = /left|right/.test(p.id) ? 0 : p.id.includes('floor') ? 2 : 1;
  const raw = Buffer.from(p.data,'base64');
  const points = [];
  assert.equal(raw.length,84+50*raw.readUInt32LE(80));
  for (let offset = 96; offset < raw.length; offset += 50) {
    for (let j=0; j<3; j++) {
      const v = [0,4,8].map(k=>raw.readFloatLE(offset+12*j+k));
      points.push(transform(p.transform,v));
    }
  }
  const box = bounds(points), t = size(box)[axis];
  assert(Math.abs(t-1.5)<0.0001);
  const assemblyTransform = toAssembly(axis,middle(box)[axis],t);
  const flat = points.map(v=>{
    const q = v.filter((_,i)=>i!==axis);
    q.push(axis===1 ? box[1][axis]-v[axis] : v[axis]-box[0][axis]);
    return q;
  });
  const origin = bounds(flat)[0];
  const expected = p.holes.map(h=>({
    centerMm:[origin[0]+Number(h.u_mm),origin[1]+Number(h.v_mm)],
    sizeMm:(h.angle_deg === '90' ? [h.width_mm,h.length_mm] : [h.length_mm,h.width_mm]).map(Number),
  }));
  return {id:p.id,assemblyTransform,source:p.member,sourceSha256:p.sha256,
    ...panel(binary(flat),expected)};
}

export function acrylicBoard(p, row, node, id) {
  const {axis,mid,t,outer,holes} = p.profile;
  assert.equal(t,5);
  const expected = row.checks.holes.filter(h=>h.id.startsWith(node+'-'));
  assert(expected.every(h=>h.axis===axis));
  return {id,assemblyTransform:toAssembly(axis,mid,t),source:node,
    sourceSha256:sha(JSON.stringify(p.profile)),...panel(extrude(outer,holes,t),expected)};
}

function rotation(outer) {
  const [width,height] = size(bounds(outer));
  const [x,y] = fit.bedMm.map(n=>n-2*fit.brimMm);
  if (width<=x && height<=y) return {angleDeg:0};
  if (width<=y && height<=x) return {angleDeg:90};
  // Both stepped 10BOX walls fit above. All remaining outlines are rectangles.
  const [lo,hi] = bounds(outer);
  assert.equal(outer.length,4);
  assert(outer.every(p=>p.every((v,i)=>v===lo[i] || v===hi[i])));
  let best = {clearance:-Infinity};
  for (let i=0; i<18000; i++) {
    const a=i*Math.PI/18000, c=Math.abs(Math.cos(a)), s=Math.abs(Math.sin(a));
    const clearance=Math.min(x-width*c-height*s,y-width*s-height*c);
    if (clearance>best.clearance) best={clearance,angleDeg:i/100};
  }
  // A corner can move by at most the diagonal times the angular step.
  // A narrow unresolved fit must not cause a gratuitous split.
  if (best.clearance<0) {
    assert(best.clearance < -Math.hypot(width,height)*Math.PI/18000);
    return null;
  }
  return {angleDeg:best.angleDeg};
}

function cut(region, axis, at) {
  const {lo,hi,holes} = region;
  const low = {...region,hi:hi.slice(),holes:[]};
  const high = {...region,lo:lo.slice(),holes:[]};
  low.hi[axis]=high.lo[axis]=at;
  for (const loop of holes) {
    const [a,b]=bounds(loop);
    // Reserve the full tab/washer land, not just the hole centre.
    if (b[axis]<at-15) low.holes.push(loop);
    else if (a[axis]>at+15) high.holes.push(loop);
    else throw Error('seam near hole or tab');
  }
  return [low,high];
}

export function plan(board) {
  const whole = rotation(board.outer);
  if (whole) return {pieces:[{...board,...whole}],seams:[]};

  const [lo,hi] = bounds(board.outer);
  const region = {lo,hi,holes:board.holes};
  const [w,h] = size([lo,hi]);
  const seams = [];
  function divide(r,axis,at) {
    seams.push({axis:'UV'[axis],atMm:at,spanMm:span([r.lo[1-axis],r.hi[1-axis]])});
    return cut(r,axis,at);
  }
  let regions;
  if (Math.min(w,h)<=314) {
    regions=divide(region,Number(h>w),0);
  } else if (w<350) {
    // 7U60: one narrow, diagonally printable strip and a bisected remainder.
    const [strip,rest]=divide(region,0,-90);
    regions=[strip,...divide(rest,1,0)];
  } else {
    // 7U84: neither a full-width strip nor one wide enough to leave
    // <=314 mm for the opposite two pieces can fit.
    assert(!rotation(rect(0,0,w-314,h)));
    regions=divide(region,0,0).flatMap(r=>divide(r,1,0));
  }
  const pieces=regions.map(({lo,hi,holes},i)=>{
    const outer=rect(...lo,...hi), placement=rotation(outer);
    assert(placement && Math.min(...size([lo,hi]))>30 && holes.length>0,'unsupported piece');
    const piece=panel(extrude(outer,holes,board.bboxMm[2]),holes.map(dimensions));
    return {...piece,...placement,label:'ABCD'[i]};
  });
  checkHoles(pieces.flatMap(p=>p.holes),board.holes.map(dimensions));
  assert(Math.abs(pieces.reduce((a,p)=>a+p.volumeMm3,0)-board.volumeMm3)<0.01,'volume');
  return {seams,pieces};
}

export function holeMap(board) {
  return board.holes.map(dimensions);
}
