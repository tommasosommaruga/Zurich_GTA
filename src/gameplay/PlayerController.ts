import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createHumanFigure, type AnimatedFigure } from "../assets/ModelLibrary";
import { PHYSICS } from "../config/zurichConfig";
import type { ControlState } from "../engine/Input";
import { PLAYER_FILTER } from "../physics/groups";

export interface PlayerTuning {
  walkSpeedMult: number;
  sprintSpeedMult: number;
  jumpMult: number;
  gravityMult: number;
}

const DEFAULT_TUNING: PlayerTuning = {
  walkSpeedMult: 1,
  sprintSpeedMult: 1,
  jumpMult: 1,
  gravityMult: 1,
};

export class PlayerController {
  readonly group = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly figure: AnimatedFigure;
  private verticalVelocity = 0;
  private grounded = false;
  private fallSpeed = 0;
  private punchTimer = 0;
  private placed: { x: number; y: number; z: number } | null = null;
  swimming = false;
  active = true;

  constructor(world: RAPIER.World, scene: THREE.Scene, x: number, y: number, z: number) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(PHYSICS.playerHalfHeight, PHYSICS.playerRadius)
        .setFriction(0.1)
        .setCollisionGroups(PLAYER_FILTER),
      this.body,
    );
    this.controller = world.createCharacterController(0.04);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableAutostep(PHYSICS.autostepHeight, 0.2, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.figure = createHumanFigure("player", 0);
    this.group.add(this.figure.group);
    this.group.position.set(x, y, z);
    scene.add(this.group);
  }

  position(): { x: number; y: number; z: number } {
    const translation = this.body.translation();
    return { x: translation.x, y: translation.y, z: translation.z };
  }

  place(x: number, y: number, z: number): void {
    this.verticalVelocity = 0;
    this.placed = { x, y, z };
    // translation() must update now. While driving, the body sits at y=-80, and the
    // fall check reads it before the next physics step would apply a kinematic move.
    this.body.setTranslation(this.placed, true);
    this.body.setNextKinematicTranslation(this.placed);
    this.group.position.set(x, y, z);
  }

  setActive(active: boolean): void {
    this.active = active;
    this.group.visible = active;
    this.collider.setCollisionGroups(active ? PLAYER_FILTER : 0);
    if (!active) {
      const translation = this.body.translation();
      this.body.setNextKinematicTranslation({ x: translation.x, y: -80, z: translation.z });
    }
  }

  triggerPunch(): void {
    this.punchTimer = 0.28;
  }

  consumeFallDamage(): number {
    if (!this.grounded || this.fallSpeed > -13) {
      if (this.grounded) this.fallSpeed = 0;
      return 0;
    }
    const damage = Math.round((-this.fallSpeed - 12) * 4);
    this.fallSpeed = 0;
    return damage;
  }

  update(
    dt: number,
    control: ControlState,
    yaw: number,
    waterY: number | null,
    tuning: PlayerTuning = DEFAULT_TUNING,
    sampleHeight?: (x: number, z: number) => number,
  ): void {
    if (!this.active) return;
    const translation = this.placed ?? this.body.translation();
    this.placed = null;
    const inWater = waterY !== null && translation.y < waterY + 0.35;
    this.swimming = inWater;
    const speed =
      control.sprint && !inWater
        ? PHYSICS.sprintSpeed * tuning.sprintSpeedMult
        : inWater
          ? PHYSICS.swimSpeed
          : PHYSICS.walkSpeed * tuning.walkSpeedMult;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    let wishX = sin * control.forward + cos * control.strafe;
    let wishZ = -cos * control.forward + sin * control.strafe;
    const length = Math.hypot(wishX, wishZ);
    if (length > 1) {
      wishX /= length;
      wishZ /= length;
    }
    if (inWater) {
      this.verticalVelocity *= 0.86;
      if (control.jump) this.verticalVelocity = 3.2;
      else if (control.sprint) this.verticalVelocity = -2.4;
      else this.verticalVelocity += (waterY - translation.y) * 2.5 * dt;
    } else {
      this.verticalVelocity -= PHYSICS.gravity * tuning.gravityMult * dt;
      if (this.grounded && control.jump) this.verticalVelocity = PHYSICS.jumpSpeed * tuning.jumpMult;
    }
    this.controller.computeColliderMovement(
      this.collider,
      { x: wishX * speed * dt, y: this.verticalVelocity * dt, z: wishZ * speed * dt },
      undefined,
      PLAYER_FILTER,
    );
    const movement = this.controller.computedMovement();
    const next = { x: translation.x + movement.x, y: translation.y + movement.y, z: translation.z + movement.z };
    let clampedToFloor = false;
    if (!inWater && sampleHeight) {
      const minY = sampleHeight(next.x, next.z) + PHYSICS.playerHalfHeight + PHYSICS.playerRadius + 0.02;
      if (next.y < minY) {
        next.y = minY;
        this.verticalVelocity = Math.max(0, this.verticalVelocity);
        clampedToFloor = true;
      }
    }
    this.body.setNextKinematicTranslation(next);
    this.grounded = (this.controller.computedGrounded() || clampedToFloor) && !inWater;
    if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = -1.2;
    if (!this.grounded) this.fallSpeed = Math.min(this.fallSpeed, this.verticalVelocity);
    this.group.position.set(next.x, next.y, next.z);
    if (length > 0.1) this.group.rotation.y = Math.atan2(wishX, wishZ);
    if (this.punchTimer > 0) this.punchTimer = Math.max(0, this.punchTimer - dt);
    const moveSpeed = length > 0.05 ? speed * Math.min(1, length) : 0;
    this.figure.animate(dt, moveSpeed, this.punchTimer / 0.28, inWater);
  }
}
