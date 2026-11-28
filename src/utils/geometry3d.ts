import {
  LabelPosition,
  Tikz3DEdge,
  Tikz3DFace,
  Tikz3DPoint,
  Tikz3DScene,
  TikzPoint,
  TikzSceneState,
  TikzSegment,
} from '../types/tikz';
import { formatNum, round2 } from './geometry';
import { hexToTikzColor } from './tikzColors';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize3(a: Vec3): Vec3 {
  const n = norm3(a);
  if (n < 1e-9) return { x: 0, y: 0, z: 1 };
  return { x: a.x / n, y: a.y / n, z: a.z / n };
}

/**
 * Rotate vector around Z (yaw) then around X (pitch) for smooth 3D orbit.
 */
export function rotateVec3Orbit(
  v: Vec3,
  yawDeg: number,
  pitchDeg: number
): Vec3 {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;

  // Yaw around Z axis
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = v.x * cy - v.y * sy;
  const y1 = v.x * sy + v.y * cy;
  const z1 = v.z;

  // Pitch around X axis
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  return { x: x2, y: y2, z: z2 };
}

/**
 * Computes the effective TikZ 2D basis vectors (vx, vy, vz) after applying (yaw, pitch)
 * onto the base oblique projection (baseVx, baseVy, baseVz).
 */
export function computeRotatedBasis2D(scene3D: Tikz3DScene): {
  vx: { x: number; y: number };
  vy: { x: number; y: number };
  vz: { x: number; y: number };
  viewRay: Vec3;
} {
  // Base viewing ray in unrotated 3dview space:
  // row1 = (vx.x, vy.x, vz.x), row2 = (vx.y, vy.y, vz.y)
  const r1: Vec3 = {
    x: scene3D.baseVx.x,
    y: scene3D.baseVy.x,
    z: scene3D.baseVz.x,
  };
  const r2: Vec3 = {
    x: scene3D.baseVx.y,
    y: scene3D.baseVy.y,
    z: scene3D.baseVz.y,
  };
  // Negate cross so standard cavalier (1,0), (-0.5,-0.35), (0,1) points +y/+z toward viewer
  let viewRayBase = cross3(r1, r2);
  // Ensure viewRayBase aligns with standard front-above (+y or +z)
  if (viewRayBase.y < 0 || (Math.abs(viewRayBase.y) < 1e-6 && viewRayBase.z < 0)) {
    viewRayBase = {
      x: -viewRayBase.x,
      y: -viewRayBase.y,
      z: -viewRayBase.z,
    };
  }
  viewRayBase = normalize3(viewRayBase);

  const projectBase = (v: Vec3) => ({
    x: round2(v.x * scene3D.baseVx.x + v.y * scene3D.baseVy.x + v.z * scene3D.baseVz.x),
    y: round2(v.x * scene3D.baseVx.y + v.y * scene3D.baseVy.y + v.z * scene3D.baseVz.y),
  });

  const exRot = rotateVec3Orbit({ x: 1, y: 0, z: 0 }, scene3D.yawDeg, scene3D.pitchDeg);
  const eyRot = rotateVec3Orbit({ x: 0, y: 1, z: 0 }, scene3D.yawDeg, scene3D.pitchDeg);
  const ezRot = rotateVec3Orbit({ x: 0, y: 0, z: 1 }, scene3D.yawDeg, scene3D.pitchDeg);

  return {
    vx: projectBase(exRot),
    vy: projectBase(eyRot),
    vz: projectBase(ezRot),
    viewRay: viewRayBase,
  };
}

/**
 * Automatically infers convex polyhedron boundary faces from 3D points & edges.
 */
