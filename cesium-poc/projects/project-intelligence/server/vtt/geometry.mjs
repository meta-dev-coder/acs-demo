/**
 * Exact geometry for coordination checks, read from the converted GLBs (one mesh per model, vertices in metres in the
 * model's engineering frame, `_FEATURE_ID_0` per vertex = the IFC element). The four VTT models share that frame (see
 * the federation checks), so triangles from different models can be compared directly.
 *
 * - readFeatureTriangles: the triangles of selected elements only (the rest of the file is skipped).
 * - meshesIntersect: exact triangle–triangle intersection (Möller's interval test), with per-triangle box pruning.
 * - meshDistance: an approximate minimum distance (vertex-to-triangle both ways), used only for clearance candidates.
 *
 * Coplanar touching faces are not counted as intersections (they are contacts, not penetrations).
 */
import { readFileSync } from 'node:fs';

const FLOAT = 5126, UINT32 = 5125, UINT16 = 5123;

/** Map(featureId → Float32Array of triangles, 9 floats each) for the requested feature ids. */
export function readFeatureTriangles(path, featureIds) {
  const wanted = featureIds instanceof Set ? featureIds : new Set(featureIds);
  const buffer = readFileSync(path);
  if (buffer.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a GLB file.`);
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  const binStart = 20 + jsonLength + 8;
  const view = (accessorIndex, Type, components) => {
    const a = json.accessors[accessorIndex];
    const v = json.bufferViews[a.bufferView];
    const offset = binStart + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const count = a.count * components;
    const bytes = buffer.buffer.slice(buffer.byteOffset + offset, buffer.byteOffset + offset + count * Type.BYTES_PER_ELEMENT);
    return new Type(bytes);
  };
  const parts = new Map();
  for (const mesh of json.meshes) {
    for (const p of mesh.primitives) {
      const positions = view(p.attributes.POSITION, Float32Array, 3);
      const fids = view(p.attributes._FEATURE_ID_0, Float32Array, 1);
      const ia = json.accessors[p.indices];
      const indices = ia.componentType === UINT32 ? view(p.indices, Uint32Array, 1) : ia.componentType === UINT16 ? view(p.indices, Uint16Array, 1) : null;
      if (json.accessors[p.attributes.POSITION].componentType !== FLOAT || !indices) continue;
      for (let t = 0; t < indices.length; t += 3) {
        const i0 = indices[t], fid = fids[i0];
        if (!wanted.has(fid)) continue;
        let list = parts.get(fid);
        if (!list) { list = []; parts.set(fid, list); }
        for (const i of [i0, indices[t + 1], indices[t + 2]]) list.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      }
    }
  }
  return new Map([...parts].map(([fid, list]) => [fid, Float32Array.from(list)]));
}

// ---------------------------------------------------------------- vector helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tri = (arr, i) => [[arr[i], arr[i + 1], arr[i + 2]], [arr[i + 3], arr[i + 4], arr[i + 5]], [arr[i + 6], arr[i + 7], arr[i + 8]]];
const EPS = 1e-9;

/** Box of every triangle: Float32Array [minx,miny,minz,maxx,maxy,maxz] per triangle. */
function triangleBoxes(arr) {
  const n = arr.length / 9, out = new Float32Array(n * 6);
  for (let t = 0; t < n; t += 1) {
    const o = t * 9;
    for (let k = 0; k < 3; k += 1) {
      const a = arr[o + k], b = arr[o + 3 + k], c = arr[o + 6 + k];
      out[t * 6 + k] = Math.min(a, b, c); out[t * 6 + 3 + k] = Math.max(a, b, c);
    }
  }
  return out;
}

/** Interval of a triangle on the intersection line (Möller 1997). Returns [t0, t1] or null when coplanar. */
function interval(v, d, dir) {
  const p = v.map(x => dot(dir, x));
  // the vertex alone on its side of the other plane
  let i;
  if (d[0] * d[1] > 0) i = 2; else if (d[0] * d[2] > 0) i = 1; else if (d[1] * d[2] > 0 || d[0] !== 0) i = 0; else if (d[1] !== 0) i = 1; else if (d[2] !== 0) i = 2; else return null;
  const [j, k] = [0, 1, 2].filter(x => x !== i);
  const t1 = p[j] + (p[i] - p[j]) * d[j] / (d[j] - d[i]);
  const t2 = p[k] + (p[i] - p[k]) * d[k] / (d[k] - d[i]);
  return t1 < t2 ? [t1, t2] : [t2, t1];
}

/** Vertices strictly on both sides of a plane (a vertex or edge merely resting on it is contact, not penetration). */
const straddles = d => d.some(x => x > 0) && d.some(x => x < 0);

/** True when two triangles penetrate each other (crossing; touching and coplanar contact are not counted). */
export function trianglesIntersect(a, b) {
  const n2 = cross(sub(b[1], b[0]), sub(b[2], b[0]));
  const d2 = -dot(n2, b[0]);
  const da = a.map(v => { const x = dot(n2, v) + d2; return Math.abs(x) < EPS ? 0 : x; });
  if (!straddles(da)) return false;
  const n1 = cross(sub(a[1], a[0]), sub(a[2], a[0]));
  const d1 = -dot(n1, a[0]);
  const db = b.map(v => { const x = dot(n1, v) + d1; return Math.abs(x) < EPS ? 0 : x; });
  if (!straddles(db)) return false;
  const dir = cross(n1, n2);
  if (Math.abs(dir[0]) + Math.abs(dir[1]) + Math.abs(dir[2]) < EPS) return false;
  const ia = interval(a, da, dir), ib = interval(b, db, dir);
  if (!ia || !ib) return false;
  return ia[1] > ib[0] + EPS && ib[1] > ia[0] + EPS;
}

const boxesOverlap = (A, i, B, j, pad = 0) => A[i * 6] <= B[j * 6 + 3] + pad && A[i * 6 + 3] + pad >= B[j * 6] && A[i * 6 + 1] <= B[j * 6 + 4] + pad
  && A[i * 6 + 4] + pad >= B[j * 6 + 1] && A[i * 6 + 2] <= B[j * 6 + 5] + pad && A[i * 6 + 5] + pad >= B[j * 6 + 2];

/**
 * Exact intersection of two triangle meshes. Returns the number of intersecting triangle pairs (capped) and the
 * centroid of the intersecting triangles of mesh A (a representative clash point).
 */
export function meshesIntersect(A, B, { cap = 200 } = {}) {
  const ba = triangleBoxes(A), bb = triangleBoxes(B);
  let pairs = 0; const pts = [];
  for (let i = 0; i < ba.length / 6; i += 1) {
    for (let j = 0; j < bb.length / 6; j += 1) {
      if (!boxesOverlap(ba, i, bb, j)) continue;
      if (trianglesIntersect(tri(A, i * 9), tri(B, j * 9))) {
        pairs += 1;
        const t = tri(A, i * 9);
        pts.push([(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3]);
        if (pairs >= cap) break;
      }
    }
    if (pairs >= cap) break;
  }
  const point = pts.length ? [0, 1, 2].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length) : null;
  return { pairs, capped: pairs >= cap, point };
}

/** Distance from point p to triangle t (Ericson, Real-Time Collision Detection 5.1.5). */
function pointTriangleDistance(p, [a, b, c]) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) q = b;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); q = [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]; }
      else {
        const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
        if (d6 >= 0 && d5 <= d6) q = c;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); q = [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); q = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
          }
        }
      }
    }
  }
  const d = sub(p, q);
  return Math.sqrt(dot(d, d));
}

/** Approximate minimum distance between two meshes within `limit` (vertex-to-triangle both ways); Infinity if farther. */
export function meshDistance(A, B, limit) {
  const ba = triangleBoxes(A), bb = triangleBoxes(B);
  let best = Infinity;
  const one = (P, PB, Q, QB) => {
    for (let i = 0; i < PB.length / 6; i += 1) {
      for (let j = 0; j < QB.length / 6; j += 1) {
        if (!boxesOverlap(PB, i, QB, j, limit)) continue;
        const t = tri(Q, j * 9);
        for (let k = 0; k < 3; k += 1) {
          const o = i * 9 + k * 3;
          const d = pointTriangleDistance([P[o], P[o + 1], P[o + 2]], t);
          if (d < best) best = d;
        }
      }
    }
  };
  one(A, ba, B, bb); one(B, bb, A, ba);
  return best <= limit ? best : Infinity;
}
