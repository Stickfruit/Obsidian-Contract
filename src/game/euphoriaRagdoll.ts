import * as THREE from 'three';
import type { AssassinRig, NpcHitZone, NpcRig } from './characterRig';

export type EuphoriaPhase =
  | 'stagger'
  | 'airborne_brace'
  | 'impact_writhe'
  | 'recovering'
  | 'limp';

export interface JointSpring {
  theta: number;
  omega: number;
  min: number;
  max: number;
}

export interface EuphoriaInitParams {
  worldVel: THREE.Vector3;
  impactDir?: THREE.Vector3;
  impactSpeed?: number;
  hitHeight?: number;
  characterYaw: number;
  pelvisY?: number;
  recoverIfAlive?: boolean;
  woundBias?: NpcHitZone | null;
  severedArm?: 'left' | 'right' | null;
  startAirborne?: boolean;
}

export interface EuphoriaWallCollisionResult {
  pen: number;
  nx: number;
  nz: number;
}

export interface EuphoriaState {
  phase: EuphoriaPhase;
  recoverIfAlive: boolean;
  recovered: boolean;
  pelvisY: number;
  pelvisOffsetX: number;
  vel: THREE.Vector3;
  pitch: number;
  roll: number;
  yawDelta: number;
  angVelX: number;
  angVelY: number;
  angVelZ: number;
  consciousness: number;
  muscleGain: number;
  age: number;
  groundSettleTime: number;
  recoveryProgress: number;
  stumblePhase: number;
  stumbleDir: number;
  seed: number;
  woundBias: NpcHitZone | null;
  severedArm: 'left' | 'right' | null;
  wallRecoilTimer: number;
  wallRecoilLocalFwd: number;
  wallRecoilLocalRight: number;
  // Articulated musculoskeletal springs
  spineX: JointSpring;
  spineY: JointSpring;
  spineZ: JointSpring;
  neckY: JointSpring;
  headX: JointSpring;
  headZ: JointSpring;
  lArmX: JointSpring;
  lArmZ: JointSpring;
  rArmX: JointSpring;
  rArmZ: JointSpring;
  lElbow: JointSpring;
  rElbow: JointSpring;
  lLegX: JointSpring;
  lLegZ: JointSpring;
  rLegX: JointSpring;
  rLegZ: JointSpring;
  lKnee: JointSpring;
  rKnee: JointSpring;
}

function makeJoint(theta: number, min: number, max: number, omega = 0): JointSpring {
  return { theta, omega, min, max };
}

function stepJointSpring(
  j: JointSpring,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
) {
  const accel = (target - j.theta) * stiffness - j.omega * damping;
  j.omega += accel * dt;
  j.theta += j.omega * dt;
  if (j.theta < j.min) {
    j.theta = j.min;
    if (j.omega < 0) j.omega *= -0.24;
  } else if (j.theta > j.max) {
    j.theta = j.max;
    if (j.omega > 0) j.omega *= -0.24;
  }
}

function computeLocalImpactAngles(
  impulseWorld: THREE.Vector3,
  characterYaw: number,
): { fwdDot: number; rightDot: number } {
  const lenSq = impulseWorld.x * impulseWorld.x + impulseWorld.z * impulseWorld.z;
  if (lenSq < 0.0001) {
    return { fwdDot: -1, rightDot: 0 };
  }
  const nx = impulseWorld.x / Math.sqrt(lenSq);
  const nz = impulseWorld.z / Math.sqrt(lenSq);
  const fwdX = Math.sin(characterYaw);
  const fwdZ = Math.cos(characterYaw);
  const rightX = Math.cos(characterYaw);
  const rightZ = -Math.sin(characterYaw);
  return {
    fwdDot: nx * fwdX + nz * fwdZ,
    rightDot: nx * rightX + nz * rightZ,
  };
}

/**
 * Creates a live Euphoria musculoskeletal + nervous-system ragdoll state.
 */