export function inferFacesFrom3D(
  points: Tikz3DPoint[],
  edges: Tikz3DEdge[]
): Tikz3DFace[] {
  if (points.length < 4 || edges.length < 4) return [];

  const ptMap = new Map(points.map((p) => [p.id, p]));
  const adj = new Map<string, Set<string>>();
  for (const p of points) adj.set(p.id, new Set());
  for (const e of edges) {
    if (e.kind && e.kind !== 'segment') continue;
    adj.get(e.from)?.add(e.to);
    adj.get(e.to)?.add(e.from);
  }

  // Solid centroid for outward normal orientation
  const solidCenter: Vec3 = {
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
    z: points.reduce((s, p) => s + p.z, 0) / points.length,
  };

  const facesMap = new Map<string, Tikz3DFace>();
  let fIdx = 1;

  // Test plane from every vertex + two adjacent neighbors
  for (const pB of points) {
    const neighbors = Array.from(adj.get(pB.id) ?? []);
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = i + 1; j < neighbors.length; j++) {
        const pA = ptMap.get(neighbors[i]);
        const pC = ptMap.get(neighbors[j]);
        if (!pA || !pC) continue;

        const v1 = sub3(pA, pB);
        const v2 = sub3(pC, pB);
        let n = cross3(v1, v2);
        const nLen = norm3(n);
        if (nLen < 1e-4) continue;
        n = { x: n.x / nLen, y: n.y / nLen, z: n.z / nLen };

        // Check if all points lie on one side of this plane
        let posSide = 0;
        let negSide = 0;
        const onPlane: Tikz3DPoint[] = [];
        for (const p of points) {
          const d = dot3(sub3(p, pB), n);
          if (Math.abs(d) < 0.06) {
            onPlane.push(p);
          } else if (d > 0) {
            posSide++;
          } else {
            negSide++;
          }
        }

        if (posSide > 0 && negSide > 0) continue; // Cuts through interior
        if (onPlane.length < 3) continue;

        // Only keep vertices that actually participate in edges on this plane (skip interior points like O unless on boundary)
        // Compute 2D convex hull of onPlane points in the plane
        if (negSide === 0 && posSide > 0) {
          // Pointing inward toward solid; flip normal outward
          n = { x: -n.x, y: -n.y, z: -n.z };
        } else {
          // Ensure outward relative to solidCenter
          const planeCenter = {
            x: onPlane.reduce((s, p) => s + p.x, 0) / onPlane.length,
            y: onPlane.reduce((s, p) => s + p.y, 0) / onPlane.length,
            z: onPlane.reduce((s, p) => s + p.z, 0) / onPlane.length,
          };
          if (dot3(sub3(planeCenter, solidCenter), n) < 0) {
            n = { x: -n.x, y: -n.y, z: -n.z };
          }
        }

        // Build orthonormal basis (u, v) on plane
        const u = normalize3(v1);
        const v = normalize3(cross3(n, u));
        const planeCenter: Vec3 = {
          x: onPlane.reduce((s, p) => s + p.x, 0) / onPlane.length,
          y: onPlane.reduce((s, p) => s + p.y, 0) / onPlane.length,
          z: onPlane.reduce((s, p) => s + p.z, 0) / onPlane.length,
        };

        // Filter out interior coplanar points (like intersection O of diagonals) using 2D convex hull
        const pts2D = onPlane.map((p) => {
          const d = sub3(p, planeCenter);
          return { p, x: dot3(d, u), y: dot3(d, v) };
        });
        pts2D.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
        const cross2 = (o: typeof pts2D[0], a: typeof pts2D[0], b: typeof pts2D[0]) =>
          (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

        const lower: typeof pts2D = [];
        for (const pt of pts2D) {
          while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], pt) <= 1e-4) {
            lower.pop();
          }
          lower.push(pt);
        }
        const upper: typeof pts2D = [];
        for (let k = pts2D.length - 1; k >= 0; k--) {
          const pt = pts2D[k];
          while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], pt) <= 1e-4) {
            upper.pop();
          }
          upper.push(pt);
        }
        lower.pop();
        upper.pop();
        const hull = [...lower, ...upper];
        if (hull.length < 3) continue;

        const key = hull
          .map((h) => h.p.id)
          .slice()
          .sort()
          .join('|');
        if (!facesMap.has(key)) {
          facesMap.set(key, {
            id: `face_${fIdx++}`,
            pointIds: hull.map((h) => h.p.id),
          });
        }
      }
    }
  }

  return Array.from(facesMap.values());
}

