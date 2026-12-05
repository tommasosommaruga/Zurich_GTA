import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { PHYSICS } from "../config/zurichConfig";
import type { ControlState } from "../engine/Input";
import { PLAYER_FILTER } from "../physics/groups";

export class PlayerController {
  readonly group = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private verticalVelocity = 0;
  private grounded = false;
  private fallSpeed = 0;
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
    this.group.add(this.characterMesh());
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

  consumeFallDamage(): number {
    if (!this.grounded || this.fallSpeed > -13) {
      if (this.grounded) this.fallSpeed = 0;
      return 0;
    }
    const damage = Math.round((-this.fallSpeed - 12) * 4);
    this.fallSpeed = 0;
    return damage;
  }

  update(dt: number, control: ControlState, yaw: number, waterY: number | null): void {
    if (!this.active) return;
    const translation = this.placed ?? this.body.translation();
    this.placed = null;
    const inWater = waterY !== null && translation.y < waterY + 0.35;
    this.swimming = inWater;
    const speed = (control.sprint && !inWater ? PHYSICS.sprintSpeed : inWater ? PHYSICS.swimSpeed : PHYSICS.walkSpeed);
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
      this.verticalVelocity -= PHYSICS.gravity * dt;
      if (this.grounded && control.jump) this.verticalVelocity = PHYSICS.jumpSpeed;
    }
    this.controller.computeColliderMovement(
      this.collider,
      { x: wishX * speed * dt, y: this.verticalVelocity * dt, z: wishZ * speed * dt },
      undefined,
      PLAYER_FILTER,
    );
    const movement = this.controller.computedMovement();
    const mx = movement.x;
    const my = movement.y;
    const mz = movement.z;
    const next = { x: translation.x + mx, y: translation.y + my, z: translation.z + mz };
    this.body.setNextKinematicTranslation(next);
    this.grounded = this.controller.computedGrounded() && !inWater;
    if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = -1.2;
    if (!this.grounded) this.fallSpeed = Math.min(this.fallSpeed, this.verticalVelocity);
    this.group.position.set(next.x, next.y, next.z);
    if (length > 0.1) this.group.rotation.y = Math.atan2(wishX, wishZ);
    const bob = this.grounded ? Math.sin(performance.now() * 0.01) * Math.min(length, 1) * 0.06 : 0;
    this.group.position.y += bob;
  }

  private characterMesh(): THREE.Group {
    const root = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color: "#1f4b82", roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: "#e2b496", roughness: 0.65 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 4, 8), cloth);
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), skin);
    head.position.y = 0.62;
    root.add(torso, head);
    return root;
  }
}
