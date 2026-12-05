import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CHUNK_SIZE_M } from "../config/zurichConfig";
import type { DestructionSystem } from "../gameplay/destruction/DestructionSystem";
import { GROUP_BUILDING, GROUP_TERRAIN, interaction } from "../physics/groups";
import { buildBuildings } from "./builders/BuildingBuilder";
import { buildRails, buildRoads } from "./builders/RoadNetworkBuilder";
import { buildTerrainGeometry, buildTreeMesh, buildWaterMesh } from "./builders/WaterAndTerrainBuilder";
import { packHeightfield, sampleRowMajor } from "./geo/heightfield";
import { chunkKey, chunkOf, chunkOrigin } from "./geo/projection";
import { loadChunkSwissImage } from "./ImageryDrape";
import type { CityMaterials } from "./materials";
import type { WorldDataProvider } from "./providers/WorldDataProvider";
import type { BakedChunk, WorldManifest } from "./types";

export interface ChunkHooks {
  onLoad(chunk: BakedChunk, originX: number, originZ: number): void;
  onUnload(key: string): void;
}

interface LoadedChunk {
  key: string;
  group: THREE.Group;
  bodies: RAPIER.RigidBody[];
  rows: number;
  cols: number;
  heights: number[];
  originX: number;
  originZ: number;
  buildings: THREE.Object3D;
  terrainMaterial: THREE.MeshStandardMaterial;
}

export interface DrapeRect {
  minX: number;
  minZ: number;
  spanX: number;
  spanZ: number;
}

/**
 * Seam-preserving Laplacian smoothing for a chunk heightfield.
 * Keeps border vertices fixed so neighboring chunks stay 100% seamless while removing
 * abrupt meter-scale bumps that cause jumps when walking or driving.
 */
function smoothTerrainHeights(rows: number, cols: number, raw: number[], passes = 3): number[] {
  let current = raw.slice();
  let next = raw.slice();
  for (let pass = 0; pass < passes; pass += 1) {
    for (let iz = 1; iz < rows - 1; iz += 1) {
      for (let ix = 1; ix < cols - 1; ix += 1) {
        const i = iz * cols + ix;
        const c = current[i] ?? 0;
        const n = current[(iz - 1) * cols + ix] ?? c;
        const s = current[(iz + 1) * cols + ix] ?? c;
        const w = current[iz * cols + (ix - 1)] ?? c;
        const e = current[iz * cols + (ix + 1)] ?? c;
        next[i] = c * 0.4 + (n + s + w + e) * 0.15;
      }
    }
    const swap = current;
    current = next;
    next = swap;
  }
  return current;
}

export class ChunkStreamer {
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly pending = new Set<string>();
  private readonly aerialCache = new Map<string, THREE.CanvasTexture>();
  private readonly aerialPending = new Set<string>();
  private buildingsVisible = true;
  private aerialDrape = true;
  private playMinCx = Number.NEGATIVE_INFINITY;
  private playMaxCx = Number.POSITIVE_INFINITY;
  private playMinCz = Number.NEGATIVE_INFINITY;
  private playMaxCz = Number.POSITIVE_INFINITY;

  constructor(
    private readonly provider: WorldDataProvider,
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    private readonly materials: CityMaterials,
    private readonly manifest: WorldManifest,
    private readonly hooks: ChunkHooks,
    _drape: DrapeRect,
    private readonly destruction: DestructionSystem | null = null,
  ) {}

  get chunkCount(): number {
    return this.loaded.size;
  }

  setPlayWindow(minCx: number, maxCx: number, minCz: number, maxCz: number): void {
    this.playMinCx = minCx;
    this.playMaxCx = maxCx;
    this.playMinCz = minCz;
    this.playMaxCz = maxCz;
  }

  setBuildingsVisible(visible: boolean): void {
    this.buildingsVisible = visible;
    for (const chunk of this.loaded.values()) chunk.buildings.visible = visible;
  }

  setAerialDrape(enabled: boolean): void {
    this.aerialDrape = enabled;
    const size = this.manifest.chunkSizeM || CHUNK_SIZE_M;
    for (const chunk of this.loaded.values()) {
      if (enabled) {
        const cached = this.aerialCache.get(chunk.key);
        if (cached) {
          chunk.terrainMaterial.map = cached;
          chunk.terrainMaterial.vertexColors = false;
          chunk.terrainMaterial.needsUpdate = true;
        } else {
          this.loadChunkAerial(chunk.key, chunk.originX, chunk.originZ, size);
        }
      } else {
        chunk.terrainMaterial.map = this.materials.terrain.map;
        chunk.terrainMaterial.vertexColors = true;
        chunk.terrainMaterial.needsUpdate = true;
      }
    }
  }

