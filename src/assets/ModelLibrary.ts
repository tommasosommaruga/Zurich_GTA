import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { getSharedDracoLoader } from "../world/providers/LiveTilesLayer";

export type HumanRole = "player" | "pedestrian" | "police";

export interface AnimatedFigure {
  group: THREE.Group;
  animate(dt: number, speed: number, punchPhase: number, swimming: boolean): void;
}

export interface PoliceLightbar {
  red: THREE.MeshStandardMaterial;
  blue: THREE.MeshStandardMaterial;
}

export interface CarVisualSpec {
  half: { x: number; y: number; z: number };
  color: string;
  accent: string;
  kind: "car" | "bus";
  plate: string;
  isPolice?: boolean;
}

const gltfCache = new Map<string, Promise<THREE.Object3D | null>>();
let sharedGltfLoader: GLTFLoader | null = null;

function getGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setDRACOLoader(getSharedDracoLoader());
  }
  return sharedGltfLoader;
}

/**
 * Loads and caches a glTF/GLB asset with shared Draco decoding, cloning via SkeletonUtils.
 * Returns null if the asset is missing or offline so procedural 3D polygon fallbacks take over.
 */
export async function loadGltfClone(url: string): Promise<THREE.Object3D | null> {
  let pending = gltfCache.get(url);
  if (!pending) {
    pending = getGltfLoader()
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });
        return gltf.scene as THREE.Object3D;
      })
      .catch(() => null);
    gltfCache.set(url, pending);
  }
  const source = await pending;
  return source ? SkeletonUtils.clone(source) : null;
}

const PED_JACKETS = ["#2e5f8a", "#7e312c", "#2d6a4f", "#5e3d6e", "#b57c3a", "#3d4652"];
const PED_PANTS = ["#222831", "#2f3e4e", "#3b352d", "#1f242b"];
const SKIN_TONES = ["#e6b89c", "#d49b79", "#f0c9ad", "#a67051", "#c68b67"];

/**
 * Articulated multi-part 3D human figure with walk/run/swim/punch animation.
 * Positioned so feet touch y ≈ -0.78 (matching the Rapier player capsule halfHeight + radius).
 */
