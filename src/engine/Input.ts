export interface ControlState {
  forward: number;
  strafe: number;
  jump: boolean;
  sprint: boolean;
  action: boolean;
  enter: boolean;
  punch: boolean;
  horn: boolean;
  gear: boolean;
  cameraToggle: boolean;
  helpToggle: boolean;
  settingsToggle: boolean;
  lookDx: number;
  lookDy: number;
  /** Arrow up is positive. Used by the plane. */
  pitch: number;
  /** Arrow right is positive. Used by the plane. */
  roll: number;
  wheel: number;
  pointerLocked: boolean;
}

export class Input {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private wheel = 0;
  pointerLocked = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (!this.held.has(event.code)) this.pressed.add(event.code);
      this.held.add(event.code);
      if (this.isGameKey(event.code)) event.preventDefault();
    });
    window.addEventListener("keyup", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      this.held.delete(event.code);
    });
    window.addEventListener("mousemove", (event) => {
      if (!this.pointerLocked) return;
      this.lookX += event.movementX;
      this.lookY += event.movementY;
    });
    window.addEventListener("wheel", (event) => {
      this.wheel += Math.sign(event.deltaY);
    }, { passive: true });
    window.addEventListener("mousedown", (event) => {
      if (event.button === 0 && this.pointerLocked) this.pressed.add("Mouse0");
    });
    document.addEventListener("pointerlockchange", () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });
    this.canvas.addEventListener("click", () => {
      if (!this.pointerLocked) void this.canvas.requestPointerLock();
    });
  }

  lock(): void {
    void this.canvas.requestPointerLock();
  }

  read(): ControlState {
    const axis = (negative: string, positive: string) =>
      (this.held.has(positive) ? 1 : 0) - (this.held.has(negative) ? 1 : 0);
    const state: ControlState = {
      forward: axis("KeyS", "KeyW"),
      strafe: axis("KeyA", "KeyD"),
      jump: this.held.has("Space"),
      sprint: this.held.has("ShiftLeft") || this.held.has("ShiftRight"),
      action: this.pressed.has("KeyE"),
      enter: this.pressed.has("KeyF"),
      punch: this.pressed.has("KeyQ") || this.pressed.has("Mouse0"),
      horn: this.pressed.has("KeyR"),
      gear: this.pressed.has("KeyG"),
      cameraToggle: this.pressed.has("KeyC"),
      helpToggle: this.pressed.has("KeyH"),
      settingsToggle: this.pressed.has("KeyP"),
      lookDx: this.lookX,
      lookDy: this.lookY,
      pitch: axis("ArrowDown", "ArrowUp"),
      roll: axis("ArrowLeft", "ArrowRight"),
      wheel: this.wheel,
      pointerLocked: this.pointerLocked,
    };
    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.wheel = 0;
    return state;
  }

  consume(code: string): boolean {
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  private isGameKey(code: string): boolean {
    return code.startsWith("Key") || code.startsWith("Arrow") || code === "Space";
  }
}
