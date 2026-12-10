import { normalizeAngle } from './physicsEngine';
import { queryTrackProjection } from './trackSystem';
import { AiDifficulty, InputState, TrackDefinition, VehicleState } from './types';
import { getVehicleSpec } from './vehicles';

/**
 * Computes continuous racing-line steering, cornering speed management,
 * overtake & defensive driving behavior, and personality-specific drift/braking
 * for an AI opponent vehicle.
 */
export function computeOpponentAiInput(
  aiVehicle: VehicleState,
  allVehicles: VehicleState[],
  track: TrackDefinition,
  _difficulty: AiDifficulty = 'pro'
): Pick<InputState, 'up' | 'down' | 'left' | 'right' | 'handbrake'> {
  if (aiVehicle.finished || aiVehicle.eliminated) {
    return {
      up: false,
      down: aiVehicle.speed > 30,
      left: false,
      right: false,
      handbrake: false,
    };
  }

  const spec = getVehicleSpec(aiVehicle.specId);
  const proj = queryTrackProjection(track, aiVehicle.x, aiVehicle.y);
  const samples = track.samples;
  const n = samples.length;

  const lookAheadSteps = Math.max(7, Math.min(20, Math.round(aiVehicle.absSpeed / 42)));
  const targetSampleIdx = (proj.sampleIndex + lookAheadSteps) % n;
  const farSampleIdx = (proj.sampleIndex + lookAheadSteps * 2) % n;

  const targetSample = samples[targetSampleIdx];
  const farSample = samples[farSampleIdx];

  // Racing-line apex cutting scaled by AI personality
  const upcomingCurvature = targetSample.curvature * 0.6 + farSample.curvature * 0.4;
  const apexGain =
    aiVehicle.aiPersonality === 'apex_precision'
      ? 0.56
      : aiVehicle.aiPersonality === 'drift_stylist'
        ? 0.38
        : 0.46;
  const apexBias = -Math.sign(upcomingCurvature) * Math.min(1, Math.abs(upcomingCurvature) * 1400);
  let desiredLateralOffset =
    aiVehicle.aiTargetOffset * 0.45 + apexBias * (track.roadWidth * apexGain);

  // Defensive driving: if player is closely trailing behind on a straight, defend inside line
  const player = allVehicles.find((v) => v.isPlayer);
  if (
    player &&
    aiVehicle.aiPersonality === 'defensive_blocker' &&
    Math.abs(upcomingCurvature) < 0.0004
  ) {
    const dxP = player.x - aiVehicle.x;
    const dyP = player.y - aiVehicle.y;
    const distP = Math.hypot(dxP, dyP);
    const forwardDot = dxP * Math.cos(aiVehicle.heading) + dyP * Math.sin(aiVehicle.heading);
    if (distP < 180 && forwardDot < 0) {
      const playerLat =
        (player.x - targetSample.x) * targetSample.nx +
        (player.y - targetSample.y) * targetSample.ny;
      desiredLateralOffset = desiredLateralOffset * 0.4 + playerLat * 0.6;
    }
  }

  // Overtaking & collision avoidance against slower cars directly ahead
  let avoidanceOffset = 0;
  for (const other of allVehicles) {
    if (other.id === aiVehicle.id || other.eliminated) continue;
    const dx = other.x - aiVehicle.x;
    const dy = other.y - aiVehicle.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 145 && dist > 1) {
      const forwardDot = dx * Math.cos(aiVehicle.heading) + dy * Math.sin(aiVehicle.heading);
      if (forwardDot > 0) {
        const rightDot = dx * targetSample.nx + dy * targetSample.ny;
        avoidanceOffset += (rightDot > 0 ? -1 : 1) * 46;
      }
    }
  }

  const clampedOffset = Math.max(
    -track.roadWidth * 0.72,
    Math.min(track.roadWidth * 0.72, desiredLateralOffset + avoidanceOffset)
  );

  const aimX = targetSample.x + targetSample.nx * clampedOffset;
  const aimY = targetSample.y + targetSample.ny * clampedOffset;

  const desiredHeading = Math.atan2(aimY - aiVehicle.y, aimX - aiVehicle.x);
  const headingError = normalizeAngle(desiredHeading - aiVehicle.heading);

  const steerDeadzone = 0.035;
  const left = headingError < -steerDeadzone;
  const right = headingError > steerDeadzone;

  // Cornering speed management & personality braking behavior
  const maxCurvatureAhead = Math.max(
    Math.abs(targetSample.curvature),
    Math.abs(farSample.curvature)
  );
  const cornerSeverity = Math.min(1, maxCurvatureAhead * 1150);
  const brakeReduction =
    aiVehicle.aiPersonality === 'late_braker' ? 0.34 : 0.42;
  const safeCornerSpeed =
    spec.stats.topSpeed * (1.0 - cornerSeverity * brakeReduction) * aiVehicle.aiSkill;

  const needsBraking = aiVehicle.speed > safeCornerSpeed + 55;
  const driftThreshold = aiVehicle.aiPersonality === 'drift_stylist' ? 0.55 : 0.75;
  const needsHandbrakeTurn =
    cornerSeverity > driftThreshold && Math.abs(headingError) > 0.38 && aiVehicle.speed > 240;

  return {
    up: !needsBraking,
    down: needsBraking,
    left,
    right,
    handbrake: needsHandbrakeTurn,
  };
}