export function createHumanFigure(role: HumanRole, seed = 0): AnimatedFigure {
  const group = new THREE.Group();
  const jacketColor =
    role === "player"
      ? "#1b4d89"
      : role === "police"
        ? "#102a52"
        : (PED_JACKETS[seed % PED_JACKETS.length] ?? "#2e5f8a");
  const pantsColor =
    role === "player"
      ? "#1f252e"
      : role === "police"
        ? "#0f1c33"
        : (PED_PANTS[seed % PED_PANTS.length] ?? "#222831");
  const skinColor = role === "player" ? "#e4b698" : (SKIN_TONES[seed % SKIN_TONES.length] ?? "#e6b89c");

  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: role === "police" ? "#d7f04a" : "#e8e4dc",
    roughness: 0.8,
  });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: "#191b1e", roughness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: role === "police" ? "#102a52" : ["#261c15", "#4a3525", "#1b1b1d", "#7a5b38"][seed % 4] ?? "#261c15",
    roughness: 0.8,
  });

  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  // Torso (slightly tapered jacket + collar/shirt front)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), jacketMat);
  torso.position.y = 0.08;
  torso.castShadow = true;
  bodyRoot.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.255), shirtMat);
  chest.position.set(0, 0.12, 0);
  bodyRoot.add(chest);

  // Pelvis / belt
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.23), shoeMat);
  belt.position.y = -0.22;
  bodyRoot.add(belt);

  // Head + hair/cap
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.52;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.26), hairMat);
  hair.position.y = 0.11;
  headGroup.add(hair);

  if (role === "police") {
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.14), shoeMat);
    brim.position.set(0, 0.07, 0.14);
    headGroup.add(brim);
  }
  bodyRoot.add(headGroup);

  // Arms pivoted at shoulders
  const leftArm = makeLimb(0.12, 0.48, 0.12, jacketMat, skinMat, 0.1);
  leftArm.position.set(-0.28, 0.3, 0);
  const rightArm = makeLimb(0.12, 0.48, 0.12, jacketMat, skinMat, 0.1);
  rightArm.position.set(0.28, 0.3, 0);
  bodyRoot.add(leftArm, rightArm);

  // Legs pivoted at hips
  const leftLeg = makeLimb(0.15, 0.54, 0.16, pantsMat, shoeMat, 0.12);
  leftLeg.position.set(-0.11, -0.24, 0);
  const rightLeg = makeLimb(0.15, 0.54, 0.16, pantsMat, shoeMat, 0.12);
  rightLeg.position.set(0.11, -0.24, 0);
  bodyRoot.add(leftLeg, rightLeg);

  let phase = seed * 1.3;
  return {
    group,
    animate(dt: number, speed: number, punchPhase: number, swimming: boolean): void {
      const clampedSpeed = Math.min(8, Math.abs(speed));
      phase += dt * (clampedSpeed > 0.2 ? 3.2 + clampedSpeed * 1.15 : 1.5);
      const stride = clampedSpeed > 0.2 ? Math.min(1, clampedSpeed / 5.5) : 0;
      const swing = Math.sin(phase) * 0.75 * stride;

      bodyRoot.rotation.x = swimming ? Math.PI * 0.35 : stride * 0.08;
      bodyRoot.position.y = clampedSpeed > 0.2 ? Math.abs(Math.sin(phase)) * 0.045 * stride : 0;

      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;
      leftArm.rotation.x = -swing * 0.9;
      if (punchPhase > 0) {
        rightArm.rotation.x = -Math.PI * 0.58 * Math.sin(punchPhase * Math.PI);
        torso.rotation.y = -0.35 * Math.sin(punchPhase * Math.PI);
      } else {
        rightArm.rotation.x = swing * 0.9;
        torso.rotation.y = 0;
      }
    },
  };
}

function makeLimb(
  w: number,
  h: number,
  d: number,
  upperMat: THREE.Material,
  endMat: THREE.Material,
  endH: number,
): THREE.Group {
  const pivot = new THREE.Group();
  const upper = new THREE.Mesh(new THREE.BoxGeometry(w, h - endH, d), upperMat);
  upper.position.y = -(h - endH) / 2;
  upper.castShadow = true;
  const end = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, endH, d * 1.12), endMat);
  end.position.y = -(h - endH) - endH / 2;
  end.castShadow = true;
  pivot.add(upper, end);
  return pivot;
}

/**
 * Detailed multi-part 3D polygon chassis for cars, Stadtpolizei cruisers, and VBZ buses.
 */
export function createVehicleChassisMesh(
  spec: CarVisualSpec,
): { group: THREE.Group; lightbar?: PoliceLightbar } {
  if (spec.kind === "bus") return { group: buildBusBody(spec) };
  return buildCarBody(spec);
}

