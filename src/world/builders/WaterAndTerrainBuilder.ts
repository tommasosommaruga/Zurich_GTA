import * as THREE from "three";
import { sanitizeRing } from "../geo/polygon";
import type { CityMaterials } from "../materials";

function ringShape(ring: number[][]): THREE.Shape | null {
  const clean = sanitizeRing(ring);
  if (clean.length < 3) return null;
  const points = clean.map((point) => new THREE.Vector2(point[0], -(point[1] ?? 0)));
  const shape = new THREE.Shape(points);
  return shape;
}

export function buildWaterMesh(polygons: number[][][]): THREE.BufferGeometry | null {
  const geoms: THREE.BufferGeometry[] = [];
  for (const ring of polygons) {
    const shape = ringShape(ring);
    if (!shape) continue;
    try {
      const geom = new THREE.ShapeGeometry(shape);
      geom.rotateX(-Math.PI / 2);
      geoms.push(geom);
    } catch {
      // A broken shoreline ring should not take the rest of the chunk with it.
    }
  }
  if (geoms.length === 0) return null;
  if (geoms.length === 1 && geoms[0]) {
    geoms[0].translate(0, 0.04, 0);
    return geoms[0];
  }
  // Merge without the helper to keep this file independent of facade merging.
  const positions: number[] = [];
  for (const geom of geoms) {
    const attribute = geom.getAttribute("position");
    for (let i = 0; i < attribute.count; i += 1) {
      positions.push(attribute.getX(i), attribute.getY(i) + 0.04, attribute.getZ(i));
    }
    geom.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildTerrainGeometry(
  rows: number,
  cols: number,
  heights: ArrayLike<number>,
  chunkSize: number,
  originX: number,
  originZ: number,
  drape: { minX: number; minZ: number; spanX: number; spanZ: number } | null,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cellX = chunkSize / (cols - 1);
  const cellZ = chunkSize / (rows - 1);
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const x = ix * cellX;
      const z = iz * cellZ;
      const y = heights[iz * cols + ix] ?? 0;
      positions.push(x, y, z);
      const wet = y < 0;
      const grass = y > 8;
      const color = wet ? [0.45, 0.55, 0.42] : grass ? [0.45, 0.58, 0.34] : [0.62, 0.6, 0.52];
      colors.push(color[0], color[1], color[2]);
      if (drape) {
        uvs.push((originX + x - drape.minX) / drape.spanX, 1 - (originZ + z - drape.minZ) / drape.spanZ);
      } else {
        uvs.push(0, 0);
      }
    }
  }
  for (let iz = 0; iz < rows - 1; iz += 1) {
    for (let ix = 0; ix < cols - 1; ix += 1) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildTreeMesh(
  trees: number[][],
  materials: CityMaterials,
  ground: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  if (trees.length === 0) return group;
  const crown = new THREE.ConeGeometry(1.6, 4.2, 6);
  const trunk = new THREE.CylinderGeometry(0.22, 0.28, 1.4, 5);
  const crowns = new THREE.InstancedMesh(crown, materials.tree, trees.length);
  const trunks = new THREE.InstancedMesh(trunk, materials.trunk, trees.length);
  const dummy = new THREE.Object3D();
  trees.forEach((tree, index) => {
    const x = tree[0] ?? 0;
    const z = tree[1] ?? 0;
    const y = ground(x, z);
    dummy.position.set(x, y + 0.7, z);
    dummy.scale.set(1, 0.85 + (index % 4) * 0.08, 1);
    dummy.updateMatrix();
    trunks.setMatrixAt(index, dummy.matrix);
    dummy.position.set(x, y + 2.6, z);
    dummy.updateMatrix();
    crowns.setMatrixAt(index, dummy.matrix);
  });
  crowns.castShadow = true;
  trunks.castShadow = true;
  group.add(trunks, crowns);
  return group;
}