  update(x: number, z: number, radius: number, keep: Array<{ x: number; z: number }> = []): void {
    const center = chunkOf(x, z, this.manifest.chunkSizeM);
    const size = this.manifest.chunkSizeM;
    const pinned = new Set<string>([chunkKey(center.cx, center.cz)]);
    for (const point of keep) {
      const chunk = chunkOf(point.x, point.z, size);
      const dx = Math.abs(chunk.cx - center.cx);
      const dz = Math.abs(chunk.cz - center.cz);
      if (dx > radius || dz > radius) continue;
      pinned.add(chunkKey(chunk.cx, chunk.cz));
      this.request(chunk.cx, chunk.cz);
    }
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        this.request(center.cx + dx, center.cz + dz);
      }
    }
    for (const [key, chunk] of this.loaded) {
      if (pinned.has(key)) continue;
      const [cxText, czText] = key.split("_");
      const cx = Number(cxText);
      const cz = Number(czText);
      if (Math.abs(cx - center.cx) > radius + 1 || Math.abs(cz - center.cz) > radius + 1) {
        this.unload(key, chunk);
      }
    }
  }

  async preload(x: number, z: number, radius: number): Promise<void> {
    const center = chunkOf(x, z, this.manifest.chunkSizeM);
    const jobs: Array<Promise<void>> = [];
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        jobs.push(this.request(center.cx + dx, center.cz + dz));
      }
    }
    await Promise.all(jobs);
  }

  sampleHeight(x: number, z: number): number | null {
    const { cx, cz } = chunkOf(x, z, this.manifest.chunkSizeM);
    const chunk = this.loaded.get(chunkKey(cx, cz));
    if (!chunk || chunk.cols < 2 || chunk.rows < 2) return null;
    const fx = ((x - chunk.originX) / this.manifest.chunkSizeM) * (chunk.cols - 1);
    const fz = ((z - chunk.originZ) / this.manifest.chunkSizeM) * (chunk.rows - 1);
    return sampleRowMajor(chunk.rows, chunk.cols, chunk.heights, fx, fz);
  }

  private async request(cx: number, cz: number): Promise<void> {
    if (cx < this.manifest.minCx || cx > this.manifest.maxCx) return;
    if (cz < this.manifest.minCz || cz > this.manifest.maxCz) return;
    const outsideX = cx < this.playMinCx || cx > this.playMaxCx;
    const outsideZ = cz < this.playMinCz || cz > this.playMaxCz;
    if (outsideX || outsideZ) return;
    const key = chunkKey(cx, cz);
    if (this.loaded.has(key) || this.pending.has(key)) return;
    this.pending.add(key);
    try {
      const chunk = await this.provider.loadChunk(cx, cz);
      if (!chunk || this.loaded.has(key)) return;
      const boot = document.getElementById("boot");
      if (boot) boot.textContent = `building ${key}`;
      this.mount(key, chunk);
    } catch (error) {
      console.warn(`Chunk ${key} failed`, error);
    } finally {
      this.pending.delete(key);
    }
  }

  private mount(key: string, chunk: BakedChunk): void {
    const size = this.manifest.chunkSizeM || CHUNK_SIZE_M;
    const origin = chunkOrigin(chunk.cx, chunk.cz, size);
    const group = new THREE.Group();
    group.position.set(origin.x, 0, origin.z);
    const bodies: RAPIER.RigidBody[] = [];

    const heights = smoothTerrainHeights(chunk.terrain.rows, chunk.terrain.cols, chunk.terrain.heights, 3);

    const terrainGeom = buildTerrainGeometry(
      chunk.terrain.rows,
      chunk.terrain.cols,
      heights,
      size,
      origin.x,
      origin.z,
      null,
    );
    const cachedAerial = this.aerialDrape ? this.aerialCache.get(key) ?? null : null;
    const terrainMaterial = new THREE.MeshStandardMaterial({
      map: cachedAerial ?? this.materials.terrain.map,
      vertexColors: !cachedAerial,
      roughness: 0.96,
      metalness: 0,
    });
    const terrain = new THREE.Mesh(terrainGeom, terrainMaterial);
    terrain.receiveShadow = true;
    group.add(terrain);

    const packed = packHeightfield(chunk.terrain.rows, chunk.terrain.cols, heights);
    const fieldBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(origin.x + size / 2, 0, origin.z + size / 2),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(
        chunk.terrain.rows - 1,
        chunk.terrain.cols - 1,
        packed,
        new RAPIER.Vector3(size, 1, size),
        RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES,
      )
        .setFriction(1.35)
        .setCollisionGroups(interaction(GROUP_TERRAIN, 0xffff)),
      fieldBody,
    );
    bodies.push(fieldBody);

    const anchor = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(origin.x, 0, origin.z),
    );
    bodies.push(anchor);

    const ground = (x: number, z: number) => {
      const fx = (x / size) * (chunk.terrain.cols - 1);
      const fz = (z / size) * (chunk.terrain.rows - 1);
      return sampleRowMajor(chunk.terrain.rows, chunk.terrain.cols, heights, fx, fz);
    };

    const buildings = buildBuildings(chunk.buildings, this.materials, ground);
    buildings.group.visible = this.buildingsVisible;
    group.add(buildings.group);
    const roads = buildRoads(chunk.roads, ground);
    if (roads.geometry.getAttribute("position").count > 0) {
      const mesh = new THREE.Mesh(roads.geometry, this.materials.road);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const rails = buildRails(chunk.rails, ground);
    if (rails.getAttribute("position").count > 0) {
      group.add(new THREE.Mesh(rails, this.materials.rail));
    }
    const water = buildWaterMesh(chunk.water);
    if (water) {
      const mesh = new THREE.Mesh(water, this.materials.water);
      group.add(mesh);
    }
    group.add(buildTreeMesh(chunk.trees, this.materials, ground));

    for (const entry of buildings.entries) {
      const colliders: RAPIER.Collider[] = [];
      if (entry.hull) {
        const desc = RAPIER.ColliderDesc.convexHull(entry.hull);
        if (desc) {
          colliders.push(
            this.world.createCollider(
              desc.setFriction(0.9).setCollisionGroups(interaction(GROUP_BUILDING, 0xffff)),
              anchor,
            ),
          );
        }
      }
      const buildingId = `${key}:${entry.index}`;
      // Building meshes live in the chunk group (local space). Blasts use world space.
      const worldX = origin.x + entry.x;
      const worldZ = origin.z + entry.z;
      if (this.destruction) {
        this.destruction.registerBuilding({
          id: buildingId,
          x: worldX,
          y: entry.y,
          z: worldZ,
          remove: () => {
            entry.group.removeFromParent();
            entry.group.traverse((child: THREE.Object3D) => {
              const mesh = child as THREE.Mesh;
              if (mesh.geometry) mesh.geometry.dispose();
            });
            for (const collider of colliders) this.world.removeCollider(collider, true);
          },
        });
      }
    }
    for (const box of [...buildings.boxes, ...roads.bridgeBoxes]) {
      const membership = buildings.boxes.includes(box) ? GROUP_BUILDING : GROUP_TERRAIN;
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz)
          .setTranslation(box.x, box.y, box.z)
          .setRotation({ x: box.qx, y: box.qy, z: box.qz, w: box.qw })
          .setFriction(0.9)
          .setCollisionGroups(interaction(membership, 0xffff)),
        anchor,
      );
    }

    this.scene.add(group);
    this.loaded.set(key, {
      key,
      group,
      bodies,
      rows: chunk.terrain.rows,
      cols: chunk.terrain.cols,
      heights,
      originX: origin.x,
      originZ: origin.z,
      buildings: buildings.group,
      terrainMaterial,
    });
    if (this.aerialDrape && !cachedAerial) {
      this.loadChunkAerial(key, origin.x, origin.z, size);
    }
    this.hooks.onLoad(chunk, origin.x, origin.z);
  }

  private loadChunkAerial(key: string, originX: number, originZ: number, size: number): void {
    if (this.aerialPending.has(key) || this.aerialCache.has(key)) return;
    this.aerialPending.add(key);
    void loadChunkSwissImage(originX, originZ, size)
      .then((texture) => {
        if (!texture) return;
        this.aerialCache.set(key, texture);
        // Cap cached aerial textures so GPU memory stays bounded during long roams.
        if (this.aerialCache.size > 48) {
          for (const [oldKey, oldTex] of this.aerialCache) {
            if (!this.loaded.has(oldKey)) {
              oldTex.dispose();
              this.aerialCache.delete(oldKey);
              break;
            }
          }
        }
        const chunk = this.loaded.get(key);
        if (chunk && this.aerialDrape) {
          chunk.terrainMaterial.map = texture;
          chunk.terrainMaterial.vertexColors = false;
          chunk.terrainMaterial.needsUpdate = true;
        }
      })
      .finally(() => {
        this.aerialPending.delete(key);
      });
  }

  private unload(key: string, chunk: LoadedChunk): void {
    this.hooks.onUnload(key);
    this.destruction?.unregisterChunk(`${key}:`);
    chunk.group.removeFromParent();
    chunk.group.traverse((child: THREE.Object3D) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    chunk.terrainMaterial.dispose();
    for (const body of chunk.bodies) this.world.removeRigidBody(body);
    this.loaded.delete(key);
  }
}
