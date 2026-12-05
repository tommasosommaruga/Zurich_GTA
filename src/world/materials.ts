import * as THREE from "three";
import type { FacadeKind } from "./types";

function canvasTexture(paint: (ctx: CanvasRenderingContext2D, size: number) => void, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");
  paint(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

interface FacadeRecipe {
  wall: string;
  window: string;
  frame: string;
  rows: number;
  cols: number;
  groundGlass?: boolean;
  /** Warm courses so a stone wall reads as stucco, not a flat fill. */
  stucco?: boolean;
}

function facadeTexture(recipe: FacadeRecipe): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    ctx.fillStyle = recipe.wall;
    ctx.fillRect(0, 0, size, size);
    if (recipe.stucco) {
      ctx.strokeStyle = "rgba(110, 78, 42, 0.22)";
      ctx.lineWidth = 1;
      for (let y = 6; y < size; y += 9) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    }
    const cellW = size / recipe.cols;
    const cellH = size / recipe.rows;
    const marginX = cellW * 0.34;
    const marginY = cellH * 0.36;
    for (let row = 0; row < recipe.rows; row += 1) {
      for (let col = 0; col < recipe.cols; col += 1) {
        const x = col * cellW + marginX;
        const y = row * cellH + marginY;
        const w = cellW - marginX * 2;
        const h = cellH - marginY * 2;
        const shop = recipe.groundGlass === true && row === recipe.rows - 1;
        ctx.fillStyle = shop ? "#9ec4d4" : recipe.window;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = recipe.frame;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
      }
    }
  });
}

/**
 * Curtain wall. Metalness stays low because the scene has no environment map;
 * a mirror finish would render black instead of glass.
 */
function glassCurtainTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    const sky = ctx.createLinearGradient(0, 0, size * 0.25, size);
    sky.addColorStop(0, "#c5e4ef");
    sky.addColorStop(0.42, "#3f849e");
    sky.addColorStop(1, "#14384a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    ctx.fillRect(0, Math.round(size * 0.14), size, Math.round(size * 0.07));
    ctx.strokeStyle = "#f4f8f9";
    ctx.lineWidth = 3;
    const cols = 3;
    const rows = 7;
    for (let col = 1; col < cols; col += 1) {
      const x = (col * size) / cols;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    for (let row = 1; row < rows; row += 1) {
      const y = (row * size) / rows;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  });
}

function roofTexture(color: string, line: string): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  });
}

export interface CityMaterials {
  facades: Record<FacadeKind, THREE.MeshStandardMaterial>;
  roofs: Record<FacadeKind, THREE.MeshStandardMaterial>;
  terrain: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  water: THREE.ShaderMaterial;
  tree: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
}

export function createCityMaterials(): CityMaterials {
  const facadeDefs: Record<FacadeKind, FacadeRecipe> = {
    sandstone: {
      wall: "#e4c99a",
      window: "#3d5968",
      frame: "#8d6844",
      rows: 3,
      cols: 2,
      stucco: true,
    },
    plaster: { wall: "#f3efe6", window: "#7f9aab", frame: "#c8c0b2", rows: 5, cols: 4 },
    retail: {
      wall: "#f7f4ee",
      window: "#8fb8c9",
      frame: "#b9b2a6",
      rows: 5,
      cols: 4,
      groundGlass: true,
    },
    glass: { wall: "#14384a", window: "#d7eef6", frame: "#f4f8f9", rows: 7, cols: 3 },
    oldtown: {
      wall: "#d7b98a",
      window: "#3a534f",
      frame: "#6e4e32",
      rows: 3,
      cols: 2,
      stucco: true,
    },
  };
  const roofDefs: Record<FacadeKind, [string, string]> = {
    sandstone: ["#8d3d32", "#5c241c"],
    plaster: ["#6e7580", "#444b54"],
    retail: ["#5c656e", "#333940"],
    glass: ["#355868", "#1d3340"],
    oldtown: ["#7a3428", "#4a1d16"],
  };
  const facades = {} as CityMaterials["facades"];
  const roofs = {} as CityMaterials["roofs"];
  const keys = Object.keys(facadeDefs) as FacadeKind[];
  for (const key of keys) {
    const glass = key === "glass";
    facades[key] = new THREE.MeshStandardMaterial({
      map: glass ? glassCurtainTexture() : facadeTexture(facadeDefs[key]),
      vertexColors: true,
      roughness: glass ? 0.12 : key === "sandstone" || key === "oldtown" ? 0.92 : 0.82,
      metalness: glass ? 0.18 : 0.02,
      emissive: glass ? new THREE.Color("#1a4558") : new THREE.Color("#000000"),
      emissiveIntensity: glass ? 0.22 : 0,
    });
    const roof = roofDefs[key];
    roofs[key] = new THREE.MeshStandardMaterial({
      map: roofTexture(roof[0], roof[1]),
      vertexColors: true,
      roughness: 0.9,
    });
  }

  const water = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color("#2f8fb3") },
      uDeep: { value: new THREE.Color("#0c3c52") },
    },
    vertexShader: `
      uniform float uTime;
      varying float vWave;
      void main() {
        vec3 displaced = position;
        float wave = sin(position.x * 0.12 + uTime * 1.4) * 0.07
          + cos(position.z * 0.09 + uTime) * 0.05;
        displaced.y += wave;
        vWave = wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      varying float vWave;
      void main() {
        float fres = clamp(vWave * 6.0 + 0.45, 0.0, 1.0);
        vec3 color = mix(uDeep, uShallow, fres);
        gl_FragColor = vec4(color, 0.86);
      }
    `,
  });

  return {
    facades,
    roofs,
    terrain: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    }),
    road: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    rail: new THREE.MeshStandardMaterial({ color: "#8d949c", roughness: 0.45, metalness: 0.6 }),
    water,
    tree: new THREE.MeshStandardMaterial({ color: "#2f6b3a", roughness: 0.85 }),
    trunk: new THREE.MeshStandardMaterial({ color: "#6b4a32", roughness: 0.9 }),
  };
}