function buildCarBody(spec: CarVisualSpec): { group: THREE.Group; lightbar?: PoliceLightbar } {
  const root = new THREE.Group();
  const w = spec.half.x * 2;
  const h = spec.half.y * 2;
  const l = spec.half.z * 2;

  const paint = new THREE.MeshStandardMaterial({
    color: spec.color,
    roughness: 0.38,
    metalness: 0.28,
  });
  const trim = new THREE.MeshStandardMaterial({ color: "#1c2026", roughness: 0.7, metalness: 0.2 });
  const glass = new THREE.MeshStandardMaterial({
    color: "#1b3347",
    roughness: 0.12,
    metalness: 0.35,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: "#fff8dc",
    emissive: "#ffe9a8",
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: "#cc1818",
    emissive: "#ff2222",
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  // Lower sculpted body
  const lower = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.62, l * 0.96), paint);
  lower.position.y = -h * 0.1;
  lower.castShadow = true;
  lower.receiveShadow = true;
  root.add(lower);

  // Front & rear bumpers
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, h * 0.24, 0.22), trim);
  frontBumper.position.set(0, -h * 0.3, -l * 0.48);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, h * 0.24, 0.22), trim);
  rearBumper.position.set(0, -h * 0.3, l * 0.48);
  root.add(frontBumper, rearBumper);

  // Tapered hood (slightly lower than beltline)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.18, l * 0.32), paint);
  hood.position.set(0, h * 0.24, -l * 0.3);
  hood.rotation.x = 0.08;
  hood.castShadow = true;
  root.add(hood);

  // Greenhouse / cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, h * 0.62, l * 0.46), glass);
  cabin.position.set(0, h * 0.48, l * 0.04);
  cabin.castShadow = true;
  root.add(cabin);

  // Roof cap
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, h * 0.1, l * 0.4), paint);
  roof.position.set(0, h * 0.8, l * 0.06);
  roof.castShadow = true;
  root.add(roof);

  // Side mirrors
  const leftMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), trim);
  leftMirror.position.set(-w * 0.54, h * 0.32, -l * 0.12);
  const rightMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), trim);
  rightMirror.position.set(w * 0.54, h * 0.32, -l * 0.12);
  root.add(leftMirror, rightMirror);

  // Grille + headlights + taillights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(w * 0.46, h * 0.22, 0.06), trim);
  grille.position.set(0, -h * 0.06, -l * 0.49);
  root.add(grille);

  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.06), headlightMat);
    hl.position.set(side * w * 0.34, 0, -l * 0.49);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.06), taillightMat);
    tl.position.set(side * w * 0.33, 0.02, l * 0.49);
    root.add(hl, tl);
  }

  // ZH Plates (front & rear)
  const frontPlate = plateMesh(spec.plate);
  frontPlate.position.set(0, -h * 0.26, -l * 0.51);
  frontPlate.rotation.y = Math.PI;
  const rearPlate = plateMesh(spec.plate);
  rearPlate.position.set(0, -h * 0.22, l * 0.51);
  root.add(frontPlate, rearPlate);

  let lightbar: PoliceLightbar | undefined;
  if (spec.isPolice) {
    const blueStripe = new THREE.MeshStandardMaterial({ color: "#15468a", roughness: 0.4 });
    const orangeStripe = new THREE.MeshStandardMaterial({
      color: "#ff6b1a",
      emissive: "#ff4d00",
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    for (const side of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.03, h * 0.2, l * 0.88), blueStripe);
      band.position.set(side * (w * 0.505), -h * 0.06, 0);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.035, h * 0.08, l * 0.82), orangeStripe);
      accent.position.set(side * (w * 0.508), -h * 0.18, 0);
      root.add(band, accent);
    }
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 0.06, 0.24), trim);
    barBase.position.set(0, h * 0.88, l * 0.02);
    const redMat = new THREE.MeshStandardMaterial({
      color: "#ff2d2d",
      emissive: "#ff2d2d",
      emissiveIntensity: 2.2,
    });
    const blueMat = new THREE.MeshStandardMaterial({
      color: "#2f6bff",
      emissive: "#2f6bff",
      emissiveIntensity: 2.2,
    });
    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.22), redMat);
    redPod.position.set(-0.24, h * 0.94, l * 0.02);
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.22), blueMat);
    bluePod.position.set(0.24, h * 0.94, l * 0.02);
    root.add(barBase, redPod, bluePod);
    lightbar = { red: redMat, blue: blueMat };
  }

  return { group: root, lightbar };
}