export function createEuphoriaState(params: EuphoriaInitParams): EuphoriaState {
  const seed = Math.random() > 0.5 ? 1 : -1;
  const vel = params.worldVel.clone();
  const impDir = params.impactDir
    ? params.impactDir.clone().setY(0)
    : vel.clone().setY(0);
  if (impDir.lengthSq() > 0.0001) {
    impDir.normalize();
  } else {
    impDir.set(-Math.sin(params.characterYaw), 0, -Math.cos(params.characterYaw));
  }

  const impactSpeed = params.impactSpeed ?? Math.max(1.5, Math.hypot(vel.x, vel.z));
  const hitH = params.hitHeight ?? 1.15;
  const comOffset = hitH - 0.94; // positive = upper body/head hit; negative = legs swept

  const { fwdDot, rightDot } = computeLocalImpactAngles(impDir, params.characterYaw);
  const startAirborne = Boolean(params.startAirborne || params.pelvisY !== undefined && params.pelvisY > 1.05 || vel.y > 1.2);
  const recoverIfAlive = Boolean(params.recoverIfAlive);
  const initialPhase: EuphoriaPhase = startAirborne
    ? 'airborne_brace'
    : recoverIfAlive && impactSpeed < 7.2
      ? 'stagger'
      : 'airborne_brace';

  // Torque from hit height & direction:
  // Upper-body hit pushes head/chest in fwdDot direction -> positive pitch if pushing forward (+Z), negative if backward (-Z).
  // Lower-leg sweep trips feet forward while torso pitches opposite!
  const pitchTorqueSign = comOffset >= -0.08 ? fwdDot : -fwdDot * 1.25;
  const torqueGain = THREE.MathUtils.clamp(impactSpeed * 0.85, 2.0, 9.5);
  const angVelX = pitchTorqueSign * torqueGain * (0.68 + Math.abs(comOffset) * 1.15);
  const angVelZ = -rightDot * torqueGain * 0.72 + seed * 0.85;
  const angVelY = rightDot * comOffset * torqueGain * 1.35 + seed * (Math.random() * 0.9);

  // Instantaneous whiplash on spine, neck & limbs at impact moment
  const whiplash = THREE.MathUtils.clamp(impactSpeed * 1.3, 1.5, 11.0);
  const neckWhiplash = hitH > 1.32 ? whiplash * 1.4 : whiplash * 0.75;

  const state: EuphoriaState = {
    phase: initialPhase,
    recoverIfAlive,
    recovered: false,
    pelvisY: params.pelvisY ?? 0.94,
    pelvisOffsetX: 0,
    vel,
    pitch: 0,
    roll: 0,
    yawDelta: 0,
    angVelX,
    angVelY,
    angVelZ,
    consciousness: recoverIfAlive ? 1.0 : hitH > 1.56 ? 0.22 : 0.78,
    muscleGain: recoverIfAlive ? 1.0 : hitH > 1.56 ? 0.28 : 0.72,
    age: 0,
    groundSettleTime: 0,
    recoveryProgress: 0,
    stumblePhase: 0,
    stumbleDir: fwdDot >= 0 ? 1 : -1,
    seed,
    woundBias: params.woundBias ?? null,
    severedArm: params.severedArm ?? null,
    wallRecoilTimer: 0,
    wallRecoilLocalFwd: 0,
    wallRecoilLocalRight: 0,
    spineX: makeJoint(0.04, -0.75, 0.95, -fwdDot * whiplash * 0.55),
    spineY: makeJoint(0, -0.75, 0.75, rightDot * whiplash * 0.45),
    spineZ: makeJoint(0, -0.58, 0.58, -rightDot * whiplash * 0.35),
    neckY: makeJoint(0, -0.95, 0.95, rightDot * neckWhiplash * 0.5),
    headX: makeJoint(0, -0.82, 0.88, -fwdDot * neckWhiplash * 0.7),
    headZ: makeJoint(0, -0.55, 0.55, -rightDot * neckWhiplash * 0.45),
    lArmX: makeJoint(-0.15, -2.75, 1.15, -whiplash * 0.45),
    lArmZ: makeJoint(0.14, -0.2, 2.2, whiplash * 0.42),
    rArmX: makeJoint(-0.15, -2.75, 1.15, -whiplash * 0.38),
    rArmZ: makeJoint(-0.14, -2.2, 0.2, -whiplash * 0.42),
    lElbow: makeJoint(-0.28, -2.25, -0.04, -whiplash * 0.3),
    rElbow: makeJoint(-0.28, -2.25, -0.04, -whiplash * 0.3),
    lLegX: makeJoint(0, -1.65, 1.15, comOffset < -0.08 ? fwdDot * whiplash * 0.8 : 0),
    lLegZ: makeJoint(0.06, -0.25, 0.85, 0),
    rLegX: makeJoint(0, -1.65, 1.15, comOffset < -0.08 ? fwdDot * whiplash * 0.7 : 0),
    rLegZ: makeJoint(-0.06, -0.85, 0.25, 0),
    lKnee: makeJoint(0.08, 0.02, 2.25, whiplash * 0.35),
    rKnee: makeJoint(0.08, 0.02, 2.25, whiplash * 0.28),
  };

  return state;
}

/**
 * Applies an external physical impulse & torque to an existing Euphoria body
 * (for example, hitting a fallen ragdoll with a car or another shot).
 */
export function applyEuphoriaImpulse(
  state: EuphoriaState,
  impulseWorldVel: THREE.Vector3,
  hitHeight = 0.45,
  characterYaw = 0,
) {
  state.vel.add(impulseWorldVel);
  const speed = impulseWorldVel.length();
  const { fwdDot, rightDot } = computeLocalImpactAngles(impulseWorldVel, characterYaw);
  const torque = THREE.MathUtils.clamp(speed * 0.65, 0.8, 7.5);
  state.angVelX += fwdDot * torque * (hitHeight > 0.5 ? 1 : -0.8);
  state.angVelZ += -rightDot * torque * 0.85;
  state.angVelY += (Math.random() - 0.5) * torque * 1.2;

  // Perturb musculoskeletal joints with physical shock
  state.spineX.omega += -fwdDot * torque * 0.9;
  state.headX.omega += -fwdDot * torque * 1.1;
  state.lArmX.omega -= torque * 0.65;
  state.rArmX.omega -= torque * 0.55;
  state.lKnee.omega += torque * 0.45;
  state.rKnee.omega += torque * 0.5;

  if (state.vel.y > 1.2 || state.pelvisY > 0.6) {
    state.phase = 'airborne_brace';
    state.groundSettleTime = 0;
    if (state.recoverIfAlive) {
      state.muscleGain = Math.max(state.muscleGain, 0.85);
    }
  } else if (state.phase === 'limp') {
    state.phase = 'impact_writhe';
    state.consciousness = Math.max(state.consciousness, 0.12);
    state.groundSettleTime = 0;
  }
}

