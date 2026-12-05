import { WEAPON_CATALOG } from "./catalog";
import type { WeaponId } from "./types";

/** Circular weapon wheel with a selection ring around the hovered slot. */
export class WeaponWheel {
  private readonly root: HTMLElement;
  private readonly ring: HTMLElement;
  private readonly slots: HTMLElement[] = [];
  private open = false;
  private hoverIndex = 0;
  private angle = -Math.PI / 2;
  private current: WeaponId = "fists";

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "weapon-wheel";
    this.root.innerHTML = `<div class="ww-ring"></div><div class="ww-slots"></div>`;
    parent.appendChild(this.root);
    const ring = this.root.querySelector(".ww-ring");
    const slotsRoot = this.root.querySelector(".ww-slots");
    if (!(ring instanceof HTMLElement) || !(slotsRoot instanceof HTMLElement)) {
      throw new Error("Weapon wheel DOM missing");
    }
    this.ring = ring;
    const n = WEAPON_CATALOG.length;
    for (let i = 0; i < n; i += 1) {
      const weapon = WEAPON_CATALOG[i]!;
      const slot = document.createElement("div");
      slot.className = "ww-slot";
      slot.textContent = weapon.label;
      const theta = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const radius = 118;
      slot.style.left = `calc(50% + ${Math.cos(theta) * radius}px)`;
      slot.style.top = `calc(50% + ${Math.sin(theta) * radius}px)`;
      slotsRoot.appendChild(slot);
      this.slots.push(slot);
    }
    this.setOpen(false);
    this.paint();
  }

  setCurrent(id: WeaponId): void {
    this.current = id;
    const index = WEAPON_CATALOG.findIndex((weapon) => weapon.id === id);
    if (index >= 0) {
      this.hoverIndex = index;
      this.angle = -Math.PI / 2 + (index / WEAPON_CATALOG.length) * Math.PI * 2;
    }
    this.paint();
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.root.style.display = open ? "block" : "none";
  }

  isOpen(): boolean {
    return this.open;
  }

  /** Steer the wheel with mouse deltas while Tab is held. */
  steer(lookDx: number, lookDy: number): void {
    if (!this.open) return;
    this.angle += lookDx * 0.012 - lookDy * 0.012;
    const n = WEAPON_CATALOG.length;
    const twoPi = Math.PI * 2;
    let normalized = ((this.angle + Math.PI / 2) % twoPi + twoPi) % twoPi;
    this.hoverIndex = Math.round((normalized / twoPi) * n) % n;
    this.paint();
  }

  hoveredId(): WeaponId {
    return WEAPON_CATALOG[this.hoverIndex]?.id ?? this.current;
  }

  private paint(): void {
    const n = WEAPON_CATALOG.length;
    const theta = -Math.PI / 2 + (this.hoverIndex / n) * Math.PI * 2;
    const radius = 118;
    this.ring.style.left = `calc(50% + ${Math.cos(theta) * radius}px)`;
    this.ring.style.top = `calc(50% + ${Math.sin(theta) * radius}px)`;
    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      if (!slot) continue;
      slot.classList.toggle("active", i === this.hoverIndex);
    }
  }
}
