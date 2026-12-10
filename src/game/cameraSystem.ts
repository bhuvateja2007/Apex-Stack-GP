import { normalizeAngle } from './physicsEngine';
import { CameraMode, CameraState, TrackDefinition, VehicleState } from './types';

export function normalizeCameraMode(mode: unknown): CameraMode {
  if (mode === 'front_view' || mode === 'chase_cam') {
    return 'front_view';
  }
  return 'mirror_view';
}

export function createCameraState(mode: CameraMode = 'mirror_view'): CameraState {
  return {
    x: 0,
    y: 0,
    yaw: -0.18,
    zoom: 1.08,
    pitchScale: 0.60, // Classic 2.5D oblique foreshortening ratio
    shakeTrauma: 0,
    shakeOffsetX: 0,
    shakeOffsetY: 0,
    mode: normalizeCameraMode(mode),
    lookAheadX: 0,
    lookAheadY: 0,
    viewportZoomScale: 1.0,
  };
}

export function addCameraTrauma(camera: CameraState, amount: number): void {
  camera.shakeTrauma = Math.min(0.45, camera.shakeTrauma + amount);
}

/**
 * Updates the 2.5D camera to smoothly follow the player vehicle in either `mirror_view`
 * or `front_view`, or pan around the circuit on the Title Screen.
 *
 * Uses frame-rate-independent exponential decay (`1 - Math.exp(-lambda * dt)`), sub-frame interpolated
 * vehicle coordinates (`renderX`, `renderY`, `renderHeading`), a low-pass filtered look-ahead vector,
 * and integrated responsive `viewportZoomScale` so mobile viewports never suffer from per-frame zoom
 * compounding or beat-frequency stutter.
 */