export function applyEuphoriaWallImpact(
  state: EuphoriaState,
  nx: number,
  nz: number,
  impactSpeed: number,
  characterYaw: number,
) {
  // Wall normal (nx, nz) points OUT of the wall = the exact opposite direction of impact!
  const recoilDir = new THREE.Vector3(nx, 0, nz);
  if (recoilDir.lengthSq() > 0.0001) {
    recoilDir.normalize();
  }
  const { fwdDot, rightDot } = computeLocalImpactAngles(
    recoilDir,
    characterYaw + state.yawDelta,
  );
  const mag = THREE.MathUtils.clamp(impactSpeed * 0.85, 2.2, 12.5);

  // Trigger persistent CNS opposite-direction muscular shift
  state.wallRecoilTimer = 0.65;
  state.wallRecoilLocalFwd = fwdDot;
  state.wallRecoilLocalRight = rightDot;

  // Center-of-mass bounce & rotational whip away from wall contact point
  state.angVelX += fwdDot * mag * 0.72;
  state.angVelZ += -rightDot * mag * 0.88;
  state.angVelY += rightDot * mag * 0.95 + state.seed * 1.8;

  // Immediate muscular & spinal whiplash shifting opposite to point of impact:
  // If wall pushes +fwd (struck back), arch spine/head forward; if -fwd (struck chest/face), snap backward.
  // If wall pushes +right (struck left shoulder/ribs), bend right & throw arms right.
  state.spineX.omega += fwdDot * mag * 1.15;
  state.spineZ.omega += -rightDot * mag * 1.1;
  state.spineY.omega += rightDot * mag * 0.95;
  state.headX.omega += fwdDot * mag * 1.45;
  state.headZ.omega += -rightDot * mag * 1.05;
  state.neckY.omega += rightDot * mag * 1.1;

  // Arms whip toward the opposite side of the impact point to counter-balance & peel off the wall
  state.lArmX.omega += fwdDot * mag * 0.95 - mag * 0.4;
  state.rArmX.omega += fwdDot * mag * 0.95 - mag * 0.4;
  state.lArmZ.omega += rightDot * mag * 1.15;
  state.rArmZ.omega += rightDot * mag * 1.15;
  state.lElbow.omega -= mag * 0.55;
  state.rElbow.omega -= mag * 0.55;
  state.lLegX.omega += fwdDot * mag * 0.75;
  state.rLegX.omega += fwdDot * mag * 0.75;
  state.lLegZ.omega += rightDot * mag * 0.65;
  state.rLegZ.omega += rightDot * mag * 0.65;
  state.lKnee.omega += mag * 0.6;
  state.rKnee.omega += mag * 0.6;
}

/**
 * Steps the full real-time physics, musculoskeletal spring-damper solver,
 * and central nervous system reflex layers.
 */
