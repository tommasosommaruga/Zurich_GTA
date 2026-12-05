import * as THREE from "three";
import { assertNever } from "../utils/assertNever";
import type { PropKind } from "./types";

export interface PropVisual {
  object: THREE.Group;
  hx: number;
  hy: number;
  hz: number;
  breakable: boolean;
  sensor: boolean;
  lamps?: { red: THREE.Mesh; yellow: THREE.Mesh; green: THREE.Mesh };
}

function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.75 }),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

export function createPropObject(kind: PropKind): PropVisual {
  const object = new THREE.Group();
  switch (kind) {
    case "streetlamp": {
      object.add(box(0.18, 4.2, 0.18, "#2c3136", 0, 0, 0));
      object.add(box(0.7, 0.12, 0.28, "#f2e2a2", 0.3, 1.9, 0));
      return { object, hx: 0.35, hy: 2.1, hz: 0.2, breakable: true, sensor: false };
    }
    case "bench": {
      object.add(box(1.6, 0.12, 0.45, "#8a5a32", 0, -0.15, 0));
      object.add(box(1.6, 0.5, 0.08, "#8a5a32", 0, 0.15, -0.2));
      return { object, hx: 0.8, hy: 0.45, hz: 0.28, breakable: true, sensor: false };
    }
    case "bin":
      object.add(box(0.55, 0.9, 0.55, "#2f6b4f"));
      return { object, hx: 0.3, hy: 0.45, hz: 0.3, breakable: true, sensor: false };
    case "sign":
      object.add(box(0.08, 2.2, 0.08, "#666"));
      object.add(box(0.7, 0.7, 0.06, "#d23b3b", 0, 0.7, 0));
      return { object, hx: 0.35, hy: 1.1, hz: 0.1, breakable: true, sensor: false };
    case "cone": {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.7, 8),
        new THREE.MeshStandardMaterial({ color: "#ff7a18" }),
      );
      object.add(cone);
      return { object, hx: 0.22, hy: 0.35, hz: 0.22, breakable: true, sensor: false };
    }
    case "cafe-table":
      object.add(box(0.7, 0.08, 0.7, "#f4f1ea", 0, 0.25, 0));
      object.add(box(0.08, 0.7, 0.08, "#888", 0, -0.1, 0));
      return { object, hx: 0.35, hy: 0.4, hz: 0.35, breakable: true, sensor: false };
    case "cafe-chair":
      object.add(box(0.4, 0.08, 0.4, "#f7f7f7", 0, -0.05, 0));
      object.add(box(0.4, 0.45, 0.06, "#f7f7f7", 0, 0.2, -0.16));
      return { object, hx: 0.22, hy: 0.4, hz: 0.22, breakable: true, sensor: false };
    case "fountain": {
      object.add(box(1.6, 0.7, 1.6, "#d9d3c8"));
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 0.12, 12),
        new THREE.MeshStandardMaterial({ color: "#7ec8e0", transparent: true, opacity: 0.85 }),
      );
      water.position.y = 0.35;
      object.add(water);
      return { object, hx: 0.8, hy: 0.45, hz: 0.8, breakable: false, sensor: true };
    }
    case "atm":
      object.add(box(0.7, 1.6, 0.4, "#1d4e89"));
      object.add(box(0.4, 0.25, 0.05, "#9ad1ff", 0, 0.2, 0.2));
      return { object, hx: 0.35, hy: 0.8, hz: 0.25, breakable: false, sensor: true };
    case "ticket-machine":
      object.add(box(0.55, 1.5, 0.35, "#0b3d91"));
      object.add(box(0.3, 0.2, 0.04, "#f2f2f2", 0, 0.15, 0.18));
      return { object, hx: 0.3, hy: 0.75, hz: 0.2, breakable: false, sensor: true };
    case "traffic-light": {
      object.add(box(0.16, 3.2, 0.16, "#222", 0, 0, 0));
      const housing = box(0.28, 0.9, 0.28, "#1a1a1a", 0, 1.15, 0);
      object.add(housing);
      const lamp = (color: string, y: number) => {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 8, 8),
          new THREE.MeshStandardMaterial({ color, emissive: "#000", roughness: 0.4 }),
        );
        mesh.position.set(0, y, 0.12);
        object.add(mesh);
        return mesh;
      };
      const red = lamp("#3a0000", 1.4);
      const yellow = lamp("#3a3200", 1.15);
      const green = lamp("#003318", 0.9);
      return { object, hx: 0.2, hy: 1.6, hz: 0.2, breakable: false, sensor: false, lamps: { red, yellow, green } };
    }
    case "ramp": {
      const mesh = box(3.2, 0.4, 6, "#888");
      mesh.rotation.x = -0.18;
      object.add(mesh);
      return { object, hx: 1.6, hy: 0.5, hz: 3, breakable: false, sensor: false };
    }
    case "cash": {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 0.08, 16),
        new THREE.MeshStandardMaterial({ color: "#f0c14a", metalness: 0.6, roughness: 0.3 }),
      );
      object.add(mesh);
      return { object, hx: 0.3, hy: 0.2, hz: 0.3, breakable: false, sensor: true };
    }
    case "star": {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.35),
        new THREE.MeshStandardMaterial({ color: "#ffe27a", emissive: "#8a6a10", roughness: 0.35 }),
      );
      object.add(mesh);
      return { object, hx: 0.35, hy: 0.35, hz: 0.35, breakable: false, sensor: true };
    }
    default:
      return assertNever(kind);
  }
}