function segmentIntersection2D(
  a1: { x: number; y: number },
  a2: { x: number; y: number },
  b1: { x: number; y: number },
  b2: { x: number; y: number }
): { t: number; u: number } | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;

  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-6) return null;

  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const t = (qpx * dy2 - qpy * dx2) / denom;
  const u = (qpx * dy1 - qpy * dx1) / denom;

  if (t > 0.04 && t < 0.96 && u > 0.04 && u < 0.96) {
    return { t, u };
  }
  return null;
}

function pointInPolygon2D(
  px: number,
  py: number,
  poly: { x: number; y: number }[]
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function autoAnchorFromCenter(
  p: { x: number; y: number },
  center: { x: number; y: number },
  fallback: LabelPosition
): LabelPosition {
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  if (Math.hypot(dx, dy) < 0.15) return fallback;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (ang >= 67.5 && ang < 112.5) return 'above';
  if (ang >= 22.5 && ang < 67.5) return 'above right';
  if (ang >= -22.5 && ang < 22.5) return 'right';
  if (ang >= -67.5 && ang < -22.5) return 'below right';
  if (ang >= -112.5 && ang < -67.5) return 'below';
  if (ang >= -157.5 && ang < -112.5) return 'below left';
  if (ang >= 157.5 || ang < -157.5) return 'left';
  return 'above left';
}

/**
 * Projects a 3D scene into 2D TikzPoint + ordered TikzSegment (hidden dashed -> white halo -> visible solid).
 * Automatically swaps dashed/solid edges when rotating in 3D!
 */
export function project3DSceneTo2DState(
  scene3D: Tikz3DScene,
  prevState?: TikzSceneState
): TikzSceneState {
  const faces =
    scene3D.faces.length > 0
      ? scene3D.faces
      : inferFacesFrom3D(scene3D.points, scene3D.edges);

  const solidCenter: Vec3 =
    scene3D.points.length > 0
      ? {
          x: scene3D.points.reduce((s, p) => s + p.x, 0) / scene3D.points.length,
          y: scene3D.points.reduce((s, p) => s + p.y, 0) / scene3D.points.length,
          z: scene3D.points.reduce((s, p) => s + p.z, 0) / scene3D.points.length,
        }
      : { x: 0, y: 0, z: 0 };

  const { viewRay } = computeRotatedBasis2D(scene3D);

  const projectVec3 = (v: Vec3): { x: number; y: number; depth: number; rot: Vec3 } => {
    const rel = sub3(v, solidCenter);
    const rotRel = rotateVec3Orbit(rel, scene3D.yawDeg, scene3D.pitchDeg);
    const rot = {
      x: rotRel.x + solidCenter.x,
      y: rotRel.y + solidCenter.y,
      z: rotRel.z + solidCenter.z,
    };
    const px = round2(
      scene3D.scale *
        (rot.x * scene3D.baseVx.x + rot.y * scene3D.baseVy.x + rot.z * scene3D.baseVz.x)
    );
    const py = round2(
      scene3D.scale *
        (rot.x * scene3D.baseVx.y + rot.y * scene3D.baseVy.y + rot.z * scene3D.baseVz.y)
    );
    const depth = dot3(rot, viewRay);
    return { x: px, y: py, depth, rot };
  };

  const projMap = new Map<
    string,
    { x: number; y: number; depth: number; rot: Vec3 }
  >();
  for (const p of scene3D.points) {
    projMap.set(p.id, projectVec3(p));
  }

  const center2D = {
    x:
      Array.from(projMap.values()).reduce((s, v) => s + v.x, 0) /
      Math.max(1, projMap.size),
    y:
      Array.from(projMap.values()).reduce((s, v) => s + v.y, 0) /
      Math.max(1, projMap.size),
  };

  const isRotated =
    Math.abs(scene3D.yawDeg) > 0.5 || Math.abs(scene3D.pitchDeg) > 0.5;

  const points2D: TikzPoint[] = scene3D.points.map((p) => {
    const pr = projMap.get(p.id)!;
    return {
      id: p.id,
      name: p.name,
      x: pr.x,
      y: pr.y,
      labelPos:
        isRotated && !p.labelPosLocked && !p.labelOffset
          ? autoAnchorFromCenter(pr, center2D, p.labelPos)
          : p.labelPos,
      labelOffset: p.labelOffset,
      labelPosLocked: p.labelPosLocked,
      color: p.color || '#0f172a',
      hidden: p.hidden,
    };
  });

  // Determine front-facing vs back-facing for every face
  const rotSolidCenter = projectVec3(solidCenter).rot;
  const faceMeta = faces.map((face) => {
    const pts = face.pointIds
      .map((id) => projMap.get(id))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));
    if (pts.length < 3) {
      return { face, isFront: true, pts2D: [], planeNormal: { x: 0, y: 0, z: 1 }, planePt: rotSolidCenter };
    }
    const a = pts[0].rot;
    const b = pts[1].rot;
    const c = pts[2].rot;
    let n = normalize3(cross3(sub3(b, a), sub3(c, a)));
    const fCenter = {
      x: pts.reduce((s, p) => s + p.rot.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.rot.y, 0) / pts.length,
      z: pts.reduce((s, p) => s + p.rot.z, 0) / pts.length,
    };
    if (dot3(sub3(fCenter, rotSolidCenter), n) < 0) {
      n = { x: -n.x, y: -n.y, z: -n.z };
    }
    const isFront = dot3(n, viewRay) > 0.02;
    return {
      face,
      isFront,
      pts2D: pts.map((p) => ({ x: p.x, y: p.y })),
      planeNormal: n,
      planePt: a,
    };
  });

  // Classify each edge as visible or hidden
  const classified = scene3D.edges.map((edge) => {
    const p1 = projMap.get(edge.from);
    const p2 = projMap.get(edge.to);
    if (!p1 || !p2) {
      return { edge, isVisible: true, avgDepth: 0 };
    }

    const avgDepth = (p1.depth + p2.depth) / 2;

    if (edge.visibilityMode === 'solid') {
      return { edge, isVisible: true, avgDepth };
    }
    if (edge.visibilityMode === 'dashed') {
      return { edge, isVisible: false, avgDepth };
    }
    if (edge.kind && edge.kind !== 'segment') {
      return { edge, isVisible: true, avgDepth };
    }
    if (edge.isInternal) {
      return { edge, isVisible: false, avgDepth };
    }

    // Check faces containing both endpoints
    const sharedFaces = faceMeta.filter(
      (fm) =>
        fm.face.pointIds.includes(edge.from) &&
        fm.face.pointIds.includes(edge.to)
    );

    let isVisible = true;
    if (sharedFaces.length > 0) {
      isVisible = sharedFaces.some((fm) => fm.isFront);
    } else if (faceMeta.length > 0) {
      // Check midpoint occlusion against front faces
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const mDepth = (p1.depth + p2.depth) / 2;
      const occluded = faceMeta.some((fm) => {
        if (!fm.isFront) return false;
        if (!pointInPolygon2D(mx, my, fm.pts2D)) return false;
        const faceAvgDepth =
          fm.face.pointIds.reduce((s, id) => s + (projMap.get(id)?.depth ?? 0), 0) /
          Math.max(1, fm.face.pointIds.length);
        return faceAvgDepth > mDepth + 0.05;
      });
      isVisible = !occluded;
    }

    return { edge, isVisible, avgDepth };
  });

  const hiddenEdges = classified.filter((c) => !c.isVisible);
  const visibleEdges = classified.filter((c) => c.isVisible);

  // Detect visible edges crossing over hidden edges (or further visible edges) for white halo
  const haloEdgeIds = new Set<string>();
  for (const vis of visibleEdges) {
    if (vis.edge.kind && vis.edge.kind !== 'segment') continue;
    const v1 = projMap.get(vis.edge.from);
    const v2 = projMap.get(vis.edge.to);
    if (!v1 || !v2) continue;

    for (const other of classified) {
      if (other.edge.kind && other.edge.kind !== 'segment') continue;
      if (other.edge.id === vis.edge.id) continue;
      if (
        other.edge.from === vis.edge.from ||
        other.edge.from === vis.edge.to ||
        other.edge.to === vis.edge.from ||
        other.edge.to === vis.edge.to
      ) {
        continue;
      }
      const o1 = projMap.get(other.edge.from);
      const o2 = projMap.get(other.edge.to);
      if (!o1 || !o2) continue;

      const inter = segmentIntersection2D(v1, v2, o1, o2);
      if (!inter) continue;

      const visDepthAtInter = v1.depth + inter.t * (v2.depth - v1.depth);
      const othDepthAtInter = o1.depth + inter.u * (o2.depth - o1.depth);

      if (visDepthAtInter > othDepthAtInter + 0.05) {
        haloEdgeIds.add(vis.edge.id);
        break;
      }
    }
  }

  const segments2D: TikzSegment[] = [];
  let sIdx = 1;

  // 1. Hidden (dashed, thin) edges first
  for (const h of hiddenEdges) {
    segments2D.push({
      id: `seg3d_${h.edge.id}`,
      from: h.edge.from,
      to: h.edge.to,
      style: 'dashed',
      color: h.edge.color || '#0f172a',
      arrow: h.edge.arrow ?? 'none',
      thickness: 'thin',
      kind: h.edge.kind,
      hidden: h.edge.hidden,
    });
  }

  // 2. White halo segments for crossing foreground edges (only if edge is visible)
  for (const vis of visibleEdges) {
    if (!vis.edge.hidden && haloEdgeIds.has(vis.edge.id)) {
      segments2D.push({
        id: `seg3d_halo_${sIdx++}`,
        from: vis.edge.from,
        to: vis.edge.to,
        style: 'solid',
        color: '#ffffff',
        arrow: 'none',
        thickness: 'thick',
        lineWidthPt: 4,
      });
    }
  }

  // 3. Visible (solid, thick) edges last
  for (const vis of visibleEdges) {
    segments2D.push({
      id: `seg3d_${vis.edge.id}`,
      from: vis.edge.from,
      to: vis.edge.to,
      style: 'solid',
      color: vis.edge.color || '#0f172a',
      arrow: vis.edge.arrow ?? 'none',
      thickness: vis.edge.thickness ?? 'thick',
      kind: vis.edge.kind,
      hidden: vis.edge.hidden,
    });
  }

  return {
    ...(prevState ?? {
      circles: [],
      polygons: [],
      labels: [],
    }),
    points: points2D,
    segments: segments2D,
    circles: prevState?.circles ?? [],
    polygons: prevState?.polygons ?? [],
    labels: prevState?.labels ?? [],
    isRichTikz: true,
    scene3D: {
      ...scene3D,
      faces,
    },
  };
}