export function stepEuphoriaSimulation(
  state: EuphoriaState,
  rawDt: number,
  worldPos: THREE.Vector3,
  characterYaw: number,
  getGroundY: (x: number, z: number, curY?: number) => number,
  resolveCollision: (
    pos: THREE.Vector3,
    radius: number,
  ) => number | EuphoriaWallCollisionResult,
  onWallImpact?: (
    worldPos: THREE.Vector3,
    nx: number,
    nz: number,
    impactSpeed: number,
  ) => void,
): boolean {
  const dtTotal = Math.min(0.05, Math.max(0.001, rawDt));
  const substeps = dtTotal > 0.02 ? 2 : 1;
  const dt = dtTotal / substeps;

  for (let s = 0; s < substeps; s++) {
    state.age += dt;
    state.wallRecoilTimer = Math.max(0, state.wallRecoilTimer - dt);
    const floorY = getGroundY(worldPos.x, worldPos.z, worldPos.y);
    const localPelvisWorldY = worldPos.y + state.pelvisY;
    const tiltMag = Math.hypot(state.pitch, state.roll);

    // Ground clearance shifts dynamically with posture:
    // upright (~0.92), kneeling/push-up (~0.52), sprawled (~0.22-0.27)
    const uprightRatio = THREE.MathUtils.clamp(Math.cos(tiltMag), 0, 1);
    const dynamicRestPelvisY =
      state.phase === 'recovering'
        ? THREE.MathUtils.lerp(0.24, 0.94, state.recoveryProgress)
        : THREE.MathUtils.lerp(0.23, 0.92, uprightRatio * uprightRatio);

    const relHeightAboveRest = localPelvisWorldY - (floorY + dynamicRestPelvisY);
    const isAirborne = relHeightAboveRest > 0.06;

    // ─── CNS Phase Transitions ────────────────────────────────────────────────
    if (state.phase === 'stagger') {
      const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
      if (isAirborne || state.vel.y > 1.2 || tiltMag > 0.68 || state.age > 1.35) {
        state.phase = 'airborne_brace';
      } else if (horizSpeed < 0.95 && tiltMag < 0.28 && state.age > 0.42) {
        state.phase = 'recovering';
        state.recoveryProgress = Math.max(state.recoveryProgress, 0.72);
      }
    } else if (state.phase === 'airborne_brace') {
      if (!isAirborne && Math.abs(state.vel.y) < 1.25 && tiltMag > 0.75) {
        state.phase = 'impact_writhe';
        state.groundSettleTime = 0;
      } else if (
        state.recoverIfAlive &&
        !isAirborne &&
        tiltMag <= 0.75 &&
        Math.hypot(state.vel.x, state.vel.z) < 1.2 &&
        state.age > 0.35
      ) {
        state.phase = 'recovering';
        state.recoveryProgress = 0.55;
      }
    } else if (state.phase === 'impact_writhe') {
      state.groundSettleTime += dt;
      const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
      const angSpeed = Math.hypot(state.angVelX, state.angVelZ);
      if (state.recoverIfAlive) {
        if (state.groundSettleTime > 0.48 && horizSpeed < 0.85 && angSpeed < 1.2) {
          state.phase = 'recovering';
          state.recoveryProgress = 0;
        }
      } else {
        state.consciousness = Math.max(0, state.consciousness - dt * 0.46);
        state.muscleGain = THREE.MathUtils.lerp(0.06, 0.62, state.consciousness);
        if (state.consciousness <= 0.02 && state.groundSettleTime > 1.65) {
          state.phase = 'limp';
        }
      }
    } else if (state.phase === 'recovering') {
      state.recoveryProgress = Math.min(1, state.recoveryProgress + dt * 0.78);
      state.consciousness = Math.min(1, state.consciousness + dt * 1.4);
      state.muscleGain = 1.0;
      if (state.recoveryProgress >= 1) {
        state.recovered = true;
        return true;
      }
    } else if (state.phase === 'limp') {
      state.consciousness = Math.max(0, state.consciousness - dt * 0.5);
      state.muscleGain = 0.05;
      if (isAirborne && state.vel.y > 1.4) {
        state.phase = 'airborne_brace';
      }
    }

    // ─── Rigid-Body Center-of-Mass Physics ────────────────────────────────────
    if (state.phase === 'stagger') {
      // Foot friction + upright postural righting reflex
      const damp = Math.exp(-3.4 * dt);
      state.vel.x *= damp;
      state.vel.z *= damp;
      state.pelvisY = THREE.MathUtils.damp(state.pelvisY, 0.88 - tiltMag * 0.16, 12, dt);
      state.pitch += state.angVelX * dt;
      state.roll += state.angVelZ * dt;
      state.yawDelta += state.angVelY * dt;
      // If tipping past threshold, gravity accelerates the fall!
      state.angVelX += Math.sin(state.pitch) * 14.5 * dt;
      state.angVelZ += Math.sin(state.roll) * 12.5 * dt;
      state.angVelX *= Math.exp(-3.1 * dt);
      state.angVelZ *= Math.exp(-3.1 * dt);
      state.angVelY *= Math.exp(-4.5 * dt);
    } else if (state.phase === 'recovering') {
      const p = state.recoveryProgress;
      const damp = Math.exp(-8.5 * dt);
      state.vel.x *= damp;
      state.vel.z *= damp;
      state.vel.y = 0;
      state.pelvisY = THREE.MathUtils.damp(state.pelvisY, dynamicRestPelvisY, 9, dt);
      const targetPitch = p < 0.45 ? 1.15 * (1 - p / 0.45) + 0.42 * (p / 0.45) : THREE.MathUtils.lerp(0.42, 0.02, (p - 0.45) / 0.55);
      state.pitch = THREE.MathUtils.damp(state.pitch, targetPitch, 7.5, dt);
      state.roll = THREE.MathUtils.damp(state.roll, 0, 7.5, dt);
      state.yawDelta = THREE.MathUtils.damp(state.yawDelta, 0, 4.5, dt);
      state.angVelX *= damp;
      state.angVelY *= damp;
      state.angVelZ *= damp;
    } else {
      // Free-fall + pavement contact + bounce + gravity tipping torque
      state.vel.y -= 21.0 * dt;
      worldPos.x += state.vel.x * dt;
      worldPos.z += state.vel.z * dt;
      state.pelvisY += state.vel.y * dt;

      // Wall impact deflection: reflect velocity off wall normal and shift body/muscles opposite to impact point
      const wallRes = resolveCollision(worldPos, 0.42);
      const wallPen = typeof wallRes === 'number' ? wallRes : wallRes.pen;
      if (wallPen > 0.015) {
        const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
        if (typeof wallRes !== 'number' && (Math.abs(wallRes.nx) > 0.001 || Math.abs(wallRes.nz) > 0.001)) {
          const nx = wallRes.nx;
          const nz = wallRes.nz;
          const vn = state.vel.x * nx + state.vel.z * nz;
          if (vn < -1.1) {
            const impactSpd = -vn;
            const restitution = 0.44;
            state.vel.x -= (1 + restitution) * vn * nx;
            state.vel.z -= (1 + restitution) * vn * nz;
            state.vel.x *= 0.84;
            state.vel.z *= 0.84;
            state.vel.y = Math.max(state.vel.y, Math.min(3.2, impactSpd * 0.24));
            applyEuphoriaWallImpact(state, nx, nz, impactSpd, characterYaw);
            onWallImpact?.(worldPos, nx, nz, impactSpd);
          }
        } else if (horizSpeed > 1.4) {
          state.vel.x *= -0.38;
          state.vel.z *= -0.38;
          state.angVelY += state.seed * 4.5;
          state.angVelX += (Math.random() - 0.5) * 3.8;
          state.spineX.omega -= 6.0;
          state.headX.omega -= 7.5;
        }
      }

      // Gravity torque when body isn't resting flat on ground yet
      if (tiltMag > 0.04 && tiltMag < Math.PI * 0.48) {
        const gravTorque = Math.sin(tiltMag) * 18.5;
        state.angVelX += (state.pitch / Math.max(0.05, tiltMag)) * gravTorque * dt;
        state.angVelZ += (state.roll / Math.max(0.05, tiltMag)) * gravTorque * dt;
      }

      state.pitch += state.angVelX * dt;
      state.roll += state.angVelZ * dt;
      state.yawDelta += state.angVelY * dt;

      // Clamp pitch/roll near flat ground rest when resting
      const newFloorY = getGroundY(worldPos.x, worldPos.z, worldPos.y);
      const minPelvisWorld = newFloorY + dynamicRestPelvisY;
      const curPelvisWorld = worldPos.y + state.pelvisY;

      if (curPelvisWorld <= minPelvisWorld) {
        const impactVelY = -state.vel.y;
        state.pelvisY = minPelvisWorld - worldPos.y;
        if (impactVelY > 2.2) {
          // Elastic pavement bounce + shock impulse into spine & limbs!
          state.vel.y = impactVelY * 0.22;
          state.vel.x *= 0.68;
          state.vel.z *= 0.68;
          state.angVelX *= 0.55;
          state.angVelZ *= 0.55;
          const shock = Math.min(9.5, impactVelY * 0.9);
          state.spineX.omega += (Math.random() - 0.5) * shock;
          state.headX.omega += (Math.random() - 0.5) * shock * 1.25;
          state.lElbow.omega -= shock * 0.7;
          state.rElbow.omega -= shock * 0.7;
          state.lKnee.omega += shock * 0.55;
          state.rKnee.omega += shock * 0.55;
        } else {
          state.vel.y = 0;
          // Pavement sliding friction
          const groundDamp = Math.exp(-7.2 * dt);
          state.vel.x *= groundDamp;
          state.vel.z *= groundDamp;
          state.angVelY *= groundDamp;

          // Pull body smoothly onto natural prone (+PI/2) or supine (-PI/2) plane
          const targetFlatPitch = state.pitch >= 0 ? Math.PI * 0.48 : -Math.PI * 0.48;
          state.angVelX += (targetFlatPitch - state.pitch) * 24 * dt - state.angVelX * 8.5 * dt;
          const rollRest = THREE.MathUtils.clamp(state.roll, -0.58, 0.58);
          state.angVelZ += (rollRest - state.roll) * 16 * dt - state.angVelZ * 7.5 * dt;
        }
      } else {
        // Air drag
        state.vel.x *= Math.exp(-0.45 * dt);
        state.vel.z *= Math.exp(-0.45 * dt);
        state.angVelX *= Math.exp(-0.7 * dt);
        state.angVelY *= Math.exp(-0.9 * dt);
        state.angVelZ *= Math.exp(-0.7 * dt);
      }

      // Limit maximum pitch & roll so mesh never sinks beneath pavement
      state.pitch = THREE.MathUtils.clamp(state.pitch, -1.62, 1.62);
      state.roll = THREE.MathUtils.clamp(state.roll, -1.35, 1.35);
    }

    // Move stagger horizontal velocity on ground
    if (state.phase === 'stagger' || state.phase === 'recovering') {
      worldPos.x += state.vel.x * dt;
      worldPos.z += state.vel.z * dt;
      resolveCollision(worldPos, 0.42);
      const curFloor = getGroundY(worldPos.x, worldPos.z, worldPos.y);
      worldPos.y = curFloor;
    }

    // ─── Central Nervous System Target Computation ────────────────────────────
    // Default neutral targets
    let tSpineX = 0.05;
    let tSpineY = 0;
    let tSpineZ = 0;
    let tNeckY = 0;
    let tHeadX = 0;
    let tHeadZ = 0;
    let tLArmX = -0.15;
    let tLArmZ = 0.32;
    let tRArmX = -0.15;
    let tRArmZ = -0.32;
    let tLElbow = -0.38;
    let tRElbow = -0.38;
    let tLLegX = 0.1;
    let tLLegZ = 0.16;
    let tRLegX = -0.1;
    let tRLegZ = -0.16;
    let tLKnee = 0.35;
    let tRKnee = 0.45;

    let kSpine = 24 * state.muscleGain + 4;
    let kArm = 28 * state.muscleGain + 3.5;
    let kLeg = 26 * state.muscleGain + 3.5;
    let dJoint = 5.4;

    if (state.phase === 'stagger') {
      // Dynamic balance recovery: fast protective stepping + arm windmilling!
      const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
      state.stumblePhase += dt * (8.5 + horizSpeed * 1.8);
      const stepOsc = Math.sin(state.stumblePhase);

      tSpineX = THREE.MathUtils.clamp(-state.pitch * 0.72, -0.55, 0.65);
      tSpineZ = THREE.MathUtils.clamp(-state.roll * 0.75, -0.45, 0.45);
      tSpineY = -state.roll * 0.4;
      tHeadX = THREE.MathUtils.clamp(-state.pitch * 0.45, -0.45, 0.45);

      const legReach = THREE.MathUtils.clamp(0.45 + horizSpeed * 0.12, 0.38, 1.05);
      tLLegX = stepOsc * legReach - state.pitch * 0.35;
      tRLegX = -stepOsc * legReach - state.pitch * 0.35;
      tLKnee = 0.42 + Math.max(0, -stepOsc) * 0.68;
      tRKnee = 0.42 + Math.max(0, stepOsc) * 0.68;
      tLLegZ = 0.16 + Math.max(0, state.roll) * 0.25;
      tRLegZ = -0.16 + Math.min(0, state.roll) * 0.25;

      // Counter-balance arms flail opposite to pelvis lean
      tLArmX = -0.95 - stepOsc * 0.75 - state.pitch * 0.6;
      tRArmX = -0.95 + stepOsc * 0.75 - state.pitch * 0.6;
      tLArmZ = 0.85 + Math.max(0, -state.roll) * 0.6;
      tRArmZ = -0.85 - Math.max(0, state.roll) * 0.6;
      tLElbow = -0.68;
      tRElbow = -0.68;

      kSpine = 52;
      kArm = 46;
      kLeg = 58;
      dJoint = 6.2;
    } else if (state.phase === 'airborne_brace') {
      // Self-preservation reflex: transform world gravity (0, -1, 0) into body-local frame!
      // pitch rotates +Y toward +Z, roll rotates +Y toward -X
      const downLocalX = Math.sin(state.roll);
      const downLocalZ = -Math.sin(state.pitch) * Math.cos(state.roll);

      // Arms reach toward incoming floor impact direction while elbows cushion
      const reachForward = downLocalZ >= 0 ? -1.45 - downLocalZ * 0.65 : -0.45 - downLocalZ * 0.5;
      tLArmX = THREE.MathUtils.clamp(reachForward, -2.35, 0.55);
      tRArmX = THREE.MathUtils.clamp(reachForward * 0.92, -2.35, 0.55);
      tLArmZ = THREE.MathUtils.clamp(0.65 + Math.max(0, -downLocalX) * 0.7, 0.2, 1.55);
      tRArmZ = THREE.MathUtils.clamp(-0.65 - Math.max(0, downLocalX) * 0.7, -1.55, -0.2);
      tLElbow = -0.92;
      tRElbow = -0.86;

      // Protect the skull: tuck chin opposite to incoming floor side
      tHeadX = THREE.MathUtils.clamp(state.pitch > 0 ? -0.48 : 0.45, -0.65, 0.65);
      tNeckY = -state.roll * 0.35;
      tSpineX = state.pitch > 0 ? 0.22 : -0.25;

      // Airborne leg flail if high, or brace knees if near ground
      if (relHeightAboveRest > 1.1) {
        const bicycle = Math.sin(state.age * 11.5);
        tLLegX = bicycle * 0.62 - 0.22;
        tRLegX = -bicycle * 0.62 - 0.22;
        tLKnee = 0.68 + Math.max(0, bicycle) * 0.55;
        tRKnee = 0.68 + Math.max(0, -bicycle) * 0.55;
      } else {
        tLLegX = -0.38;
        tRLegX = -0.22;
        tLKnee = 0.78;
        tRKnee = 0.92;
      }

      kSpine = 34 * Math.max(0.35, state.muscleGain);
      kArm = 48 * Math.max(0.4, state.muscleGain);
      kLeg = 32 * Math.max(0.35, state.muscleGain);
      dJoint = 5.0;
    } else if (state.phase === 'impact_writhe') {
      // Weakening post-impact CNS reflexes + somatic wound grabbing
      const writhe = Math.sin(state.age * 7.2 + state.seed);
      const writhe2 = Math.cos(state.age * 5.4 - state.seed);
      const c = state.consciousness;

      tSpineX = (state.woundBias === 'neck' || state.woundBias === 'torso' ? 0.22 : -0.1) * c;
      tSpineY = writhe * 0.22 * c + state.seed * 0.16;
      tHeadX = (state.pitch > 0 ? -0.22 : 0.32) + writhe2 * 0.14 * c;
      tNeckY = state.seed * 0.45 + writhe * 0.2 * c;

      // Somatic pain localization: intact hand(s) weakly draw toward wound site while dying!
      if (state.woundBias === 'neck' && c > 0.15) {
        tLArmX = -1.48;
        tLArmZ = -0.24;
        tLElbow = -1.78;
        tRArmX = -1.42;
        tRArmZ = 0.24;
        tRElbow = -1.72;
      } else if (state.woundBias === 'torso' && c > 0.15) {
        tLArmX = -1.02;
        tLArmZ = -0.28;
        tLElbow = -1.52;
        tRArmX = -0.95;
        tRArmZ = 0.28;
        tRElbow = -1.46;
      } else if (state.woundBias === 'leftArm' && c > 0.15) {
        tRArmX = -1.12;
        tRArmZ = 0.36;
        tRElbow = -1.58;
        tLArmX = -0.65;
        tLArmZ = 0.62;
        tLElbow = -0.78;
      } else if (state.woundBias === 'rightArm' && c > 0.15) {
        tLArmX = -1.12;
        tLArmZ = -0.36;
        tLElbow = -1.58;
        tRArmX = -0.65;
        tRArmZ = -0.62;
        tRElbow = -0.78;
      } else {
        tLArmX = -0.88 + writhe * 0.24 * c;
        tRArmX = -0.64 - writhe * 0.2 * c;
        tLArmZ = 0.72 + state.seed * 0.18;
        tRArmZ = -0.78 - state.seed * 0.14;
        tLElbow = -0.72 - Math.abs(writhe) * 0.35 * c;
        tRElbow = -0.64 - Math.abs(writhe2) * 0.35 * c;
      }

      tLLegX = 0.18 + writhe * 0.18 * c;
      tRLegX = -0.14 - writhe2 * 0.18 * c;
      tLLegZ = 0.22;
      tRLegZ = -0.26;
      tLKnee = 0.45 + Math.max(0, writhe) * 0.42 * c;
      tRKnee = 0.62 + Math.max(0, writhe2) * 0.38 * c;

      kSpine = 18 * Math.max(0.18, c);
      kArm = 26 * Math.max(0.18, c);
      kLeg = 20 * Math.max(0.16, c);
      dJoint = 6.5;
    } else if (state.phase === 'recovering') {
      // Dynamic push-up & stand recovery powered by muscular actuators
      const p = state.recoveryProgress;
      if (p < 0.45) {
        const q = p / 0.45;
        tSpineX = 0.28 * q;
        tHeadX = -0.28;
        tLArmX = THREE.MathUtils.lerp(-0.9, -1.05, q);
        tRArmX = THREE.MathUtils.lerp(-0.9, -1.05, q);
        tLArmZ = 0.22;
        tRArmZ = -0.22;
        tLElbow = THREE.MathUtils.lerp(-0.55, -0.95, q);
        tRElbow = THREE.MathUtils.lerp(-0.55, -0.95, q);
        tLLegX = THREE.MathUtils.lerp(0.12, -0.88, q);
        tRLegX = THREE.MathUtils.lerp(-0.1, 0.22, q);
        tLKnee = THREE.MathUtils.lerp(0.55, 1.35, q);
        tRKnee = 0.78;
      } else {
        const q = (p - 0.45) / 0.55;
        tSpineX = THREE.MathUtils.lerp(0.28, 0.03, q);
        tHeadX = THREE.MathUtils.lerp(-0.24, 0, q);
        tLArmX = THREE.MathUtils.lerp(-1.05, -0.1, q);
        tRArmX = THREE.MathUtils.lerp(-1.05, -0.1, q);
        tLArmZ = THREE.MathUtils.lerp(0.22, 0.04, q);
        tRArmZ = THREE.MathUtils.lerp(-0.22, -0.04, q);
        tLElbow = THREE.MathUtils.lerp(-0.95, -0.18, q);
        tRElbow = THREE.MathUtils.lerp(-0.95, -0.18, q);
        tLLegX = THREE.MathUtils.lerp(-0.88, 0, q);
        tRLegX = THREE.MathUtils.lerp(0.22, 0, q);
        tLKnee = THREE.MathUtils.lerp(1.35, 0.08, q);
        tRKnee = THREE.MathUtils.lerp(0.78, 0.08, q);
      }
      kSpine = 52;
      kArm = 56;
      kLeg = 58;
      dJoint = 8.0;
    } else {
      // 'limp' passive settling
      tSpineX = 0;
      tSpineY = state.seed * 0.14;
      tHeadX = state.pitch > 0 ? 0.16 : 0.24;
      tNeckY = state.seed * 0.42;
      tLArmX = -0.68;
      tRArmX = -0.46;
      tLArmZ = 0.78;
      tRArmZ = -0.82;
      tLElbow = -0.45;
      tRElbow = -0.58;
      tLLegX = 0.16;
      tRLegX = -0.14;
      tLLegZ = 0.22;
      tRLegZ = -0.24;
      tLKnee = 0.38;
      tRKnee = 0.56;
      kSpine = 5.5;
      kArm = 5.5;
      kLeg = 5.5;
      dJoint = 9.0;
    }

    // Opposite-direction CNS muscular shift right after hitting a wall
    if (state.wallRecoilTimer > 0) {
      const rFactor = Math.min(1, state.wallRecoilTimer / 0.45) * Math.max(0.45, state.muscleGain);
      const rFwd = state.wallRecoilLocalFwd;
      const rRight = state.wallRecoilLocalRight;
      tSpineX = THREE.MathUtils.clamp(tSpineX + rFwd * 0.62 * rFactor, -0.75, 0.92);
      tSpineZ = THREE.MathUtils.clamp(tSpineZ - rRight * 0.55 * rFactor, -0.58, 0.58);
      tSpineY = THREE.MathUtils.clamp(tSpineY + rRight * 0.52 * rFactor, -0.72, 0.72);
      tHeadX = THREE.MathUtils.clamp(tHeadX + rFwd * 0.68 * rFactor, -0.8, 0.85);
      tHeadZ = THREE.MathUtils.clamp(tHeadZ - rRight * 0.46 * rFactor, -0.55, 0.55);
      tNeckY = THREE.MathUtils.clamp(tNeckY + rRight * 0.58 * rFactor, -0.92, 0.92);
      tLArmX = THREE.MathUtils.clamp(tLArmX - 0.45 * rFactor + rFwd * 0.48 * rFactor, -2.5, 1.1);
      tRArmX = THREE.MathUtils.clamp(tRArmX - 0.45 * rFactor + rFwd * 0.48 * rFactor, -2.5, 1.1);
      tLArmZ = THREE.MathUtils.clamp(tLArmZ + rRight * 0.85 * rFactor, -0.2, 2.0);
      tRArmZ = THREE.MathUtils.clamp(tRArmZ + rRight * 0.85 * rFactor, -2.0, 0.2);
      tLKnee = THREE.MathUtils.clamp(tLKnee + 0.52 * rFactor, 0.05, 2.15);
      tRKnee = THREE.MathUtils.clamp(tRKnee + 0.52 * rFactor, 0.05, 2.15);
      kSpine = Math.max(kSpine, 48 * rFactor);
      kArm = Math.max(kArm, 44 * rFactor);
    }

    // Integrate all 18 musculoskeletal springs
    stepJointSpring(state.spineX, tSpineX, kSpine, dJoint, dt);
    stepJointSpring(state.spineY, tSpineY, kSpine, dJoint, dt);
    stepJointSpring(state.spineZ, tSpineZ, kSpine, dJoint, dt);
    stepJointSpring(state.neckY, tNeckY, kSpine * 1.1, dJoint, dt);
    stepJointSpring(state.headX, tHeadX, kSpine * 1.15, dJoint, dt);
    stepJointSpring(state.headZ, tHeadZ, kSpine * 1.1, dJoint, dt);
    stepJointSpring(state.lArmX, tLArmX, kArm, dJoint, dt);
    stepJointSpring(state.lArmZ, tLArmZ, kArm, dJoint, dt);
    stepJointSpring(state.rArmX, tRArmX, kArm, dJoint, dt);
    stepJointSpring(state.rArmZ, tRArmZ, kArm, dJoint, dt);
    stepJointSpring(state.lElbow, tLElbow, kArm * 1.15, dJoint, dt);
    stepJointSpring(state.rElbow, tRElbow, kArm * 1.15, dJoint, dt);
    stepJointSpring(state.lLegX, tLLegX, kLeg, dJoint, dt);
    stepJointSpring(state.lLegZ, tLLegZ, kLeg, dJoint, dt);
    stepJointSpring(state.rLegX, tRLegX, kLeg, dJoint, dt);
    stepJointSpring(state.rLegZ, tRLegZ, kLeg, dJoint, dt);
    stepJointSpring(state.lKnee, tLKnee, kLeg * 1.15, dJoint, dt);
    stepJointSpring(state.rKnee, tRKnee, kLeg * 1.15, dJoint, dt);
  }

  return state.recovered;
}