export function updateCamera(
  camera: CameraState,
  targetVehicle: VehicleState | null,
  track: TrackDefinition,
  dt: number,
  isTitleTour: boolean,
  tourTime: number,
  viewportZoomScale = 1.0
): void {
  camera.viewportZoomScale = viewportZoomScale;

  if (isTitleTour || !targetVehicle) {
    // Live World Camera Tour along the continuous racing circuit
    const samples = track.samples;
    const n = samples.length;
    const floatIdx = ((tourTime * 14) % n + n) % n;
    const i0 = Math.floor(floatIdx);
    const i1 = (i0 + 1) % n;
    const frac = floatIdx - i0;
    const s0 = samples[i0];
    const s1 = samples[i1];

    const targetX = s0.x + (s1.x - s0.x) * frac;
    const targetY = s0.y + (s1.y - s0.y) * frac;
    const followLerp = 1 - Math.exp(-6.0 * dt);

    camera.x += (targetX - camera.x) * followLerp;
    camera.y += (targetY - camera.y) * followLerp;
    camera.yaw = -0.18 + Math.sin(tourTime * 0.14) * 0.12;
    const targetTourZoom = 1.05 * viewportZoomScale;
    camera.zoom += (targetTourZoom - camera.zoom) * followLerp;
    camera.shakeTrauma = 0;
    camera.shakeOffsetX = 0;
    camera.shakeOffsetY = 0;
    return;
  }

  const vxPos = targetVehicle.renderX ?? targetVehicle.x;
  const vyPos = targetVehicle.renderY ?? targetVehicle.y;
  const vHeading = targetVehicle.renderHeading ?? targetVehicle.heading;

  // Smoothly blend heading direction and velocity direction across [12..65] speed
  // so there is never a hard vector snap around speed == 20.
  const headingDirX = Math.cos(vHeading);
  const headingDirY = Math.sin(vHeading);
  const velBlend = Math.max(0, Math.min(1, (targetVehicle.absSpeed - 12) / 53));
  const rawVelDirX =
    targetVehicle.absSpeed > 1 ? targetVehicle.vx / targetVehicle.absSpeed : headingDirX;
  const rawVelDirY =
    targetVehicle.absSpeed > 1 ? targetVehicle.vy / targetVehicle.absSpeed : headingDirY;

  const blendedDirX = headingDirX * (1 - velBlend) + rawVelDirX * velBlend;
  const blendedDirY = headingDirY * (1 - velBlend) + rawVelDirY * velBlend;
  const dirLen = Math.hypot(blendedDirX, blendedDirY) || 1;
  const dirX = blendedDirX / dirLen;
  const dirY = blendedDirY / dirLen;

  const isFrontView = camera.mode === 'front_view';

  // Controlled look-ahead low-pass filtered independently so rapid steering taps or drifts never jerk the camera
  const lookAheadDist = isFrontView
    ? 78 + Math.min(76, targetVehicle.absSpeed * 0.115)
    : Math.min(64, targetVehicle.absSpeed * 0.095);
  const targetLookX = (isFrontView ? headingDirX : dirX) * lookAheadDist;
  const targetLookY = (isFrontView ? headingDirY : dirY) * lookAheadDist;
  const lookLerp = 1 - Math.exp(-(isFrontView ? 11.5 : 6.5) * dt);
  camera.lookAheadX = (camera.lookAheadX ?? 0) + (targetLookX - (camera.lookAheadX ?? 0)) * lookLerp;
  camera.lookAheadY = (camera.lookAheadY ?? 0) + (targetLookY - (camera.lookAheadY ?? 0)) * lookLerp;

  const desiredX = vxPos + camera.lookAheadX;
  const desiredY = vyPos + camera.lookAheadY;

  const posSmoothing = 1 - Math.exp(-(isFrontView ? 18.0 : 15.0) * dt);
  camera.x += (desiredX - camera.x) * posSmoothing;
  camera.y += (desiredY - camera.y) * posSmoothing;

  // Speed-responsive zoom integrated with viewportZoomScale so camera.zoom converges monotonically
  const speedFrac = Math.min(1, targetVehicle.absSpeed / 840);
  const baseTargetZoom = isFrontView
    ? 1.24 - speedFrac * 0.14
    : 1.12 - speedFrac * 0.16;
  const targetZoom = baseTargetZoom * viewportZoomScale;
  const zoomLerp = 1 - Math.exp(-5.5 * dt);
  camera.zoom += (targetZoom - camera.zoom) * zoomLerp;

  if (isFrontView) {
    // Front-of-vehicle camera oriented with the vehicle's forward heading looking straight ahead up the screen
    const desiredYaw = vHeading + Math.PI * 0.5;
    const yawDiff = normalizeAngle(desiredYaw - camera.yaw);
    const yawLerp = 1 - Math.exp(-11.5 * dt);
    camera.yaw = normalizeAngle(camera.yaw + yawDiff * yawLerp);
  } else {
    // MIRROR VIEW: Steady forward-following 2.5D driving perspective paired with the live top-center rear-view mirror
    const desiredYaw = -0.18;
    const yawDiff = normalizeAngle(desiredYaw - camera.yaw);
    const yawLerp = 1 - Math.exp(-6.5 * dt);
    camera.yaw = normalizeAngle(camera.yaw + yawDiff * yawLerp);
  }

  // Smooth, low-amplitude impact impulse (no random per-frame white noise jitter)
  if (camera.shakeTrauma > 0.015) {
    camera.shakeTrauma = Math.max(0, camera.shakeTrauma - dt * 3.4);
    const shakeMag = camera.shakeTrauma * camera.shakeTrauma * 4.5;
    const t = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
    camera.shakeOffsetX = Math.sin(t * 28) * shakeMag;
    camera.shakeOffsetY = Math.cos(t * 34) * shakeMag;
  } else {
    camera.shakeTrauma = 0;
    camera.shakeOffsetX = 0;
    camera.shakeOffsetY = 0;
  }
}

/**
 * Projects a world position (wx, wy) onto 2.5D screen coordinates (sx, sy)
 * matching the ground-plane transform used by `renderContinuousTrack`.
 */
export function worldToScreen25D(
  wx: number,
  wy: number,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): { sx: number; sy: number } {
  const dx = wx - camera.x;
  const dy = wy - camera.y;
  const cosY = Math.cos(-camera.yaw);
  const sinY = Math.sin(-camera.yaw);

  const rx = dx * cosY - dy * sinY;
  const ry = dx * sinY + dy * cosY;

  const centerX = viewportW * 0.5 + camera.shakeOffsetX;
  const centerY = viewportH * 0.56 + camera.shakeOffsetY;

  return {
    sx: centerX + rx * camera.zoom,
    sy: centerY + ry * camera.zoom * camera.pitchScale,
  };
}
