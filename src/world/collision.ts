export interface OrientedBox {
  hx: number;
  hy: number;
  hz: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export function axisBox(x: number, y: number, z: number, hx: number, hy: number, hz: number): OrientedBox {
  return { x, y, z, hx, hy, hz, qx: 0, qy: 0, qz: 0, qw: 1 };
}
