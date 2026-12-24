import * as THREE from "three";
import type { ControlState } from "./Input";

export interface XRVehiclePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  kind: string;
}

export interface XRRigSource {
  /** Player feet position while on foot; null while riding or before start. */
  foot(): { x: number; y: number; z: number } | null;
  /** Pose of the occupied vehicle (seated rig placement), or null on foot. */
  vehicle(): XRVehiclePose | null;
  /** Show/hide the on-foot avatar while the headset is the player's eyes. */
  setAvatarVisible(visible: boolean): void;
}

export interface XRHooks {
  /** Immersive session began — start the simulation and wake audio. */
  onSessionStart(): void;
  /** Session ended — restore the desktop camera and avatar. */
  onSessionEnd(): void;
  /** Headset orientation in game yaw/pitch radians (movement & aiming follow it). */
  onHeadOrientation(yaw: number, pitch: number): void;
}

const SNAP_ANGLE = Math.PI / 6;
const STICK_DEADZONE = 0.15;
const SNAP_TRIGGER = 0.7;
const SNAP_RELEASE = 0.35;
const TRIGGER_THRESHOLD = 0.35;

/** Rig Y offset under the vehicle body origin, per kind (eyes ≈ seated height). */
const RIG_OFFSETS: Record<string, number> = {
  car: -1.05,
  police: -1.05,
  bus: -1.6,
};
const DEFAULT_RIG_OFFSET = -1.0;

/**
 * WebXR glue for Meta Quest (and any immersive-vr runtime).
 *
 * The camera lives inside a "player rig" group: the headset pose orients the
 * eyes, the rig carries locomotion. Controller input is folded into the same
 * ControlState the keyboard produces, so physics, vehicles and weapons all
 * keep working unchanged.
 */