/**
 * Applies the live Euphoria simulation state onto an NPC rig's multi-bone hierarchy.
 */
export function applyEuphoriaToNpcRig(
  rig: NpcRig,
  state: EuphoriaState,
  severedArm?: 'left' | 'right' | null,
) {
  rig.bodyPivot.position.set(0, state.pelvisY, 0);
  rig.bodyPivot.rotation.set(state.pitch, state.yawDelta, state.roll);
  rig.spinePivot.rotation.set(state.spineX.theta, state.spineY.theta, state.spineZ.theta);
  rig.neckPivot.rotation.set(0, state.neckY.theta, 0);
  rig.head.rotation.set(state.headX.theta, 0, state.headZ.theta);

  if (severedArm !== 'left') {
    rig.leftArm.rotation.set(state.lArmX.theta, 0, state.lArmZ.theta);
    rig.leftForearm.rotation.set(state.lElbow.theta, 0, 0);
  } else {
    rig.leftArm.rotation.set(state.lArmX.theta * 0.45, 0, state.lArmZ.theta * 0.45);
  }

  if (severedArm !== 'right') {
    rig.rightArm.rotation.set(state.rArmX.theta, 0, state.rArmZ.theta);
    rig.rightForearm.rotation.set(state.rElbow.theta, 0, 0);
  } else {
    rig.rightArm.rotation.set(state.rArmX.theta * 0.45, 0, state.rArmZ.theta * 0.45);
  }

  rig.leftLeg.rotation.set(state.lLegX.theta, 0, state.lLegZ.theta);
  rig.rightLeg.rotation.set(state.rLegX.theta, 0, state.rLegZ.theta);
  rig.leftKnee.rotation.x = state.lKnee.theta;
  rig.rightKnee.rotation.x = state.rKnee.theta;
  rig.leftAnkle.rotation.x = state.lKnee.theta * 0.25;
  rig.rightAnkle.rotation.x = state.rKnee.theta * 0.25;
}