/**
 * Generates clean, LuaLaTeX-compilable 3D TikZ code with rotated `3dview` basis vectors,
 * original 3D coordinates, automatic dashed hidden edges, and white halo crossings.
 */
export function scene3DToTikz(scene3D: Tikz3DScene, state2D?: TikzSceneState): string {
  const { vx, vy, vz } = computeRotatedBasis2D(scene3D);
  const lines: string[] = [];

  const hasPics = (state2D?.pics?.length ?? 0) > 0;
  // angles + calc required for right-angle marks and 90° label placement
  if (hasPics) {
    lines.push('%!<\\usetikzlibrary{angles,quotes,calc}>');
  } else {
    lines.push('%!<\\usetikzlibrary{calc}>');
  }

  lines.push('\\tikzset{');
  lines.push('  3dview/.style={');
  lines.push(
    `    x={(${formatNum(vx.x)}cm,${formatNum(vx.y)}cm)}, y={(${formatNum(vy.x)}cm,${formatNum(vy.y)}cm)}, z={(${formatNum(vz.x)}cm,${formatNum(vz.y)}cm)}`
  );
  lines.push('  }');
  lines.push('}');
  lines.push(
    `\\begin{tikzpicture}[3dview, scale=${formatNum(scene3D.scale)}, line cap=round, line join=round, >=stealth, font=\\footnotesize, thick]`
  );

  const ptMap = new Map(scene3D.points.map((p) => [p.id, p]));
  const pt2DMap = new Map((state2D?.points ?? []).map((p) => [p.id, p]));

  const segs = (state2D?.segments ?? []).filter((s) => !s.hidden);
  const referencedByVisibleSeg = new Set<string>();
  for (const s of segs) {
    referencedByVisibleSeg.add(s.from);
    referencedByVisibleSeg.add(s.to);
  }
  const coordPoints = scene3D.points.filter(
    (p) => !p.hidden || referencedByVisibleSeg.has(p.id)
  );
  const visiblePoints = scene3D.points.filter((p) => !p.hidden);

  if (coordPoints.length > 0) {
    lines.push('  % Tọa độ 3D các điểm');
    for (const p of coordPoints) {
      lines.push(
        `  \\coordinate (${p.name}) at (${formatNum(p.x)},${formatNum(p.y)},${formatNum(p.z)});`
      );
    }
  }

  const hiddenSegs = segs.filter((s) => s.style === 'dashed' && s.color !== '#ffffff');
  const haloSegs = segs.filter((s) => s.color.toLowerCase() === '#ffffff');
  const visibleSegs = segs.filter((s) => s.style !== 'dashed' && s.color.toLowerCase() !== '#ffffff');

  const formatSegEndpoints3D = (s: TikzSegment, p1: Tikz3DPoint, p2: Tikz3DPoint) => {
    if (!s.kind || s.kind === 'segment') {
      return `(${p1.name})--(${p2.name})`;
    }
    const p1_2d = pt2DMap.get(s.from);
    const p2_2d = pt2DMap.get(s.to);
    const dist2d =
      p1_2d && p2_2d
        ? Math.hypot(p2_2d.x - p1_2d.x, p2_2d.y - p1_2d.y)
        : Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
    const tExt = round2(Math.min(4, Math.max(0.25, 1.5 / Math.max(0.4, dist2d))));
    const c1 =
      s.kind === 'ray'
        ? `(${p1.name})`
        : `($(${p1.name})!${formatNum(-tExt)}!(${p2.name})$)`;
    const c2 = `($(${p1.name})!${formatNum(round2(1 + tExt))}!(${p2.name})$)`;
    return `${c1} -- ${c2}`;
  };

  if (hiddenSegs.length > 0) {
    lines.push('');
    lines.push('  % 1. Các cạnh khuất (nét đứt)');
    for (const s of hiddenSegs) {
      const p1 = ptMap.get(s.from);
      const p2 = ptMap.get(s.to);
      if (!p1 || !p2) continue;
      const col = hexToTikzColor(s.color);
      const colOpt = col !== 'black' ? `, ${col}` : '';
      lines.push(`  \\draw[dashed, thin${colOpt}] ${formatSegEndpoints3D(s, p1, p2)};`);
    }
  }

  if (haloSegs.length > 0) {
    lines.push('');
    lines.push('  % 2. Khoảng trắng (white halo) cho các cạnh cắt chéo');
    const pairs = haloSegs
      .map((s) => {
        const p1 = ptMap.get(s.from);
        const p2 = ptMap.get(s.to);
        return p1 && p2 ? `(${p1.name})--(${p2.name})` : null;
      })
      .filter((v): v is string => Boolean(v));
    if (pairs.length > 0) {
      lines.push(`  \\draw[white, line width=4pt] ${pairs.join(' ')};`);
    }
  }

  if (visibleSegs.length > 0) {
    lines.push('');
    lines.push('  % 3. Các cạnh nhìn thấy (nét liền)');
    for (const s of visibleSegs) {
      const p1 = ptMap.get(s.from);
      const p2 = ptMap.get(s.to);
      if (!p1 || !p2) continue;
      const opts: string[] = [];
      if (s.arrow && s.arrow !== 'none') opts.push(s.arrow);
      const col = hexToTikzColor(s.color);
      if (col !== 'black') opts.push(col);
      if (s.thickness && s.thickness !== 'thick') opts.push(s.thickness);
      const optStr = opts.length > 0 ? `[${opts.join(', ')}]` : '';
      lines.push(`  \\draw${optStr} ${formatSegEndpoints3D(s, p1, p2)};`);
    }
  }

  if (visiblePoints.length > 0) {
    lines.push('');
    lines.push('  % Đánh dấu và gắn nhãn các đỉnh');
    const hasCustomColors = visiblePoints.some(
      (p) => p.color && hexToTikzColor(p.color) !== 'black'
    );
    const hasCustomOffsets = visiblePoints.some((p) => Boolean(p.labelOffset));
    if (!hasCustomColors && !hasCustomOffsets) {
      const entries = visiblePoints.map((p) => {
        const anch = pt2DMap.get(p.id)?.labelPos ?? p.labelPos;
        return `${p.name}/${anch}`;
      });
      lines.push(`  \\foreach \\p/\\anch in {${entries.join(', ')}} {`);
      lines.push('    \\fill (\\p) circle (1.2pt);');
      lines.push('    \\node[\\anch] at (\\p) {$\\p$};');
      lines.push('  }');
    } else {
      for (const p of visiblePoints) {
        const anch = pt2DMap.get(p.id)?.labelPos ?? p.labelPos;
        const col = hexToTikzColor(p.color || '#0f172a');
        const colOpt = col !== 'black' ? `[${col}]` : '';
        const nodeColOpt = col !== 'black' ? `, ${col}` : '';
        lines.push(`  \\fill${colOpt} (${p.name}) circle (1.2pt);`);
        if (p.labelOffset) {
          const xs = formatNum(round2(p.labelOffset.dx * 0.75));
          const ys = formatNum(round2(-p.labelOffset.dy * 0.75));
          lines.push(
            `  \\node[xshift=${xs}pt, yshift=${ys}pt${nodeColOpt}] at (${p.name}) {$${p.name}$};`
          );
        } else {
          lines.push(`  \\node[${anch}${nodeColOpt}] at (${p.name}) {$${p.name}$};`);
        }
      }
    }
  }

  // Angle / right-angle marks (from 2D interaction state, referencing 3D point names)
  const pics = (state2D?.pics ?? []).filter(Boolean);
  if (pics.length > 0) {
    lines.push('');
    lines.push('  % Góc vuông & cung góc');
    for (const pic of pics) {
      const p1 = ptMap.get(pic.p1Id);
      const v = ptMap.get(pic.vertexId);
      const p3 = ptMap.get(pic.p3Id);
      if (!p1 || !v || !p3) continue;
      if (pic.kind === 'right_angle') {
        // Square mark at the vertex — identical placement in TeXStudio & app
        lines.push(
          `  \\pic[draw, angle radius=4mm] {right angle = ${p1.name}--${v.name}--${p3.name}};`
        );
        // 90° text sits on the angle bisector of the two legs (textbook style)
        const lbl = pic.label?.trim() || '$90^{\\circ}$';
        lines.push(
          `  \\node[font=\\scriptsize] at ($($(${v.name})!0.55cm!(${p1.name})$)!0.5!($(${v.name})!0.55cm!(${p3.name})$)$) {${lbl}};`
        );
      } else {
        const rMm = Math.max(3, Math.round((pic.radius ?? 0.55) * 14));
        const lblOpt = pic.label ? `, "${pic.label}"` : '';
        lines.push(
          `  \\pic[draw, angle radius=${rMm}mm${lblOpt}] {angle = ${p1.name}--${v.name}--${p3.name}};`
        );
      }
    }
  }

  // Free labels: ONLY keep those that are not angle-like (angles already exported via pics).
  // Coordinates (x,y) in state2D are 2D projections — inside 3dview they would be
  // re-interpreted as 3D (x,y,0) and land in the wrong place. Skip generic free labels
  // that look like degree marks when a right_angle/angle pic already covers them.
  const visibleLabels = (state2D?.labels ?? []).filter((l) => {
    if (l.hidden) return false;
    const t = l.text.replace(/\s/g, '');
    const isDegreeMark = /90\^?\\?circ|90\u00b0|\\circ/i.test(t);
    if (isDegreeMark && pics.some((p) => p.kind === 'right_angle' || p.kind === 'angle')) {
      return false;
    }
    return true;
  });
  if (visibleLabels.length > 0) {
    lines.push('');
    lines.push('  % Nhãn & Công thức (tọa độ giấy 2D — ngoài 3dview để không bị lệch)');
    lines.push('  \\begin{scope}[x={(1cm,0cm)}, y={(0cm,1cm)}, z={(0cm,0cm)}]');
    for (const lbl of visibleLabels) {
      const col = hexToTikzColor(lbl.color);
      const optStr = col !== 'black' ? `[${col}]` : '';
      // state2D label coords are already in projected paper cm (scale applied)
      lines.push(
        `    \\node${optStr} at (${formatNum(lbl.x)}, ${formatNum(lbl.y)}) {${lbl.text}};`
      );
    }
    lines.push('  \\end{scope}');
  }

  lines.push('\\end{tikzpicture}');
  return lines.join('\n');
}