export class XRManager {
  private readonly rig = new THREE.Group();
  private session: XRSession | null = null;
  private rigSource: XRRigSource | null = null;
  private snapYaw = 0;
  private snapReady = true;
  private prevMode: "foot" | "vehicle" = "foot";
  private readonly prevButtons: Record<"left" | "right", boolean[]> = {
    left: [],
    right: [],
  };
  private readonly button: HTMLButtonElement;
  private readonly headDir = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly hooks: XRHooks,
  ) {
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType("local-floor");
    this.rig.name = "xr-player-rig";

    this.button = document.createElement("button");
    this.button.textContent = "Enter VR";
    this.button.style.cssText =
      "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);" +
      "padding:12px 26px;border:1px solid #4a4a4a;border-radius:8px;" +
      "background:#141414;color:#fff;font:600 15px/1 system-ui;cursor:pointer;z-index:60;" +
      "display:none;";
    this.button.addEventListener("click", () => void this.toggleSession());
    document.body.appendChild(this.button);

    this.renderer.xr.addEventListener("sessionstart", () => this.handleSessionStart());
    this.renderer.xr.addEventListener("sessionend", () => this.handleSessionEnd());
    void this.detectSupport();
  }

  isPresenting(): boolean {
    return this.renderer.xr.isPresenting;
  }

  bindRigSource(source: XRRigSource): void {
    this.rigSource = source;
  }

  /** Fold Quest controller state into the frame's ControlState. */
  applyXRControl(control: ControlState): void {
    if (!this.isPresenting()) return;
    const session = this.renderer.xr.getSession();
    if (!session) return;

    const vehicle = this.rigSource?.vehicle() ?? null;
    const inPlane = vehicle?.kind === "plane";

    let moveX = 0;
    let moveY = 0;
    let sprint = false;
    let fire = false;
    let altFire = false;
    let enter = false;
    let action = false;
    let jump = false;
    let punch = false;
    let horn = false;
    let gear = false;
    let rightStickX = 0;
    let rightStickY = 0;

    for (const source of session.inputSources) {
      const gamepad = source.gamepad;
      if (!gamepad) continue;
      const hand = source.handedness === "left" ? "left" : "right";
      const buttons = gamepad.buttons;
      const axes = gamepad.axes;
      const prev = this.prevButtons[hand];
      const held = (index: number): boolean => buttons[index]?.pressed === true;
      const pressed = (index: number): boolean => {
        const now = held(index);
        const was = prev[index] === true;
        prev[index] = now;
        return now && !was;
      };

      const stickX = axes[0] ?? 0;
      const stickY = axes[1] ?? 0;

      if (hand === "left") {
        const magnitude = Math.hypot(stickX, stickY);
        if (magnitude > STICK_DEADZONE) {
          const scaled = Math.min(1, (magnitude - STICK_DEADZONE) / (1 - STICK_DEADZONE));
          moveX = (stickX / magnitude) * scaled;
          moveY = (-stickY / magnitude) * scaled;
        }
        sprint = magnitude > 0.9;
        if (pressed(0)) altFire = true; // left trigger
        if (pressed(3)) action = true; // X — interact / bus doors
        jump = held(4); // Y — jump (held)
        if (pressed(1)) horn = true; // left squeeze
      } else {
        if (inPlane) {
          // Plane: right stick pitches & banks instead of snap-turning.
          rightStickX = stickX;
          rightStickY = stickY;
        } else if (this.snapReady && Math.abs(stickX) > SNAP_TRIGGER) {
          this.snapYaw += stickX > 0 ? -SNAP_ANGLE : SNAP_ANGLE;
          this.snapReady = false;
        } else if (Math.abs(stickX) < SNAP_RELEASE) {
          this.snapReady = true;
        }
        if ((buttons[0]?.value ?? 0) > TRIGGER_THRESHOLD) fire = true; // right trigger
        if (pressed(3)) enter = true; // A — enter / exit vehicle
        if (pressed(4)) punch = true; // B — punch
        if (pressed(1)) gear = true; // right squeeze — gear (plane)
      }
    }

    control.forward = moveY;
    control.strafe = moveX;
    control.sprint = sprint;
    control.jump = jump;
    control.fire = fire;
    control.altFire = altFire;
    control.enter = enter;
    control.action = action;
    control.punch = punch;
    control.horn = horn;
    control.gear = gear;
    control.lookDx = 0;
    control.lookDy = 0;
    control.wheel = 0;
    control.pointerLocked = false;
    if (inPlane) {
      // Stick forward = nose down, stick right = bank right.
      control.pitch = rightStickY;
      control.roll = rightStickX;
    }

    // Headset orientation drives walking direction and weapon aim.
    this.camera.getWorldDirection(this.headDir);
    const yaw = Math.atan2(this.headDir.x, -this.headDir.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(this.headDir.y, -1, 1));
    this.hooks.onHeadOrientation(yaw, pitch);
  }

  /** Place the rig at the player (feet) or the occupied vehicle, every frame. */
  updateRig(): void {
    const source = this.rigSource;
    if (!source) return;
    const vehicle = source.vehicle();
    if (vehicle) {
      if (this.prevMode !== "vehicle") {
        this.prevMode = "vehicle";
        this.snapYaw = 0;
      }
      const offset = RIG_OFFSETS[vehicle.kind] ?? DEFAULT_RIG_OFFSET;
      this.rig.position.set(vehicle.x, vehicle.y + offset, vehicle.z);
      this.rig.rotation.set(0, -vehicle.heading + this.snapYaw, 0);
      source.setAvatarVisible(false);
    } else {
      if (this.prevMode !== "foot") {
        this.prevMode = "foot";
        this.snapYaw = 0;
      }
      const foot = source.foot();
      if (foot) this.rig.position.set(foot.x, foot.y, foot.z);
      this.rig.rotation.set(0, this.snapYaw, 0);
      source.setAvatarVisible(false);
    }
  }

  private async toggleSession(): Promise<void> {
    if (this.session) {
      await this.session.end().catch(() => undefined);
      return;
    }
    if (!navigator.xr) return;
    try {
      const session = await navigator.xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking", "layers"],
      });
      this.session = session;
      session.addEventListener("end", () => {
        this.session = null;
      });
      await this.renderer.xr.setSession(session);
      this.button.textContent = "Exit VR";
    } catch (error) {
      console.error("[xr] immersive-vr session failed", error);
      this.button.textContent = "VR unavailable — see console";
    }
  }

  private handleSessionStart(): void {
    this.scene.add(this.rig);
    this.rig.add(this.camera);
    this.snapYaw = 0;
    this.prevMode = "foot";
    this.hooks.onSessionStart();
    this.updateRig();
  }

  private handleSessionEnd(): void {
    this.camera.removeFromParent();
    this.rig.removeFromParent();
    this.hooks.onSessionEnd();
    this.button.textContent = "Enter VR";
  }

  private async detectSupport(): Promise<void> {
    if (!navigator.xr) return;
    try {
      const supported = await navigator.xr.isSessionSupported("immersive-vr");
      this.button.style.display = supported ? "inline-block" : "none";
    } catch {
      this.button.style.display = "none";
    }
  }
}