/**
 * Applies the live Euphoria simulation state onto the player AssassinRig's multi-bone hierarchy.
 */
export function applyEuphoriaToAssassinRig(rig: AssassinRig, state: EuphoriaState) {
  rig.pelvis.position.set(0, state.pelvisY, 0);
  rig.pelvis.rotation.set(state.pitch, state.yawDelta, state.roll);
  rig.waistPivot.rotation.set(state.spineX.theta * 0.45, state.spineY.theta * 0.65, state.spineZ.theta * 0.5);
  rig.torsoPivot.rotation.set(state.spineX.theta * 0.55, state.spineY.theta * 0.35, state.spineZ.theta * 0.5);
  rig.neckPivot.rotation.set(0, state.neckY.theta, 0);
  rig.headPivot.rotation.set(state.headX.theta, 0, state.headZ.theta);

  rig.limbs.leftArm.pivot.rotation.set(state.lArmX.theta, 0, state.lArmZ.theta);
  rig.limbs.rightArm.pivot.rotation.set(state.rArmX.theta, 0, state.rArmZ.theta);
  rig.limbs.leftArm.lowerPivot.rotation.x = state.lElbow.theta;
  rig.limbs.rightArm.lowerPivot.rotation.x = state.rElbow.theta;

  rig.limbs.leftLeg.pivot.rotation.set(state.lLegX.theta, 0, state.lLegZ.theta);
  rig.limbs.rightLeg.pivot.rotation.set(state.rLegX.theta, 0, state.rLegZ.theta);
  rig.limbs.leftLeg.lowerPivot.rotation.x = state.lKnee.theta;
  rig.limbs.rightLeg.lowerPivot.rotation.x = state.rKnee.theta;
}