function buildBusBody(spec: CarVisualSpec): THREE.Group {
  const root = new THREE.Group();
  const w = spec.half.x * 2;
  const h = spec.half.y * 2;
  const l = spec.half.z * 2;

  const white = new THREE.MeshStandardMaterial({ color: "#f4f7fb", roughness: 0.45, metalness: 0.12 });
  const vbzBlue = new THREE.MeshStandardMaterial({ color: "#0b3d91", roughness: 0.42, metalness: 0.15 });
  const glass = new THREE.MeshStandardMaterial({ color: "#1c364d", roughness: 0.14, metalness: 0.3 });
  const trim = new THREE.MeshStandardMaterial({ color: "#1e2228", roughness: 0.75 });
  const led = new THREE.MeshStandardMaterial({
    color: "#ffd84d",
    emissive: "#ffbe1a",
    emissiveIntensity: 1.5,
  });

  // Main upper white shell
  const upper = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.62, l), white);
  upper.position.y = h * 0.18;
  upper.castShadow = true;
  upper.receiveShadow = true;
  root.add(upper);

  // Lower VBZ blue skirt
  const lower = new THREE.Mesh(new THREE.BoxGeometry(w * 1.01, h * 0.38, l * 0.99), vbzBlue);
  lower.position.y = -h * 0.31;
  lower.castShadow = true;
  root.add(lower);

  // Panoramic side window bands
  for (const side of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.04, h * 0.34, l * 0.88), glass);
    win.position.set(side * (w * 0.505), h * 0.14, 0.1);
    root.add(win);
  }

  // Front windshield + destination LED
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.42, 0.06), glass);
  windshield.position.set(0, h * 0.14, -l * 0.502);
  const dest = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 0.24, 0.06), led);
  dest.position.set(0, h * 0.42, -l * 0.504);
  root.add(windshield, dest);

  // Roof AC pods
  for (const z of [-2.4, 1.8]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 0.24, 1.8), trim);
    pod.position.set(0, h * 0.5 + 0.12, z);
    root.add(pod);
  }

  // Headlights & taillights
  const hlMat = new THREE.MeshStandardMaterial({
    color: "#fff8dc",
    emissive: "#ffe9a8",
    emissiveIntensity: 1.5,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: "#cc1818",
    emissive: "#ff2222",
    emissiveIntensity: 1.4,
  });
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.06), hlMat);
    hl.position.set(side * w * 0.36, -h * 0.24, -l * 0.505);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.06), tlMat);
    tl.position.set(side * w * 0.38, -h * 0.18, l * 0.505);
    root.add(hl, tl);
  }

  const plate = plateMesh(spec.plate);
  plate.position.set(0, -h * 0.38, -l * 0.51);
  plate.rotation.y = Math.PI;
  root.add(plate);

  return root;
}

/** Sculpted traffic car mesh (with cabin, wheels, and lights) for ambient street life. */
export function createTrafficCarModel(seed: number): THREE.Group {
  const colors = ["#d8dee6", "#2b3542", "#245c3a", "#8c1d18", "#c9973e", "#4d6175"];
  const color = colors[seed % colors.length] ?? "#d8dee6";
  const built = buildCarBody({
    half: { x: 0.82, y: 0.44, z: 1.9 },
    color,
    accent: "#1b3347",
    kind: "car",
    plate: `ZH ${100 + ((seed * 37) % 890)}`,
  });
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#191c20", roughness: 0.78 });
  const rimMat = new THREE.MeshStandardMaterial({ color: "#bfc6ce", roughness: 0.35, metalness: 0.5 });
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10);
  const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.24, 8);
  for (const x of [-0.76, 0.76]) {
    for (const z of [-1.2, 1.15]) {
      const tire = new THREE.Mesh(wheelGeo, wheelMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(x, -0.34, z);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(x, -0.34, z);
      built.group.add(tire, rim);
    }
  }
  return built.group;
}

export function plateMesh(text: string): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 48;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4f4f4";
    ctx.fillRect(0, 0, 128, 48);
    ctx.fillStyle = "#b00000";
    ctx.fillRect(0, 0, 18, 48);
    ctx.fillStyle = "#111";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(text, 24, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  return new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.26), material);
}
