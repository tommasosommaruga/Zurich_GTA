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

function asphaltTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    ctx.fillStyle = "#d8dce0";
    ctx.fillRect(0, 0, size, size);
    // Subtle mineral aggregate so vertex-colored asphalt & cobble read crisply up close.
    for (let i = 0; i < 650; i += 1) {
      const x = (i * 73) % size;
      const y = (i * 137 + Math.floor(i / 7) * 19) % size;
      const shade = i % 3 === 0 ? "rgba(255,255,255,0.16)" : "rgba(20,24,28,0.18)";
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 2, 2);
    }
  }, 128);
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

function groundDetailTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    // Neutral warm base so vertex colors (urban stone, lakeside sand, alpine grass) tint cleanly.
    ctx.fillStyle = "#e0dfd9";
    ctx.fillRect(0, 0, size, size);
    // Multi-scale organic mineral/turf noise (no grid lines) so ground looks natural up close.
    for (let i = 0; i < 6000; i += 1) {
      const x = (i * 73 + (i >> 3) * 19) % size;
      const y = (i * 137 + (i >> 2) * 31) % size;
      const shade = 200 + ((i * 29) % 42);
      const w = 1 + (i % 3);
      ctx.fillStyle = `rgb(${shade},${shade},${shade - 4})`;
      ctx.fillRect(x, y, w, w);
    }
    for (let i = 0; i < 420; i += 1) {
      const x = (i * 97) % size;
      const y = (i * 193) % size;
      const r = 4 + (i % 9);
      ctx.fillStyle = i % 2 === 0 ? "rgba(180, 178, 168, 0.14)" : "rgba(240, 238, 230, 0.12)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 256);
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
      uShallow: { value: new THREE.Color("#2f96b8") },
      uDeep: { value: new THREE.Color("#0a364d") },
      uSpec: { value: new THREE.Color("#d9f4ff") },
    },
    vertexShader: `
      uniform float uTime;
      varying float vWave;
      varying vec3 vWorldPos;
      void main() {
        vec3 displaced = position;
        float wave = sin(position.x * 0.14 + uTime * 1.45) * 0.06
          + cos(position.z * 0.11 + uTime * 1.05) * 0.05;
        displaced.y += wave;
        vWave = wave;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uSpec;
      uniform float uTime;
      varying float vWave;
      varying vec3 vWorldPos;
      void main() {
        float ripple = sin(vWorldPos.x * 0.65 + uTime * 2.1) * cos(vWorldPos.z * 0.55 - uTime * 1.6);
        float fres = clamp(vWave * 6.0 + 0.46 + ripple * 0.08, 0.0, 1.0);
        vec3 color = mix(uDeep, uShallow, fres);
        float glint = smoothstep(0.82, 0.98, ripple * 0.5 + 0.5 + vWave * 2.0);
        color = mix(color, uSpec, glint * 0.28);
        gl_FragColor = vec4(color, 0.88);
      }
    `,
  });

  const roadTex = asphaltTexture();
  roadTex.repeat.set(1, 1);
  const groundTex = groundDetailTexture();
  groundTex.repeat.set(28, 28);
  groundTex.anisotropy = 8;

  return {
    facades,
    roofs,
    terrain: new THREE.MeshStandardMaterial({
      map: groundTex,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
    }),
    road: new THREE.MeshStandardMaterial({
      map: roadTex,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    rail: new THREE.MeshStandardMaterial({
      color: "#8d949c",
      roughness: 0.45,
      metalness: 0.6,
      side: THREE.DoubleSide,
    }),
    water,
    tree: new THREE.MeshStandardMaterial({ color: "#2f6b3a", roughness: 0.85 }),
    trunk: new THREE.MeshStandardMaterial({ color: "#6b4a32", roughness: 0.9 }),
  };
}
