import { queryTrackProjection } from './trackSystem';
import {
  AiPersonality,
  InputState,
  TrackDefinition,
  TrackProjection,
  VehicleCustomization,
  VehicleSpec,
  VehicleState,
} from './types';
import { getVehicleSpec } from './vehicles';

export interface PhysicsStepEvents {
  collidedBarrier: boolean;
  collidedCar: boolean;
  impactIntensity: number;
  completedLap: boolean;
  passedCheckpoint: boolean;
  finishedRace: boolean;
  bankedDriftPoints: number;
}

export function createVehicleState(config: {
  id: string;
  specId: string;
  name: string;
  isPlayer: boolean;
  customization?: VehicleCustomization;
  x: number;
  y: number;
  heading: number;
  totalLaps: number;
  aiSkill?: number;
  aiTargetOffset?: number;
  aiPersonality?: AiPersonality;
}): VehicleState {
  return {
    id: config.id,
    specId: config.specId,
    name: config.name,
    isPlayer: config.isPlayer,
    customization: config.customization,
    x: config.x,
    y: config.y,
    vx: 0,
    vy: 0,
    heading: config.heading,
    angularVelocity: 0,
    steerInput: 0,
    steerAngle: 0,
    throttleInput: 0,
    brakeInput: 0,
    handbrakeInput: false,
    speed: 0,
    absSpeed: 0,
    gear: 1,
    rpm: 1100,
    surface: 'asphalt',
    drift: {
      isDrifting: false,
      driftAngle: 0,
      currentComboScore: 0,
      comboMultiplier: 1,
      comboDuration: 0,
      totalDriftScore: 0,
      graceTimer: 0,
    },
    lap: 1,
    totalLaps: config.totalLaps,
    lastCheckpoint: 0,
    checkpointsClearedTotal: 0,
    trackProgress: 0,
    totalRaceProgress: 0,
    lapTimes: [],
    currentLapTime: 0,
    bestLapTime: null,
    finished: false,
    finishTime: null,
    eliminated: false,
    hitFlashTimer: 0,
    aiTargetOffset: config.aiTargetOffset ?? 0,
    aiSkill: config.aiSkill ?? 0.9,
    aiPersonality: config.aiPersonality ?? 'apex_precision',
    prevX: config.x,
    prevY: config.y,
    prevHeading: config.heading,
    renderX: config.x,
    renderY: config.y,
    renderHeading: config.heading,
  };
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function updateGearAndRpm(
  vehicle: VehicleState,
  spec: VehicleSpec
): { gear: number; rpm: number } {
  if (vehicle.speed < -12) {
    const revRatio = Math.min(1, Math.abs(vehicle.speed) / 240);
    return {
      gear: -1,
      rpm: Math.round(1400 + revRatio * 5600),
    };
  }

  if (vehicle.absSpeed < 8 && vehicle.throttleInput < 0.05) {
    return { gear: 0, rpm: 1100 };
  }

  const speedRatio = Math.max(0, Math.min(1.05, vehicle.speed / spec.stats.topSpeed));
  const gearThresholds = [0, 0.16, 0.33, 0.51, 0.69, 0.86, 1.1];
  let gear = 1;
  for (let g = 1; g <= 6; g++) {
    if (speedRatio >= gearThresholds[g - 1]) {
      gear = g;
    }
  }

  const low = gearThresholds[gear - 1];
  const high = gearThresholds[gear];
  const inGearFrac = Math.max(0, Math.min(1, (speedRatio - low) / Math.max(0.05, high - low)));
  const baseRpm = gear === 1 ? 1400 : 3600;
  const driftBoost = vehicle.drift.isDrifting ? 900 * vehicle.throttleInput : 0;
  const rpm = Math.min(8500, Math.round(baseRpm + inGearFrac * 4700 + driftBoost));

  return { gear, rpm };
}

export function stepVehiclePhysics(
  vehicle: VehicleState,
  input: Pick<InputState, 'up' | 'down' | 'left' | 'right' | 'handbrake'>,
  track: TrackDefinition,
  dt: number,
  canMove = true,
  steeringSensitivity = 1.0
): { projection: TrackProjection; events: PhysicsStepEvents } {
  vehicle.prevX = vehicle.x;
  vehicle.prevY = vehicle.y;
  vehicle.prevHeading = vehicle.heading;

  const spec = getVehicleSpec(vehicle.specId);
  const events: PhysicsStepEvents = {
    collidedBarrier: false,
    collidedCar: false,
    impactIntensity: 0,
    completedLap: false,
    passedCheckpoint: false,
    finishedRace: false,
    bankedDriftPoints: 0,
  };

  if (vehicle.hitFlashTimer > 0) {
    vehicle.hitFlashTimer = Math.max(0, vehicle.hitFlashTimer - dt);
  }

  const prevProjection = queryTrackProjection(track, vehicle.x, vehicle.y);
  vehicle.surface = prevProjection.surface;

  if (!canMove || vehicle.eliminated) {
    vehicle.throttleInput = input.up && !vehicle.eliminated ? 1 : 0;
    vehicle.rpm = input.up && !vehicle.eliminated ? 5800 : 1200;
    if (vehicle.eliminated) {
      vehicle.vx *= Math.max(0, 1 - 3 * dt);
      vehicle.vy *= Math.max(0, 1 - 3 * dt);
      vehicle.x += vehicle.vx * dt;
      vehicle.y += vehicle.vy * dt;
      vehicle.speed = Math.hypot(vehicle.vx, vehicle.vy);
      vehicle.absSpeed = vehicle.speed;
    }
    vehicle.renderX = vehicle.x;
    vehicle.renderY = vehicle.y;
    vehicle.renderHeading = vehicle.heading;
    return { projection: prevProjection, events };
  }

  const clampedSensitivity = Math.max(0.65, Math.min(1.4, steeringSensitivity));
  const rawSteer = ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * clampedSensitivity;
  vehicle.steerInput = rawSteer;

  // Progressive steering build-up when turning, and smooth rapid return-to-neutral when released
  const isReturningToCenter = rawSteer === 0 || Math.sign(rawSteer) !== Math.sign(vehicle.steerAngle);
  const steerResponseRate = isReturningToCenter ? 13.5 : 9.2 * clampedSensitivity;
  vehicle.steerAngle += (rawSteer - vehicle.steerAngle) * Math.min(1, steerResponseRate * dt);
  if (rawSteer === 0 && Math.abs(vehicle.steerAngle) < 0.008) {
    vehicle.steerAngle = 0;
  }

  const cosH = Math.cos(vehicle.heading);
  const sinH = Math.sin(vehicle.heading);
  let vLong = vehicle.vx * cosH + vehicle.vy * sinH;
  let vLat = -vehicle.vx * sinH + vehicle.vy * cosH;

  let accelForce = 0;
  vehicle.throttleInput = 0;
  vehicle.brakeInput = 0;
  vehicle.handbrakeInput = input.handbrake;

  const speedRatio = Math.max(0, vLong) / spec.stats.topSpeed;
  const torqueCurve = Math.max(0.15, 1.0 - Math.pow(speedRatio, 1.65));

  if (input.up && !input.down) {
    vehicle.throttleInput = 1;
    if (vLong < -15) {
      vehicle.brakeInput = 1;
      accelForce = spec.stats.braking * 1.15;
    } else {
      accelForce = spec.stats.acceleration * torqueCurve;
    }
  } else if (input.down && !input.up) {
    if (vLong > 22) {
      vehicle.brakeInput = 1;
      accelForce = -spec.stats.braking;
    } else {
      const maxReverseSpeed = 260;
      const revRatio = Math.abs(Math.min(0, vLong)) / maxReverseSpeed;
      const revCurve = Math.max(0.1, 1.0 - revRatio);
      accelForce = -spec.stats.acceleration * 0.65 * revCurve;
    }
  }

  if (input.handbrake && Math.abs(vLong) > 10) {
    accelForce -= Math.sign(vLong) * spec.stats.braking * 0.42;
  }

  // Dune Baja Raider has enhanced off-road grass retention
  const offRoadPenalty = spec.id === 'baja_raider' ? 1.45 : 2.45;
  const surfaceDrag =
    vehicle.surface === 'grass' ? offRoadPenalty : vehicle.surface === 'kerb' ? 0.55 : 0.42;
  vLong += accelForce * dt;
  vLong *= Math.max(0, 1 - surfaceDrag * dt);

  vLong = Math.max(-270, Math.min(spec.stats.topSpeed * 1.04, vLong));

  const totalSpeed = Math.hypot(vLong, vLat);
  const velocityAngle = totalSpeed > 15 ? Math.atan2(vehicle.vy, vehicle.vx) : vehicle.heading;
  const slipAngle = totalSpeed > 25 ? normalizeAngle(vehicle.heading - velocityAngle) : 0;

  const minDriftSpeed = 165;
  const wantsDriftEntry =
    input.handbrake && Math.abs(vehicle.steerAngle) > 0.25 && vLong > minDriftSpeed;
  const isActivelyHoldingSlide =
    input.handbrake || (Math.abs(vehicle.steerAngle) > 0.18 && Math.abs(slipAngle) > 0.18);
  const sustainingExistingDrift =
    vehicle.drift.isDrifting &&
    vLong > 140 &&
    isActivelyHoldingSlide &&
    Math.abs(vLat) > 45;

  const isDriftingNow = wantsDriftEntry || sustainingExistingDrift;

  if (wantsDriftEntry && !vehicle.drift.isDrifting) {
    vLat += -vehicle.steerAngle * Math.min(185, vLong * 0.34);
  }

  const moveFactor = Math.min(1, Math.abs(vLong) / 95);
  const highSpeedDamping = 1.0 - Math.min(0.42, (Math.max(0, vLong) / spec.stats.topSpeed) * 0.42);
  const reverseSign = vLong < -10 ? -1 : 1;
  const baseTurnRate = (spec.stats.handling * 0.34) * moveFactor * highSpeedDamping;

  const driftTurnBoost = isDriftingNow ? 1.18 + (spec.stats.driftControl - 7) * 0.05 : 1.0;
  const targetAngularVel = vehicle.steerAngle * baseTurnRate * driftTurnBoost * reverseSign;

  vehicle.angularVelocity += (targetAngularVel - vehicle.angularVelocity) * Math.min(1, 14 * dt);
  vehicle.heading = normalizeAngle(vehicle.heading + vehicle.angularVelocity * dt);

  const dTheta = vehicle.angularVelocity * dt;
  const newVLong = vLong * Math.cos(dTheta) + vLat * Math.sin(dTheta);
  const newVLat = -vLong * Math.sin(dTheta) + vLat * Math.cos(dTheta);
  vLong = newVLong;
  vLat = newVLat;

  // Wet asphalt slightly reduces lateral grip for longer, smoother slides
  const wetFactor = track.isWet ? 0.88 : 1.0;
  const normalLatGrip = (vehicle.surface === 'grass' ? 3.4 : 8.2) * wetFactor;
  const driftLatGrip = (1.75 + (spec.stats.driftControl / 10) * 0.55) * wetFactor;
  const activeLatGrip = isDriftingNow ? driftLatGrip : normalLatGrip;

  vLat *= Math.max(0, 1 - activeLatGrip * dt);

  const nCos = Math.cos(vehicle.heading);
  const nSin = Math.sin(vehicle.heading);
  vehicle.vx = vLong * nCos - vLat * nSin;
  vehicle.vy = vLong * nSin + vLat * nCos;

  vehicle.x += vehicle.vx * dt;
  vehicle.y += vehicle.vy * dt;
  vehicle.speed = vLong;
  vehicle.absSpeed = Math.hypot(vehicle.vx, vehicle.vy);

  const currentSlip =
    vehicle.absSpeed > 30
      ? normalizeAngle(vehicle.heading - Math.atan2(vehicle.vy, vehicle.vx))
      : 0;
  vehicle.drift.driftAngle = currentSlip;

  if (isDriftingNow && Math.abs(currentSlip) > 0.14 && vehicle.surface !== 'grass') {
    vehicle.drift.isDrifting = true;
    vehicle.drift.graceTimer = 0.45;
    vehicle.drift.comboDuration += dt;

    if (vehicle.drift.comboDuration > 5.5) vehicle.drift.comboMultiplier = 5;
    else if (vehicle.drift.comboDuration > 3.8) vehicle.drift.comboMultiplier = 4;
    else if (vehicle.drift.comboDuration > 2.2) vehicle.drift.comboMultiplier = 3;
    else if (vehicle.drift.comboDuration > 1.0) vehicle.drift.comboMultiplier = 2;
    else vehicle.drift.comboMultiplier = 1;

    const pointsPerSec =
      (vehicle.absSpeed * 0.45) * (Math.abs(currentSlip) * 2.4) * vehicle.drift.comboMultiplier;
    const added = pointsPerSec * dt;
    vehicle.drift.currentComboScore += added;
    vehicle.drift.totalDriftScore += added;
  } else {
    vehicle.drift.isDrifting = false;
    if (vehicle.drift.graceTimer > 0) {
      vehicle.drift.graceTimer = Math.max(0, vehicle.drift.graceTimer - dt);
    } else if (vehicle.drift.currentComboScore > 0) {
      events.bankedDriftPoints = Math.round(vehicle.drift.currentComboScore);
      vehicle.drift.currentComboScore = 0;
      vehicle.drift.comboDuration = 0;
      vehicle.drift.comboMultiplier = 1;
    }
  }

  // Track Boundary / Barrier Collision Resolution
  const newProj = queryTrackProjection(track, vehicle.x, vehicle.y, prevProjection.sampleIndex);
  vehicle.surface = newProj.surface;

  const maxAllowedLateral = newProj.barrierHalfWidth - 14;
  if (newProj.absLateralDist > maxAllowedLateral) {
    const sideSign = Math.sign(newProj.signedLateralDist) || 1;
    const penetration = newProj.absLateralDist - maxAllowedLateral;

    vehicle.x -= newProj.normal.x * sideSign * penetration;
    vehicle.y -= newProj.normal.y * sideSign * penetration;
    newProj.absLateralDist = maxAllowedLateral;
    newProj.signedLateralDist = sideSign * maxAllowedLateral;

    const vn = (vehicle.vx * newProj.normal.x + vehicle.vy * newProj.normal.y) * sideSign;
    if (vn > 0) {
      const restitution = 0.35;
      vehicle.vx -= newProj.normal.x * sideSign * vn * (1 + restitution);
      vehicle.vy -= newProj.normal.y * sideSign * vn * (1 + restitution);
      vehicle.vx *= 0.84;
      vehicle.vy *= 0.84;

      if (vn > 45) {
        events.collidedBarrier = true;
        events.impactIntensity = Math.min(1, vn / 320);
        vehicle.hitFlashTimer = 0.08;

        if (vn > 140 && vehicle.drift.currentComboScore > 0) {
          vehicle.drift.totalDriftScore = Math.max(
            0,
            vehicle.drift.totalDriftScore - vehicle.drift.currentComboScore
          );
          vehicle.drift.currentComboScore = 0;
          vehicle.drift.comboDuration = 0;
          vehicle.drift.comboMultiplier = 1;
          vehicle.drift.isDrifting = false;
        }
      }
    }

    vehicle.speed =
      vehicle.vx * Math.cos(vehicle.heading) + vehicle.vy * Math.sin(vehicle.heading);
    vehicle.absSpeed = Math.hypot(vehicle.vx, vehicle.vy);
  }

  const { gear, rpm } = updateGearAndRpm(vehicle, spec);
  vehicle.gear = gear;
  vehicle.rpm = rpm;

  if (!vehicle.finished) {
    vehicle.currentLapTime += dt;
  }

  const prevProg = vehicle.trackProgress;
  const currProg = newProj.normalizedProgress;
  const numCheckpoints = track.checkpoints.length;
  const currentCheckpointSector = Math.floor(currProg * numCheckpoints);

  if (
    currentCheckpointSector === (vehicle.lastCheckpoint + 1) % numCheckpoints &&
    currentCheckpointSector !== 0
  ) {
    vehicle.lastCheckpoint = currentCheckpointSector;
    vehicle.checkpointsClearedTotal += 1;
    events.passedCheckpoint = true;
  }

  if (prevProg > 0.82 && currProg < 0.18 && vehicle.lastCheckpoint >= numCheckpoints - 2) {
    events.completedLap = true;
    vehicle.lastCheckpoint = 0;
    vehicle.checkpointsClearedTotal += 1;
    vehicle.lapTimes.push(vehicle.currentLapTime);
    if (vehicle.bestLapTime === null || vehicle.currentLapTime < vehicle.bestLapTime) {
      vehicle.bestLapTime = vehicle.currentLapTime;
    }
    vehicle.currentLapTime = 0;

    if (vehicle.lap >= vehicle.totalLaps && vehicle.totalLaps > 0) {
      vehicle.finished = true;
      events.finishedRace = true;
    } else {
      vehicle.lap += 1;
    }
  }

  vehicle.trackProgress = currProg;
  vehicle.totalRaceProgress = (vehicle.lap - 1) + currProg;

  return { projection: newProj, events };
}

export function resolveCarToCarCollisions(vehicles: VehicleState[]): {
  playerHitIntensity: number;
} {
  let playerHitIntensity = 0;
  const collisionRadius = 21;
  const minDist = collisionRadius * 2;

  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const a = vehicles[i];
      const b = vehicles[j];
      if (a.eliminated || b.eliminated) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const restitution = 0.45;
          const impulse = -(1 + restitution) * velAlongNormal * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;

          const intensity = Math.min(1, Math.abs(velAlongNormal) / 260);
          if (intensity > 0.15) {
            a.hitFlashTimer = 0.06;
            b.hitFlashTimer = 0.06;
            if (a.isPlayer || b.isPlayer) {
              playerHitIntensity = Math.max(playerHitIntensity, intensity);
            }
          }
        }
      }
    }
  }

  return { playerHitIntensity };
}
