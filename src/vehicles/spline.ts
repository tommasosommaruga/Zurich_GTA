import * as THREE from "three";
import type { RailFile } from "../world/types";

export interface RailSpline {
  points: THREE.Vector3[];
  cumulative: number[];
  length: number;
}

export function buildSplines(file: RailFile): RailSpline[] {
  const splines: RailSpline[] = [];
  for (const spline of file.splines) {
    const points = spline.points
      .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.z))
      .map((point) => new THREE.Vector3(point.x, point.y, point.z));
    if (points.length < 2) continue;
    const cumulative = [0];
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const current = points[i];
      if (!prev || !current) continue;
      cumulative.push((cumulative[i - 1] ?? 0) + prev.distanceTo(current));
    }
    const length = cumulative[cumulative.length - 1] ?? 0;
    if (length > 8) splines.push({ points, cumulative, length });
  }
  return splines;
}

export function sampleSpline(spline: RailSpline, distance: number): { point: THREE.Vector3; tangent: THREE.Vector3 } {
  const clamped = Math.max(0, Math.min(spline.length, distance));
  let index = 1;
  while (index < spline.cumulative.length - 1 && (spline.cumulative[index] ?? 0) < clamped) index += 1;
  const a = spline.points[index - 1] ?? spline.points[0];
  const b = spline.points[index] ?? a;
  const start = spline.cumulative[index - 1] ?? 0;
  const end = spline.cumulative[index] ?? start + 1;
  const t = end === start ? 0 : (clamped - start) / (end - start);
  if (!a || !b) return { point: new THREE.Vector3(), tangent: new THREE.Vector3(0, 0, -1) };
  const point = a.clone().lerp(b, t);
  const tangent = b.clone().sub(a);
  if (tangent.lengthSq() < 1e-6) tangent.set(0, 0, -1);
  tangent.normalize();
  return { point, tangent };
}

export function headingFromTangent(tangent: THREE.Vector3): number {
  return Math.atan2(tangent.x, -tangent.z);
}

export function quaternionFromHeading(heading: number, target = new THREE.Quaternion()): THREE.Quaternion {
  return target.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading);
}