/**
 * Given a 2D projected world point (wx, wy) and a fixed 3D z coordinate,
 * solves for the original (x, y) in scene3D coordinates taking current yaw/pitch/scale into account.
 */
export function world2DTo3DAtZ(
  wx: number,
  wy: number,
  fixedZ: number,
  scene3D: Tikz3DScene
): { x: number; y: number; z: number } {
  const solidCenter: Vec3 =
    scene3D.points.length > 0
      ? {
          x: scene3D.points.reduce((s, p) => s + p.x, 0) / scene3D.points.length,
          y: scene3D.points.reduce((s, p) => s + p.y, 0) / scene3D.points.length,
          z: scene3D.points.reduce((s, p) => s + p.z, 0) / scene3D.points.length,
        }
      : { x: 0, y: 0, z: 0 };

  const scale = scene3D.scale || 1;
  const ex = rotateVec3Orbit({ x: 1, y: 0, z: 0 }, scene3D.yawDeg, scene3D.pitchDeg);
  const ey = rotateVec3Orbit({ x: 0, y: 1, z: 0 }, scene3D.yawDeg, scene3D.pitchDeg);
  const ez = rotateVec3Orbit({ x: 0, y: 0, z: 1 }, scene3D.yawDeg, scene3D.pitchDeg);

  const proj = (v: Vec3) => ({
    x: scale * (v.x * scene3D.baseVx.x + v.y * scene3D.baseVy.x + v.z * scene3D.baseVz.x),
    y: scale * (v.x * scene3D.baseVx.y + v.y * scene3D.baseVy.y + v.z * scene3D.baseVz.y),
  });

  const p0 = proj(solidCenter);
  const px = proj(ex);
  const py = proj(ey);
  const pz = proj(ez);

  const dz = fixedZ - solidCenter.z;
  const rhsX = wx - p0.x - dz * pz.x;
  const rhsY = wy - p0.y - dz * pz.y;

  const det = px.x * py.y - px.y * py.x;
  if (Math.abs(det) < 0.05) {
    return {
      x: round2(wx / scale),
      y: round2(wy / scale),
      z: round2(fixedZ),
    };
  }

  const dx = (rhsX * py.y - rhsY * py.x) / det;
  const dy = (px.x * rhsY - px.y * rhsX) / det;

  return {
    x: round2(solidCenter.x + dx),
    y: round2(solidCenter.y + dy),
    z: round2(fixedZ),
  };
}

