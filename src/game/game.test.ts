import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vercelMpHandler, { normalizeVercelMultiplayerUrl } from '../../api/mp';
import { AuthoritativeMultiplayerServer } from '../server/multiplayerBackend';
import { computeOpponentAiInput } from './aiController';
import { CIRCUIT_MUSIC_PROFILES, soundEngine } from './audioSystem';
import {
  addCameraTrauma,
  createCameraState,
  normalizeCameraMode,
  updateCamera,
} from './cameraSystem';
import { CAREER_SERIES, evaluateAndRecordSession, loadPlayerProfile } from './careerSystem';
import { InputController } from './inputSystem';
import {
  computeBackoffDelayMs,
  isRetryableStatus,
  MultiplayerSessionManager,
  parseRetryAfterMs,
} from './multiplayerClient';
import {
  createVehicleState,
  resolveCarToCarCollisions,
  stepVehiclePhysics,
} from './physicsEngine';
import {
  buildRoomInviteUrl,
  isStaticOrInternalAssetPath,
  OFFICIAL_PRODUCTION_ORIGIN,
  OFFICIAL_PRODUCTION_URL,
  parseAppRoute,
} from './routeSystem';
import { getStartingGridPositions, getTrackById, queryTrackProjection, TRACKS } from './trackSystem';
import { VEHICLES } from './vehicles';

test('all 6 vehicles use 16 horizontal 2D sprite slices with coherent pixel grids', () => {
  assert.equal(VEHICLES.length, 6);
  for (const v of VEHICLES) {
    assert.equal(v.slices.length, 16, `${v.name} must have 16 vertical slices`);
    for (let z = 0; z < 16; z++) {
      const grid = v.slices[z];
      assert.equal(grid.length, 18, `slice ${z} height should be 18`);
      assert.equal(grid[0].length, 34, `slice ${z} length should be 34`);
      const nonTransparentCount = grid.flat().filter((cell) => cell !== '.').length;
      assert.ok(nonTransparentCount > 0, `${v.name} slice ${z} should contain pixel data`);
    }
  }
});

test('all 8 continuous spline circuits have smooth samples, kerbs, checkpoints, and safe prop placement', () => {
  assert.equal(TRACKS.length, 8);
  const expectedTrackIds = [
    'neon_metropolis',
    'alpine_pass',
    'coastline_drive',
    'desert_run',
    'industrial_district',
    'forest_circuit',
    'grand_prix_circuit',
    'night_drift_docks',
  ];
  assert.deepEqual(
    TRACKS.map((t) => t.id),
    expectedTrackIds
  );

  for (const track of TRACKS) {
    assert.ok(track.samples.length >= 240, `${track.name} must have dense continuous samples`);
    assert.ok(track.totalLength > 3000, `${track.name} must have realistic racing circuit length`);
    assert.equal(track.checkpoints.length, 6);
    assert.ok(track.characteristics.length >= 3);

    // Check that centerline samples project to asphalt with 0 lateral distance
    const sample0 = track.samples[0];
    const proj = queryTrackProjection(track, sample0.x, sample0.y, 0);
    assert.equal(proj.surface, 'asphalt');
    assert.ok(proj.absLateralDist < 1);

    // Check that scenery props never sit on the asphalt road surface
    for (const prop of track.props) {
      const pProj = queryTrackProjection(track, prop.x, prop.y);
      assert.ok(
        pProj.absLateralDist > track.roadWidth,
        `Prop ${prop.id} on ${track.name} should be placed outside the asphalt road width`
      );
    }
  }
});

test('6-series Career Mode progression and evaluateAndRecordSession award stars, credits, and records', () => {
  assert.equal(CAREER_SERIES.length, 6);
  const allEvents = CAREER_SERIES.flatMap((s) => s.events);
  assert.equal(allEvents.length, 18);

  const initialProfile = loadPlayerProfile();
  const sampleEvent = CAREER_SERIES[0].events[0];

  const result = evaluateAndRecordSession(initialProfile, {
    trackId: sampleEvent.trackId,
    gameMode: sampleEvent.gameMode,
    position: 1,
    bestLapTime: 32.8,
    driftScore: 2450,
    playerEliminated: false,
    careerEventId: sampleEvent.id,
  });

  assert.equal(result.earnedStars, 3, 'P1 finish in circuit race event should earn 3 stars');
  assert.ok(result.earnedCredits >= sampleEvent.rewardCredits);
  assert.equal(result.updatedProfile.completedEvents[sampleEvent.id]?.stars, 3);
  assert.equal(result.updatedProfile.trackRecords[sampleEvent.trackId]?.bestLap, 32.8);
  assert.equal(result.updatedProfile.trackRecords[sampleEvent.trackId]?.bestDrift, 2450);
});

test('vehicle physics: acceleration, speed-dependent steering, braking, and reverse gear work', () => {
  const track = getTrackById('grand_prix_circuit');
  const grid = getStartingGridPositions(track, 1)[0];
  const car = createVehicleState({
    id: 'test_player',
    specId: 'apex_86',
    name: 'Test Player',
    isPlayer: true,
    x: grid.x,
    y: grid.y,
    heading: grid.heading,
    totalLaps: 3,
  });

  // Accelerate for 60 frames (1 second)
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: false, handbrake: false },
      track,
      1 / 60
    );
  }
  assert.ok(car.speed > 280, `Car should accelerate smoothly (got speed=${car.speed})`);
  assert.ok(car.gear >= 2, `Car should shift up gears as speed rises (got gear=${car.gear})`);

  // Normal steering changes heading smoothly WITHOUT triggering drift automatically
  const initialHeading = car.heading;
  for (let i = 0; i < 15; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: true, handbrake: false },
      track,
      1 / 60
    );
  }
  assert.notEqual(car.heading, initialHeading, 'Steering should rotate vehicle heading');
  assert.equal(
    car.drift.isDrifting,
    false,
    'Normal steering without handbrake must not automatically trigger drifting'
  );

  // Brake to a stop and engage Reverse gear
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      car,
      { up: false, down: true, left: false, right: false, handbrake: false },
      track,
      1 / 60
    );
  }
  assert.ok(car.speed < -25, `Car should reverse smoothly after braking (got speed=${car.speed})`);
  assert.equal(car.gear, -1, 'Gear should indicate Reverse (-1) when moving backward');
});

test('drift system: handbrake + steering initiates controlled drift, scores points, and recovers grip', () => {
  const track = getTrackById('night_drift_docks');
  const s = track.samples[0];
  const car = createVehicleState({
    id: 'drift_car',
    specId: 'kyoto_rx',
    name: 'Drift Tester',
    isPlayer: true,
    x: s.x,
    y: s.y,
    heading: Math.atan2(s.ty, s.tx),
    totalLaps: 3,
  });

  // Bring car up to drift entry speed
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: false, handbrake: false },
      track,
      1 / 60
    );
  }
  assert.ok(car.speed > 200);

  // Enter drift with handbrake + steering
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: true, handbrake: true },
      track,
      1 / 60
    );
  }
  assert.equal(car.drift.isDrifting, true, 'Handbrake + steering at speed should initiate drift');
  assert.ok(Math.abs(car.drift.driftAngle) > 0.14, 'Drift slip angle should be established');
  assert.ok(car.drift.totalDriftScore > 0, 'Drift score should increment during active drift');

  // Recover grip by releasing handbrake and straightening steering
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: false, handbrake: false },
      track,
      1 / 60
    );
  }
  assert.equal(car.drift.isDrifting, false, 'Vehicle should naturally recover grip after drift');
});

test('track barrier and car-to-car collisions resolve properly and AI opponent personalities steer along track', () => {
  const track = getTrackById('neon_metropolis');
  const s = track.samples[10];
  const barrierLimit = track.roadWidth + track.barrierMargin;

  // Place car slightly outside barrier with outward velocity
  const carA = createVehicleState({
    id: 'car_a',
    specId: 'monza_gt',
    name: 'Car A',
    isPlayer: true,
    x: s.x + s.nx * (barrierLimit + 10),
    y: s.y + s.ny * (barrierLimit + 10),
    heading: Math.atan2(s.ny, s.nx),
    totalLaps: 3,
  });
  carA.vx = s.nx * 200;
  carA.vy = s.ny * 200;

  const { projection, events } = stepVehiclePhysics(
    carA,
    { up: false, down: false, left: false, right: false, handbrake: false },
    track,
    1 / 60
  );
  assert.equal(events.collidedBarrier, true, 'Should detect barrier impact');
  assert.ok(
    projection.absLateralDist <= barrierLimit,
    'Barrier collision must keep car inside track boundary'
  );

  // Test car-to-car collision separation and AI input with personality
  const grid = getStartingGridPositions(track, 2);
  const aiCar = createVehicleState({
    id: 'ai_1',
    specId: 'valkyrie_gp',
    name: 'AI Racer',
    isPlayer: false,
    x: grid[0].x,
    y: grid[0].y,
    heading: grid[0].heading,
    totalLaps: 3,
    aiPersonality: 'late_braker',
  });
  const otherCar = createVehicleState({
    id: 'ai_2',
    specId: 'apex_86',
    name: 'AI 2',
    isPlayer: false,
    x: grid[0].x + 10,
    y: grid[0].y,
    heading: grid[0].heading,
    totalLaps: 3,
    aiPersonality: 'defensive_blocker',
  });

  resolveCarToCarCollisions([aiCar, otherCar]);
  const separatedDist = Math.hypot(otherCar.x - aiCar.x, otherCar.y - aiCar.y);
  assert.ok(separatedDist >= 40, 'Overlapping cars should be separated cleanly');

  const aiControls = computeOpponentAiInput(aiCar, [aiCar, otherCar], track, 'pro');
  assert.equal(aiControls.up, true, 'AI opponent at start should accelerate');
});

test('authoritative multiplayer server: player registration, 6-char room code creation/joining, telemetry sync, and finish rewards', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-test-'));
  const mpServer = new AuthoritativeMultiplayerServer(tmpDir);

  const server = http.createServer((req, res) => {
    mpServer.handleRequest(req, res, () => {
      res.statusCode = 404;
      res.end('Not found');
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function api(pathname: string, method: string, token: string | null, body?: unknown) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  try {
    // 1. Register Player 1 (Host) with password and Player 2 (Friend)
    const reg1 = await api('/api/mp/auth/register', 'POST', null, {
      displayName: 'Takumi Host',
      username: 'takumi_86',
      avatarId: 'helmet_red',
      password: 'secretPassword123',
      isGuest: false,
    });
    assert.equal(reg1.status, 201);
    assert.equal(reg1.json.player.username, 'takumi_86');
    assert.ok(reg1.json.token);

    const reg2 = await api('/api/mp/auth/register', 'POST', null, {
      displayName: 'Keisuke Friend',
      username: 'keisuke_rx',
      avatarId: 'helmet_gold',
      isGuest: false,
    });
    assert.equal(reg2.status, 201);
    assert.ok(reg2.json.token);

    // 2. Host creates a private room -> generates valid 6-char unambiguous code
    const createRes = await api('/api/mp/rooms/create', 'POST', reg1.json.token, {
      trackId: 'alpine_pass',
      gameMode: 'circuit_race',
      laps: 3,
      maxPlayers: 2,
      aiCount: 1,
      collisionsEnabled: true,
      aiDifficulty: 'pro',
      vehicleId: 'apex_86',
    });
    assert.equal(createRes.status, 201);
    const roomCode: string = createRes.json.room.code;
    assert.equal(roomCode.length, 6);
    assert.match(roomCode, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

    // 3. Reject invalid code with explicit code
    const badJoin = await api('/api/mp/rooms/join', 'POST', reg2.json.token, {
      code: 'ZZZZ99',
      vehicleId: 'kyoto_rx',
    });
    assert.equal(badJoin.status, 404);
    assert.equal(badJoin.json.code, 'INVALID_CODE');

    // 4. Friend joins room using the 6-character code
    const joinRes = await api('/api/mp/rooms/join', 'POST', reg2.json.token, {
      code: roomCode,
      vehicleId: 'kyoto_rx',
    });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.json.room.members.length, 2);

    // 5. Third player attempting to join a 2-player max room gets ROOM_FULL
    const reg3 = await api('/api/mp/auth/register', 'POST', null, {
      displayName: 'Extra Driver',
      username: 'extra_driver',
      avatarId: 'helmet_cyan',
    });
    const fullJoin = await api('/api/mp/rooms/join', 'POST', reg3.json.token, {
      code: roomCode,
      vehicleId: 'monza_gt',
    });
    assert.equal(fullJoin.status, 409);
    assert.equal(fullJoin.json.code, 'ROOM_FULL');

    // 6. Both players mark ready and host starts synchronized countdown
    await api(`/api/mp/rooms/${roomCode}/member`, 'POST', reg2.json.token, { ready: true });
    const startRes = await api(`/api/mp/rooms/${roomCode}/start`, 'POST', reg1.json.token, {});
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.room.status, 'countdown');
    assert.ok(startRes.json.room.raceStartTimestamp > 0);

    // 7. Synchronize live telemetry and verify sequence number protection
    const sync1 = await api(`/api/mp/rooms/${roomCode}/sync`, 'POST', reg1.json.token, {
      x: 120,
      y: 340,
      heading: 1.2,
      vx: 210,
      vy: 45,
      speed: 215,
      steerAngle: 0.1,
      isDrifting: true,
      driftAngle: 0.25,
      driftScore: 840,
      lap: 2,
      checkpointIndex: 3,
      totalProgress: 1.55,
      finished: false,
      finishTime: null,
      sequence: 10,
    });
    assert.equal(sync1.status, 200);
    const p1State = sync1.json.racers.find(
      (r: { playerId: string }) => r.playerId === reg1.json.player.playerId
    );
    assert.equal(p1State.telemetry.x, 120);
    assert.equal(p1State.telemetry.driftScore, 840);

    // 8. Authoritative finish validation and duplicate reward prevention
    const finish1 = await api(`/api/mp/rooms/${roomCode}/finish`, 'POST', reg1.json.token, {
      finishTime: 68.4,
      bestLapTime: 21.9,
      driftScore: 1950,
      distanceMeters: 3450,
    });
    assert.equal(finish1.status, 200);
    assert.equal(finish1.json.playerResult.position, 1);
    assert.ok(finish1.json.playerResult.earnedCredits > 0);

    // Duplicate finish report does not double-award credits
    const finishDup = await api(`/api/mp/rooms/${roomCode}/finish`, 'POST', reg1.json.token, {
      finishTime: 68.4,
      bestLapTime: 21.9,
      driftScore: 1950,
      distanceMeters: 3450,
    });
    assert.equal(finishDup.status, 200);
    assert.equal(finishDup.json.player.stats.credits, finish1.json.player.stats.credits);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('multi-touch InputController: simultaneous pointerId presses and independent finger releases never cancel other active touches', () => {
  const input = new InputController();

  // Thumb 1 (pointerId 101) holds GAS (up)
  input.pressPointerControl(101, 'up');
  assert.equal(input.isControlActive('up'), true);
  assert.equal(input.getActiveTouchControls().up, true);

  // Thumb 2 (pointerId 102) presses RIGHT while GAS remains held
  input.pressPointerControl(102, 'right');
  assert.deepEqual(input.getActiveTouchControls(), {
    up: true,
    down: false,
    left: false,
    right: true,
    handbrake: false,
  });

  // Releasing RIGHT (pointerId 102) must NOT cancel GAS (pointerId 101)
  input.releasePointerControl(102);
  assert.deepEqual(input.getActiveTouchControls(), {
    up: true,
    down: false,
    left: false,
    right: false,
    handbrake: false,
  });

  // Holding GAS (101) + LEFT (103) + DRIFT (104) simultaneously
  input.pressPointerControl(103, 'left');
  input.pressPointerControl(104, 'handbrake');
  assert.deepEqual(input.getActiveTouchControls(), {
    up: true,
    down: false,
    left: true,
    right: false,
    handbrake: true,
  });

  // Releasing DRIFT (104) keeps GAS (101) + LEFT (103) active
  input.releasePointerControl(104);
  assert.equal(input.getActiveTouchControls().up, true);
  assert.equal(input.getActiveTouchControls().left, true);
  assert.equal(input.getActiveTouchControls().handbrake, false);

  input.clearAll();
  assert.deepEqual(input.getActiveTouchControls(), {
    up: false,
    down: false,
    left: false,
    right: false,
    handbrake: false,
  });
});

test('progressive steering physics: builds smoothly, scales with steeringSensitivity, and returns rapidly to neutral when released', () => {
  const track = getTrackById('grand_prix_circuit');
  const grid = getStartingGridPositions(track, 1)[0];

  const carStandard = createVehicleState({
    id: 'steer_std',
    specId: 'apex_86',
    name: 'Standard Sensitivity',
    isPlayer: true,
    x: grid.x,
    y: grid.y,
    heading: grid.heading,
    totalLaps: 3,
  });
  const carHighSens = createVehicleState({
    id: 'steer_high',
    specId: 'apex_86',
    name: 'High Sensitivity',
    isPlayer: true,
    x: grid.x,
    y: grid.y,
    heading: grid.heading,
    totalLaps: 3,
  });

  // Brief tap (4 frames) with 1.0 vs 1.35 sensitivity
  for (let i = 0; i < 4; i++) {
    stepVehiclePhysics(
      carStandard,
      { up: true, down: false, left: false, right: true, handbrake: false },
      track,
      1 / 60,
      true,
      1.0
    );
    stepVehiclePhysics(
      carHighSens,
      { up: true, down: false, left: false, right: true, handbrake: false },
      track,
      1 / 60,
      true,
      1.35
    );
  }

  assert.ok(carStandard.steerAngle > 0, 'Tap should produce small progressive steering angle');
  assert.ok(
    carHighSens.steerAngle > carStandard.steerAngle,
    'Higher steeringSensitivity should build steering angle faster'
  );

  // Release steering for 25 frames -> steerAngle must return cleanly to 0 (neutral)
  for (let i = 0; i < 25; i++) {
    stepVehiclePhysics(
      carStandard,
      { up: true, down: false, left: false, right: false, handbrake: false },
      track,
      1 / 60,
      true,
      1.0
    );
  }
  assert.equal(
    carStandard.steerAngle,
    0,
    'Steering angle must return smoothly and completely to 0 when released'
  );
});

test('Vercel serverless compatibility: /api/mp/health, stateless HMAC-signed session recovery across cold-start instances, and origin-validated CORS', async () => {
  const prevSecret = process.env.MP_AUTH_SECRET;
  const prevOrigins = process.env.ALLOWED_ORIGINS;
  process.env.MP_AUTH_SECRET = 'test_vercel_hmac_secret_32_bytes_long_key';
  process.env.ALLOWED_ORIGINS = 'https://apexstackgp-kohl.vercel.app';

  const tmpDirA = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-vercel-a-'));
  const tmpDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-vercel-b-'));
  const instanceA = new AuthoritativeMultiplayerServer(tmpDirA);
  const instanceB = new AuthoritativeMultiplayerServer(tmpDirB);

  const serverA = http.createServer((req, res) => {
    instanceA.handleRequest(req, res, () => {
      res.statusCode = 404;
      res.end();
    });
  });
  const serverB = http.createServer((req, res) => {
    instanceB.handleRequest(req, res, () => {
      res.statusCode = 404;
      res.end();
    });
  });

  await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', () => resolve()));
  await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()));
  const portA = (serverA.address() as { port: number }).port;
  const portB = (serverB.address() as { port: number }).port;

  try {
    // 1. Health check endpoint & origin-validated CORS header
    const healthRes = await fetch(`http://127.0.0.1:${portA}/api/mp/health`, {
      headers: { Origin: 'https://apexstackgp-kohl.vercel.app' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(
      healthRes.headers.get('access-control-allow-origin'),
      'https://apexstackgp-kohl.vercel.app'
    );
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    // 2. Disallowed cross-origin must NOT receive Access-Control-Allow-Origin header
    const untrustedRes = await fetch(`http://127.0.0.1:${portA}/api/mp/health`, {
      headers: { Origin: 'https://untrusted-attacker.example.com' },
    });
    assert.equal(untrustedRes.headers.get('access-control-allow-origin'), null);

    // 3. Register on instance A -> authenticate & create room on cold-start instance B using signed token
    const regRes = await fetch(`http://127.0.0.1:${portA}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Vercel Driver',
        username: 'vercel_racer',
        avatarId: 'helmet_cyan',
      }),
    });
    assert.equal(regRes.status, 201);
    const { token } = await regRes.json();
    assert.ok(token.includes('.'), 'Issued token must be HMAC-signed');

    const meOnB = await fetch(`http://127.0.0.1:${portB}/api/mp/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meOnB.status, 200);
    const meJson = await meOnB.json();
    assert.equal(meJson.player.username, 'vercel_racer');
  } finally {
    if (prevSecret === undefined) delete process.env.MP_AUTH_SECRET;
    else process.env.MP_AUTH_SECRET = prevSecret;
    if (prevOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevOrigins;
    await new Promise<void>((resolve) => serverA.close(() => resolve()));
    await new Promise<void>((resolve) => serverB.close(() => resolve()));
    fs.rmSync(tmpDirA, { recursive: true, force: true });
    fs.rmSync(tmpDirB, { recursive: true, force: true });
  }
});

/**
 * Minimal in-process Upstash Redis REST API protocol server for testing the real
 * UpstashRedisMultiplayerStore HTTP adapter + Lua CAS/telemetry semantics across
 * multiple isolated AuthoritativeMultiplayerServer instances.
 */
function createUpstashRestTestServer(expectedToken: string) {
  const strings = new Map<string, { value: string; expiresAt: number | null }>();
  const hashes = new Map<string, { fields: Map<string, string>; expiresAt: number | null }>();
  const sets = new Map<string, { members: Set<string>; expiresAt: number | null }>();

  const pruneKey = (key: string) => {
    const now = Date.now();
    const s = strings.get(key);
    if (s && s.expiresAt !== null && now >= s.expiresAt) strings.delete(key);
    const h = hashes.get(key);
    if (h && h.expiresAt !== null && now >= h.expiresAt) hashes.delete(key);
    const st = sets.get(key);
    if (st && st.expiresAt !== null && now >= st.expiresAt) sets.delete(key);
  };

  const setExpiry = (key: string, ttlSeconds: number) => {
    const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    if (strings.has(key)) strings.get(key)!.expiresAt = expiresAt;
    if (hashes.has(key)) hashes.get(key)!.expiresAt = expiresAt;
    if (sets.has(key)) sets.get(key)!.expiresAt = expiresAt;
  };

  const execCommand = (cmdArgs: string[]): unknown => {
    const cmd = String(cmdArgs[0] || '').toUpperCase();
    if (cmd === 'GET') {
      const k = cmdArgs[1];
      pruneKey(k);
      return strings.get(k)?.value ?? null;
    }
    if (cmd === 'SET') {
      const k = cmdArgs[1];
      const v = cmdArgs[2];
      pruneKey(k);
      let nx = false;
      let exSeconds: number | null = null;
      for (let i = 3; i < cmdArgs.length; i++) {
        const flag = String(cmdArgs[i]).toUpperCase();
        if (flag === 'NX') nx = true;
        if (flag === 'EX') {
          exSeconds = Number(cmdArgs[i + 1]) || 0;
          i++;
        }
      }
      if (nx && strings.has(k)) return null;
      strings.set(k, {
        value: v,
        expiresAt: exSeconds && exSeconds > 0 ? Date.now() + exSeconds * 1000 : null,
      });
      return 'OK';
    }
    if (cmd === 'DEL') {
      let deleted = 0;
      for (const k of cmdArgs.slice(1)) {
        if (strings.delete(k)) deleted++;
        if (hashes.delete(k)) deleted++;
        if (sets.delete(k)) deleted++;
      }
      return deleted;
    }
    if (cmd === 'HGETALL') {
      const k = cmdArgs[1];
      pruneKey(k);
      const h = hashes.get(k);
      if (!h) return [];
      const flat: string[] = [];
      for (const [f, v] of h.fields.entries()) {
        flat.push(f, v);
      }
      return flat;
    }
    if (cmd === 'SADD') {
      const k = cmdArgs[1];
      pruneKey(k);
      let st = sets.get(k);
      if (!st) {
        st = { members: new Set(), expiresAt: null };
        sets.set(k, st);
      }
      let added = 0;
      for (const m of cmdArgs.slice(2)) {
        if (!st.members.has(m)) {
          st.members.add(m);
          added++;
        }
      }
      return added;
    }
    if (cmd === 'SREM') {
      const k = cmdArgs[1];
      pruneKey(k);
      const st = sets.get(k);
      if (!st) return 0;
      let removed = 0;
      for (const m of cmdArgs.slice(2)) {
        if (st.members.delete(m)) removed++;
      }
      return removed;
    }
    if (cmd === 'SMEMBERS') {
      const k = cmdArgs[1];
      pruneKey(k);
      return Array.from(sets.get(k)?.members ?? []);
    }
    if (cmd === 'SCARD') {
      const k = cmdArgs[1];
      pruneKey(k);
      return sets.get(k)?.members.size ?? 0;
    }
    if (cmd === 'EVAL') {
      const script = cmdArgs[1];
      const numKeys = Number(cmdArgs[2]) || 0;
      const keyArgs = cmdArgs.slice(3, 3 + numKeys);
      const argv = cmdArgs.slice(3 + numKeys);

      // 1. LUA_CAS_HSET
      if (script.includes("HGET', KEYS[1], 'v'")) {
        const key = keyArgs[0];
        pruneKey(key);
        const expected = argv[0];
        const payload = argv[1];
        const ttl = Number(argv[2]) || 0;
        const h = hashes.get(key);
        const curVer = h?.fields.get('v');
        if ((!curVer && expected !== '0') || (curVer && curVer !== expected)) {
          return [0, curVer || '0', h?.fields.get('d') || ''];
        }
        const nextVer = String((Number(curVer || '0') || 0) + 1);
        const nextHash = h ?? { fields: new Map<string, string>(), expiresAt: null };
        nextHash.fields.set('v', nextVer);
        nextHash.fields.set('d', payload);
        hashes.set(key, nextHash);
        if (ttl > 0) setExpiry(key, ttl);
        return [1, nextVer];
      }

      // 2. LUA_CREATE_ROOM_IF_ABSENT
      if (script.includes("EXISTS', KEYS[1]")) {
        const roomKey = keyArgs[0];
        const activeSetKey = keyArgs[1];
        pruneKey(roomKey);
        if (hashes.has(roomKey)) return 0;
        const payload = argv[0];
        const ttl = Number(argv[1]) || 0;
        const code = argv[2];
        const fields = new Map<string, string>([
          ['v', '1'],
          ['d', payload],
        ]);
        hashes.set(roomKey, {
          fields,
          expiresAt: ttl > 0 ? Date.now() + ttl * 1000 : null,
        });
        let st = sets.get(activeSetKey);
        if (!st) {
          st = { members: new Set(), expiresAt: null };
          sets.set(activeSetKey, st);
        }
        st.members.add(code);
        return 1;
      }

      // 3. LUA_UPDATE_TELEMETRY
      if (script.includes("string.find(existing, '|'")) {
        const telKey = keyArgs[0];
        const roomKey = keyArgs[1];
        pruneKey(telKey);
        pruneKey(roomKey);
        const playerId = argv[0];
        const newSeq = Number(argv[1]) || 0;
        const jsonPayload = argv[2];
        const ttl = Number(argv[3]) || 0;

        let h = hashes.get(telKey);
        if (!h) {
          h = { fields: new Map(), expiresAt: null };
          hashes.set(telKey, h);
        }
        const existing = h.fields.get(playerId);
        let updated = 0;
        if (existing) {
          const sep = existing.indexOf('|');
          const curSeq = sep >= 0 ? Number(existing.slice(0, sep)) : -1;
          if (newSeq >= curSeq) {
            h.fields.set(playerId, `${newSeq}|${jsonPayload}`);
            updated = 1;
          }
        } else {
          h.fields.set(playerId, `${newSeq}|${jsonPayload}`);
          updated = 1;
        }
        if (ttl > 0) {
          setExpiry(telKey, ttl);
          if (roomKey && hashes.has(roomKey)) setExpiry(roomKey, ttl);
        }
        const flat: string[] = [];
        for (const [f, v] of h.fields.entries()) {
          flat.push(f, v);
        }
        return [updated, flat];
      }
    }
    throw new Error(`Unsupported Redis command in test server: ${cmd}`);
  };

  return http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const args = JSON.parse(body) as string[];
        const result = execCommand(args);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ result }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Bad command' }));
      }
    });
  });
}

test('shared Redis multiplayer storage: cross-instance lobbies, cold-start survival, concurrency safety, atomic reward claims, and TTL expiration', async () => {
  const prevEnv = {
    VERCEL: process.env.VERCEL,
    MP_AUTH_SECRET: process.env.MP_AUTH_SECRET,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  };

  const redisToken = 'test_upstash_token_secret_987654321';
  const redisServer = createUpstashRestTestServer(redisToken);
  await new Promise<void>((resolve) => redisServer.listen(0, '127.0.0.1', () => resolve()));
  const redisPort = (redisServer.address() as { port: number }).port;

  process.env.VERCEL = '1';
  process.env.MP_AUTH_SECRET = 'prod_strong_hmac_secret_minimum_32_characters_ok';
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${redisPort}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = redisToken;

  const startInstance = async (roomIdleTtlMs?: number) => {
    const mp = new AuthoritativeMultiplayerServer(process.cwd(), { roomIdleTtlMs });
    const srv = http.createServer((req, res) => {
      mp.handleRequest(req, res, () => {
        res.statusCode = 404;
        res.end();
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const port = (srv.address() as { port: number }).port;
    return {
      url: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve) => srv.close(() => resolve())),
    };
  };

  const callApi = async (
    baseUrl: string,
    pathname: string,
    method: string,
    token: string | null,
    body?: unknown
  ) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  };

  const instA = await startInstance();
  const instB = await startInstance();
  let instC: Awaited<ReturnType<typeof startInstance>> | null = null;
  let shortTtlInst: Awaited<ReturnType<typeof startInstance>> | null = null;

  try {
    // 1. Health reports shared upstash-redis + auth configured
    const health = await callApi(instA.url, '/api/mp/health', 'GET', null);
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.storage.backend, 'upstash-redis');
    assert.equal(health.json.storage.shared, true);
    assert.equal(health.json.auth.configured, true);

    // 2. Host registers and creates room on Instance A -> Friend registers & joins on Instance B
    const hostReg = await callApi(instA.url, '/api/mp/auth/register', 'POST', null, {
      displayName: 'Host Alpha',
      username: 'host_alpha',
      avatarId: 'helmet_red',
    });
    assert.equal(hostReg.status, 201);

    const createRes = await callApi(instA.url, '/api/mp/rooms/create', 'POST', hostReg.json.token, {
      trackId: 'grand_prix_circuit',
      gameMode: 'circuit_race',
      laps: 3,
      maxPlayers: 6,
      aiCount: 1,
      vehicleId: 'valkyrie_gp',
    });
    assert.equal(createRes.status, 201);
    const roomCode: string = createRes.json.room.code;

    // Register 4 additional drivers concurrently across Instance A & Instance B
    const otherRegs = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        callApi(i % 2 === 0 ? instB.url : instA.url, '/api/mp/auth/register', 'POST', null, {
          displayName: `Racer ${i + 1}`,
          username: `shared_racer_${i + 1}`,
          avatarId: 'helmet_cyan',
        })
      )
    );
    for (const r of otherRegs) assert.equal(r.status, 201);

    // 3. Concurrent joins across Instance A & Instance B MUST NOT overwrite each other
    const joinResults = await Promise.all(
      otherRegs.map((r, i) =>
        callApi(i % 2 === 0 ? instB.url : instA.url, '/api/mp/rooms/join', 'POST', r.json.token, {
          code: roomCode,
          vehicleId: 'monza_gt',
        })
      )
    );
    for (const jr of joinResults) assert.equal(jr.status, 200);

    // Verify both Instance A and Instance B see ALL 5 members with unique grid slots
    const lobbyOnA = await callApi(instA.url, `/api/mp/rooms/${roomCode}`, 'GET', hostReg.json.token);
    const lobbyOnB = await callApi(
      instB.url,
      `/api/mp/rooms/${roomCode}`,
      'GET',
      otherRegs[0].json.token
    );
    assert.equal(lobbyOnA.json.room.members.length, 5);
    assert.equal(lobbyOnB.json.room.members.length, 5);
    const slots = new Set(lobbyOnA.json.room.members.map((m: { gridSlot: number }) => m.gridSlot));
    assert.equal(slots.size, 5, 'Every concurrently joined racer must receive a unique grid slot');

    // 4. Concurrent ready toggles across Instance A & Instance B MUST NOT lose updates
    await Promise.all(
      otherRegs.map((r, i) =>
        callApi(
          i % 2 === 0 ? instA.url : instB.url,
          `/api/mp/rooms/${roomCode}/member`,
          'POST',
          r.json.token,
          { ready: true }
        )
      )
    );

    // 5. Cold-start Instance C (brand-new instance) sees identical lobby, starts race, and syncs live telemetry
    instC = await startInstance();
    const startRes = await callApi(
      instC.url,
      `/api/mp/rooms/${roomCode}/start`,
      'POST',
      hostReg.json.token,
      {}
    );
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.room.status, 'countdown');

    // 6. Concurrent live telemetry updates across Instances A, B, C never overwrite other racers
    await Promise.all([
      callApi(instA.url, `/api/mp/rooms/${roomCode}/sync`, 'POST', hostReg.json.token, {
        x: 500,
        y: 600,
        speed: 310,
        driftScore: 1200,
        lap: 2,
        totalProgress: 1.8,
        sequence: 5,
      }),
      callApi(instB.url, `/api/mp/rooms/${roomCode}/sync`, 'POST', otherRegs[0].json.token, {
        x: 420,
        y: 580,
        speed: 295,
        driftScore: 950,
        lap: 2,
        totalProgress: 1.6,
        sequence: 5,
      }),
    ]);

    const roomAfterSync = await callApi(
      instC.url,
      `/api/mp/rooms/${roomCode}`,
      'GET',
      hostReg.json.token
    );
    const hostMember = roomAfterSync.json.room.members.find(
      (m: { playerId: string }) => m.playerId === hostReg.json.player.playerId
    );
    const friendMember = roomAfterSync.json.room.members.find(
      (m: { playerId: string }) => m.playerId === otherRegs[0].json.player.playerId
    );
    assert.equal(hostMember.telemetry.x, 500);
    assert.equal(friendMember.telemetry.x, 420);

    // 7. Concurrent duplicate /finish requests across two instances grant rewards STRICTLY ONCE
    const [fin1A, fin1B, fin2] = await Promise.all([
      callApi(instA.url, `/api/mp/rooms/${roomCode}/finish`, 'POST', hostReg.json.token, {
        finishTime: 61.2,
        bestLapTime: 19.8,
        driftScore: 2200,
        distanceMeters: 4200,
      }),
      callApi(instB.url, `/api/mp/rooms/${roomCode}/finish`, 'POST', hostReg.json.token, {
        finishTime: 61.2,
        bestLapTime: 19.8,
        driftScore: 2200,
        distanceMeters: 4200,
      }),
      callApi(instC.url, `/api/mp/rooms/${roomCode}/finish`, 'POST', otherRegs[0].json.token, {
        finishTime: 64.9,
        bestLapTime: 20.9,
        driftScore: 1400,
        distanceMeters: 4200,
      }),
    ]);
    assert.equal(fin1A.status, 200);
    assert.equal(fin1B.status, 200);
    assert.equal(fin2.status, 200);

    // Check Host's persistent player stats from cold-start Instance C: strictly 1 race, 1 win, single reward
    const hostMe = await callApi(instC.url, '/api/mp/auth/me', 'GET', hostReg.json.token);
    assert.equal(hostMe.status, 200);
    assert.equal(hostMe.json.player.stats.multiplayerRaces, 1);
    assert.equal(hostMe.json.player.stats.multiplayerWins, 1);
    assert.equal(hostMe.json.player.stats.credits, 1500 + 1200 + Math.round(2200 * 0.05));

    // Both finished drivers appear on the authoritative final leaderboard with preserved bestLapTimes
    const finalRoom = await callApi(instC.url, `/api/mp/rooms/${roomCode}`, 'GET', hostReg.json.token);
    const lbHost = finalRoom.json.room.finalLeaderboard.find(
      (r: { playerId: string }) => r.playerId === hostReg.json.player.playerId
    );
    const lbFriend = finalRoom.json.room.finalLeaderboard.find(
      (r: { playerId: string }) => r.playerId === otherRegs[0].json.player.playerId
    );
    assert.equal(lbHost.position, 1);
    assert.equal(lbHost.bestLapTime, 19.8);
    assert.equal(lbFriend.position, 2);
    assert.equal(lbFriend.bestLapTime, 20.9);

    // 8. Room TTL expiration is enforced cleanly
    shortTtlInst = await startInstance(1200);
    const expRoom = await callApi(
      shortTtlInst.url,
      '/api/mp/rooms/create',
      'POST',
      hostReg.json.token,
      { trackId: 'alpine_pass', gameMode: 'circuit_race', laps: 2, vehicleId: 'apex_86' }
    );
    assert.equal(expRoom.status, 201);
    await new Promise((resolve) => setTimeout(resolve, 1350));
    const afterExpiry = await callApi(
      shortTtlInst.url,
      `/api/mp/rooms/${expRoom.json.room.code}`,
      'GET',
      hostReg.json.token
    );
    assert.ok(
      afterExpiry.status === 410 || afterExpiry.status === 404,
      `Expired room must reject access with 410 or 404 (got ${afterExpiry.status})`
    );
  } finally {
    await instA.close();
    await instB.close();
    if (instC) await instC.close();
    if (shortTtlInst) await shortTtlInst.close();
    await new Promise<void>((resolve) => redisServer.close(() => resolve()));

    if (prevEnv.VERCEL === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevEnv.VERCEL;
    if (prevEnv.MP_AUTH_SECRET === undefined) delete process.env.MP_AUTH_SECRET;
    else process.env.MP_AUTH_SECRET = prevEnv.MP_AUTH_SECRET;
    if (prevEnv.UPSTASH_REDIS_REST_URL === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevEnv.UPSTASH_REDIS_REST_URL;
    if (prevEnv.UPSTASH_REDIS_REST_TOKEN === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevEnv.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('Vercel serverless fail-closed guard: rejects /tmp fallback when Redis or strong MP_AUTH_SECRET is missing', async () => {
  const prevEnv = {
    VERCEL: process.env.VERCEL,
    MP_AUTH_SECRET: process.env.MP_AUTH_SECRET,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    KV_REST_API_URL: process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
  };

  process.env.VERCEL = '1';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  process.env.MP_AUTH_SECRET = 'too_short';

  const mp = new AuthoritativeMultiplayerServer(process.cwd());
  const srv = http.createServer((req, res) => {
    mp.handleRequest(req, res, () => {
      res.statusCode = 404;
      res.end();
    });
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/mp/health`);
    assert.equal(healthRes.status, 503);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, false);
    assert.equal(healthJson.storage.shared, false);
    assert.equal(healthJson.storage.ready, false);
    assert.equal(healthJson.auth.configured, false);

    const regRes = await fetch(`http://127.0.0.1:${port}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Blocked', username: 'blocked_user' }),
    });
    assert.equal(regRes.status, 503);
    const regJson = await regRes.json();
    assert.equal(regJson.code, 'SHARED_STORAGE_UNCONFIGURED');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('Vercel api/mp.ts entrypoint: /api/mp?__mp_path= rewrite routing, https://apexstackgp-kohl.vercel.app CORS, and cold-start session/room recovery', async () => {
  assert.equal(
    normalizeVercelMultiplayerUrl('/api/mp?__mp_path=rooms/AX7K9P/stream&token=abc.def'),
    '/api/mp/rooms/AX7K9P/stream?token=abc.def'
  );
  assert.equal(
    normalizeVercelMultiplayerUrl('/api/mp/friends/search?q=takumi'),
    '/api/mp/friends/search?q=takumi'
  );
  assert.equal(normalizeVercelMultiplayerUrl('/api/mp?__mp_path=health'), '/api/mp/health');

  const prevEnv = {
    VERCEL: process.env.VERCEL,
    MP_AUTH_SECRET: process.env.MP_AUTH_SECRET,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  };

  const redisToken = 'vercel_entrypoint_redis_token_123456';
  const redisServer = createUpstashRestTestServer(redisToken);
  await new Promise<void>((resolve) => redisServer.listen(0, '127.0.0.1', () => resolve()));
  const redisPort = (redisServer.address() as { port: number }).port;

  process.env.VERCEL = '1';
  process.env.MP_AUTH_SECRET = 'apexstackgp_prod_hmac_secret_32_bytes_verified';
  process.env.ALLOWED_ORIGINS = 'https://apexstackgp-kohl.vercel.app/';
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${redisPort}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = redisToken;

  const globalForMp = globalThis as unknown as { __apexMpServer?: unknown };
  delete globalForMp.__apexMpServer;

  const srv = http.createServer((req, res) => {
    void vercelMpHandler(req, res);
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Rewritten health check with https://apexstackgp-kohl.vercel.app Origin
    const healthRes = await fetch(`${baseUrl}/api/mp?__mp_path=health`, {
      headers: { Origin: 'https://apexstackgp-kohl.vercel.app' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(
      healthRes.headers.get('access-control-allow-origin'),
      'https://apexstackgp-kohl.vercel.app'
    );
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.storage.backend, 'upstash-redis');

    // 2. Register Host & create room through rewritten Vercel URL
    const regHost = await fetch(`${baseUrl}/api/mp?__mp_path=auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://apexstackgp-kohl.vercel.app',
      },
      body: JSON.stringify({ displayName: 'Apex Host', username: 'apex_host_prod' }),
    });
    assert.equal(regHost.status, 201);
    const hostData = await regHost.json();

    const createRes = await fetch(`${baseUrl}/api/mp?__mp_path=rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostData.token}`,
      },
      body: JSON.stringify({ trackId: 'neon_metropolis', gameMode: 'circuit_race', laps: 3 }),
    });
    assert.equal(createRes.status, 201);
    const { room } = await createRes.json();

    // 3. Simulate Vercel cold start by wiping singleton before Friend registers & joins
    delete globalForMp.__apexMpServer;

    const regFriend = await fetch(`${baseUrl}/api/mp?__mp_path=auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Apex Guest', username: 'apex_guest_prod' }),
    });
    assert.equal(regFriend.status, 201);
    const friendData = await regFriend.json();

    const joinRes = await fetch(`${baseUrl}/api/mp?__mp_path=rooms/join`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${friendData.token}`,
      },
      body: JSON.stringify({ code: room.code, vehicleId: 'kyoto_rx' }),
    });
    assert.equal(joinRes.status, 200);
    const joined = await joinRes.json();
    assert.equal(joined.room.members.length, 2);

    // 4. Simulate another cold start -> recover Host session & fetch room state
    delete globalForMp.__apexMpServer;

    const meRes = await fetch(`${baseUrl}/api/mp?__mp_path=auth/me`, {
      headers: { Authorization: `Bearer ${hostData.token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.player.username, 'apex_host_prod');

    const roomFetch = await fetch(`${baseUrl}/api/mp?__mp_path=rooms/${room.code}`, {
      headers: { Authorization: `Bearer ${hostData.token}` },
    });
    assert.equal(roomFetch.status, 200);
    const roomJson = await roomFetch.json();
    assert.equal(roomJson.room.members.length, 2);
  } finally {
    delete globalForMp.__apexMpServer;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await new Promise<void>((resolve) => redisServer.close(() => resolve()));
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('camera stability: stationary lock, monotonic zoom convergence under mobile viewportZoomScale and variable dt, and bounded impact impulse', () => {
  const track = getTrackById('neon_metropolis');
  const grid = getStartingGridPositions(track, 1);
  const car = createVehicleState({
    id: 'cam_car',
    specId: 'kyoto_rx',
    name: 'YOU',
    isPlayer: true,
    x: grid[0].x,
    y: grid[0].y,
    heading: grid[0].heading,
    totalLaps: 3,
  });
  const cam = createCameraState('mirror_view');
  cam.x = car.x;
  cam.y = car.y;

  // 1. Stationary vehicle under variable frame intervals must settle to exact target zoom (1.12 * 0.82 = 0.9184) with zero oscillation
  const variableDts = [1 / 60, 1 / 90, 1 / 30, 1 / 60, 1 / 45, 1 / 120];
  for (let i = 0; i < 120; i++) {
    updateCamera(cam, car, track, variableDts[i % variableDts.length], false, 0, 0.82);
  }
  const settledZoom = cam.zoom;
  const settledX = cam.x;
  const settledY = cam.y;
  assert.ok(
    Math.abs(settledZoom - 1.12 * 0.82) < 0.0005,
    `Stationary mobile zoom should converge to 0.9184, got ${settledZoom}`
  );

  // Subsequent frames with variable dt must have zero zoom oscillation or position drift
  for (let i = 0; i < 30; i++) {
    updateCamera(cam, car, track, variableDts[i % variableDts.length], false, 0, 0.82);
    assert.ok(
      Math.abs(cam.zoom - settledZoom) < 1e-5,
      `Zoom must not oscillate under variable dt: expected ${settledZoom}, got ${cam.zoom}`
    );
    assert.ok(
      Math.hypot(cam.x - settledX, cam.y - settledY) < 1e-4,
      'Stationary camera position must not drift'
    );
  }

  // 2. Monotonic zoom transition when accelerating at constant high speed under variable dt
  car.speed = 650;
  car.absSpeed = 650;
  let prevZoom = cam.zoom;
  for (let i = 0; i < 60; i++) {
    updateCamera(cam, car, track, variableDts[i % variableDts.length], false, 0, 0.82);
    assert.ok(
      cam.zoom <= prevZoom + 1e-6,
      `Zoom must decrease monotonically while accelerating to top speed (step ${i}: ${prevZoom} -> ${cam.zoom})`
    );
    prevZoom = cam.zoom;
  }

  // 3. Camera trauma impulse is strictly bounded (<= 1.0px) and decays cleanly to zero
  addCameraTrauma(cam, 1.0);
  for (let i = 0; i < 35; i++) {
    updateCamera(cam, car, track, 1 / 60, false, i / 60, 0.82);
    assert.ok(
      Math.hypot(cam.shakeOffsetX, cam.shakeOffsetY) <= 1.0,
      `Camera impact impulse must remain subtle (<= 1.0px), got ${Math.hypot(cam.shakeOffsetX, cam.shakeOffsetY)}`
    );
  }
  assert.equal(cam.shakeTrauma, 0, 'Camera trauma must decay completely to 0');
  assert.equal(cam.shakeOffsetX, 0);
  assert.equal(cam.shakeOffsetY, 0);
});

test('routeSystem: validates known application routes and identifies unknown single-level and nested 404 routes', () => {
  assert.deepEqual(parseAppRoute('/'), { isValid: true, normalizedPath: '/', tab: null });
  assert.deepEqual(parseAppRoute('/index.html'), { isValid: true, normalizedPath: '/', tab: null });
  assert.deepEqual(parseAppRoute('/maps'), { isValid: true, normalizedPath: '/maps', tab: 'maps' });
  assert.deepEqual(parseAppRoute('/tracks'), {
    isValid: true,
    normalizedPath: '/tracks',
    tab: 'maps',
  });
  assert.deepEqual(parseAppRoute('/career/'), {
    isValid: true,
    normalizedPath: '/career',
    tab: 'career',
  });
  assert.deepEqual(parseAppRoute('/championship'), {
    isValid: true,
    normalizedPath: '/championship',
    tab: 'career',
  });
  assert.deepEqual(parseAppRoute('/championships/'), {
    isValid: true,
    normalizedPath: '/championships',
    tab: 'career',
  });
  assert.deepEqual(parseAppRoute('/garage'), {
    isValid: true,
    normalizedPath: '/garage',
    tab: 'garage',
  });
  assert.deepEqual(parseAppRoute('/customize'), {
    isValid: true,
    normalizedPath: '/customize',
    tab: 'garage',
  });
  assert.deepEqual(parseAppRoute('/multiplayer'), {
    isValid: true,
    normalizedPath: '/multiplayer',
    tab: 'multiplayer',
  });
  assert.deepEqual(parseAppRoute('/friends'), {
    isValid: true,
    normalizedPath: '/friends',
    tab: 'multiplayer',
  });
  assert.deepEqual(parseAppRoute('/settings'), {
    isValid: true,
    normalizedPath: '/settings',
    tab: 'settings',
  });
  assert.deepEqual(parseAppRoute('/options'), {
    isValid: true,
    normalizedPath: '/options',
    tab: 'settings',
  });
  assert.deepEqual(parseAppRoute('/profile'), {
    isValid: true,
    normalizedPath: '/profile',
    tab: 'maps',
  });

  // Unknown routes must return isValid: false
  const unknownSingle = parseAppRoute('/wrong-turn-404');
  assert.equal(unknownSingle.isValid, false);
  assert.equal(unknownSingle.normalizedPath, '/wrong-turn-404');

  const unknownNested = parseAppRoute('/career/series-99/sector-unknown/');
  assert.equal(unknownNested.isValid, false);
  assert.equal(unknownNested.normalizedPath, '/career/series-99/sector-unknown');

  assert.equal(isStaticOrInternalAssetPath('/assets/index-abc.js'), true);
  assert.equal(isStaticOrInternalAssetPath('/sw.js'), true);
  assert.equal(isStaticOrInternalAssetPath('/wrong-turn-404'), false);

  assert.equal(OFFICIAL_PRODUCTION_ORIGIN, 'https://apexstackgp-kohl.vercel.app');
  assert.equal(OFFICIAL_PRODUCTION_URL, 'https://apexstackgp-kohl.vercel.app/');
  assert.equal(
    buildRoomInviteUrl('ax7k9p', 'https://apexstackgp-kohl.vercel.app'),
    'https://apexstackgp-kohl.vercel.app/?room=AX7K9P'
  );
  assert.equal(
    buildRoomInviteUrl('ax7k9p', 'http://localhost:3000'),
    'http://localhost:3000/?room=AX7K9P'
  );

  // Verify pointer thumb-slide control switching preserves simultaneous pointers
  const input = new InputController();
  input.pressPointerControl(201, 'up');
  input.pressPointerControl(202, 'left');
  assert.equal(input.getPointerControl(202), 'left');
  // Slide pointer 202 from 'left' to 'right' while pointer 201 still holds 'up'
  input.pressPointerControl(202, 'right');
  assert.equal(input.getPointerControl(202), 'right');
  assert.deepEqual(input.getActiveTouchControls(), {
    up: true,
    down: false,
    left: false,
    right: true,
    handbrake: false,
  });
});

test('rate-limit resilience: Retry-After parsing, exponential backoff with jitter, bounded retries, no retry on 4xx auth/validation, and API 404 JSON responses', async () => {
  // 1. parseRetryAfterMs handles seconds and HTTP dates with [250ms..60000ms] bounds
  assert.equal(parseRetryAfterMs('3'), 3000);
  assert.equal(parseRetryAfterMs('0'), 250);
  assert.equal(parseRetryAfterMs('120'), 60_000);
  const futureDate = new Date(1_700_000_005_000).toUTCString();
  assert.equal(parseRetryAfterMs(futureDate, 1_700_000_000_000), 5000);
  assert.equal(parseRetryAfterMs(null), null);

  // 2. computeBackoffDelayMs scales exponentially with jitter and respects ceiling
  const d0 = computeBackoffDelayMs(0, 400, 8000, 0.5);
  const d1 = computeBackoffDelayMs(1, 400, 8000, 0.5);
  const d2 = computeBackoffDelayMs(2, 400, 8000, 0.5);
  assert.equal(d0, 400);
  assert.equal(d1, 800);
  assert.equal(d2, 1600);
  assert.ok(computeBackoffDelayMs(10, 400, 3000, 1.0) <= 3000);

  // 3. isRetryableStatus only retries 429/502/503/504 and never 400/401/403/404/409/410
  assert.equal(isRetryableStatus(429), true);
  assert.equal(isRetryableStatus(503), true);
  assert.equal(isRetryableStatus(400), false);
  assert.equal(isRetryableStatus(401), false);
  assert.equal(isRetryableStatus(404), false);
  assert.equal(isRetryableStatus(409), false);
  assert.equal(isRetryableStatus(410), false);

  // 4. Test MultiplayerSessionManager against a local HTTP server simulating 429 Retry-After -> 200 recovery,
  //    bounded 429 failure (no infinite loop, no fake success), non-retryable 400, and API 404 JSON
  let rateLimitedCalls = 0;
  let permanent429Calls = 0;
  let badRequest400Calls = 0;

  const mockSrv = http.createServer((req, res) => {
    if (req.url === '/api/mp/auth/me') {
      rateLimitedCalls++;
      if (rateLimitedCalls === 1) {
        res.statusCode = 429;
        res.setHeader('Retry-After', '0');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ code: 'RATE_LIMITED', error: 'Rate limit test', retryAfterSeconds: 0.25 }));
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          player: {
            playerId: 'plr_test',
            displayName: 'Test Racer',
            username: 'test_racer',
            avatarId: 'helmet_red',
            isGuest: false,
            createdAt: 1,
            lastSeenAt: 1,
            isOnline: true,
            stats: {
              totalRaces: 0,
              wins: 0,
              podiums: 0,
              multiplayerRaces: 0,
              multiplayerWins: 0,
              totalDistanceMeters: 0,
              xp: 0,
              credits: 1500,
              bestLapTimes: {},
              bestDriftScores: {},
            },
          },
        })
      );
      return;
    }

    if (req.url === '/api/mp/rooms/create') {
      permanent429Calls++;
      res.statusCode = 429;
      res.setHeader('Retry-After', '0');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'RATE_LIMITED', error: 'Quota exceeded', retryAfterSeconds: 0.25 }));
      return;
    }

    if (req.url === '/api/mp/auth/login') {
      badRequest400Calls++;
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Invalid username format.' }));
      return;
    }

    vercelMpHandler(req, res);
  });

  await new Promise<void>((resolve) => mockSrv.listen(0, '127.0.0.1', () => resolve()));
  const port = (mockSrv.address() as { port: number }).port;

  try {
    const client = new MultiplayerSessionManager();
    (client as unknown as { apiBaseUrl: string }).apiBaseUrl = `http://127.0.0.1:${port}`;
    client.setAuthToken('test_token');

    // Concurrent duplicate GET requests share a single in-flight network request and recover after transient 429
    const [me1, me2] = await Promise.all([client.fetchMe(), client.fetchMe()]);
    assert.equal(me1?.username, 'test_racer');
    assert.equal(me2?.username, 'test_racer');
    assert.equal(rateLimitedCalls, 2, 'Transient 429 should retry once and deduplicate concurrent GETs');

    // Non-retryable 400 error fails immediately on first attempt without retrying
    await assert.rejects(
      () => client.loginIdentity({ username: 'bad' }),
      /Invalid username format/
    );
    assert.equal(badRequest400Calls, 1, '400 validation errors must never be retried');

    // Persistent 429 stops after bounded retries and throws real error (never infinite loop, never fake success)
    await assert.rejects(
      () =>
        client.createRoom({
          trackId: 'neon_metropolis',
          gameMode: 'circuit_race',
          laps: 3,
          maxPlayers: 4,
          aiCount: 2,
          collisionsEnabled: true,
          aiDifficulty: 'pro',
          vehicleId: 'kyoto_rx',
          customization: {
            paintPrimary: '#ef4444',
            paintSecondary: '#0f172a',
            rimColor: '#e2e8f0',
            livery: 'classic_stripe',
            aeroLevel: 1,
          },
        }),
      /Quota exceeded|rate limit/i
    );
    assert.ok(
      permanent429Calls >= 1 && permanent429Calls <= 3,
      `Persistent 429 must terminate within bounded retry limit (got ${permanent429Calls} calls)`
    );

    // Invalid API routes return HTTP 404 JSON, never HTML
    const invalidApiRes = await fetch(`http://127.0.0.1:${port}/api/mp?__mp_invalid_api=unknown`);
    assert.equal(invalidApiRes.status, 404);
    assert.ok(
      (invalidApiRes.headers.get('content-type') || '').includes('application/json'),
      'Invalid API route must return application/json'
    );
    const invalidApiJson = await invalidApiRes.json();
    assert.equal(invalidApiJson.code, 'API_NOT_FOUND');
  } finally {
    await new Promise<void>((resolve) => mockSrv.close(() => resolve()));
  }
});

test('two-camera system: strictly enforces mirror_view and front_view modes, normalizes legacy values, and preserves vehicle physics during live camera switching', () => {
  assert.equal(normalizeCameraMode('mirror_view'), 'mirror_view');
  assert.equal(normalizeCameraMode('front_view'), 'front_view');
  assert.equal(normalizeCameraMode('oblique_360'), 'mirror_view');
  assert.equal(normalizeCameraMode('chase_cam'), 'front_view');
  assert.equal(normalizeCameraMode(undefined), 'mirror_view');

  const track = getTrackById('grand_prix_circuit');
  const grid = getStartingGridPositions(track, 1)[0];
  const car = createVehicleState({
    id: 'cam_switch_car',
    specId: 'valkyrie_gp',
    name: 'YOU',
    isPlayer: true,
    x: grid.x,
    y: grid.y,
    heading: grid.heading,
    totalLaps: 3,
  });

  // Accelerate for 30 frames in mirror_view
  const cam = createCameraState('mirror_view');
  cam.x = car.x;
  cam.y = car.y;
  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(
      car,
      { up: true, down: false, left: false, right: false, handbrake: false },
      track,
      1 / 60
    );
    updateCamera(cam, car, track, 1 / 60, false, i / 60, 1.0);
  }
  assert.equal(cam.mode, 'mirror_view');
  assert.equal(cam.yaw, -0.18, 'mirror_view should maintain fixed oblique 2.5D yaw (-0.18)');

  // Record exact vehicle physics state before switching camera
  const beforeSwitch = {
    x: car.x,
    y: car.y,
    speed: car.speed,
    heading: car.heading,
    lap: car.lap,
    totalRaceProgress: car.totalRaceProgress,
    gear: car.gear,
  };

  // Switch camera live to front_view without resetting vehicle state
  cam.mode = 'front_view';
  assert.equal(car.x, beforeSwitch.x);
  assert.equal(car.y, beforeSwitch.y);
  assert.equal(car.speed, beforeSwitch.speed);
  assert.equal(car.heading, beforeSwitch.heading);
  assert.equal(car.lap, beforeSwitch.lap);
  assert.equal(car.totalRaceProgress, beforeSwitch.totalRaceProgress);
  assert.equal(car.gear, beforeSwitch.gear);

  // Advance camera in front_view and verify forward-looking yaw alignment and extended look-ahead
  for (let i = 0; i < 45; i++) {
    updateCamera(cam, car, track, 1 / 60, false, (30 + i) / 60, 1.0);
  }
  const expectedFrontYaw = car.heading + Math.PI * 0.5;
  const yawDiff = Math.abs(
    Math.atan2(Math.sin(cam.yaw - expectedFrontYaw), Math.cos(cam.yaw - expectedFrontYaw))
  );
  assert.ok(
    yawDiff < 0.08,
    `front_view camera yaw should align with vehicle forward heading + PI/2 (diff=${yawDiff})`
  );
  const aheadDist = Math.hypot(cam.x - car.x, cam.y - car.y);
  assert.ok(
    aheadDist > 18,
    `front_view camera should look ahead down the track from the front of the car (dist=${aheadDist})`
  );
});

test('upgraded 8-circuit 2.5D environments: all circuits include new roadside structures, corner chevrons, and strict track clearance', () => {
  const newLandmarkTypes = new Set([
    'ad_billboard',
    'chevron_sign',
    'spectator_stand',
    'floodlight_tower',
    'wind_turbine',
  ]);
  const observedNewTypes = new Set<string>();

  for (const track of TRACKS) {
    assert.ok(
      track.props.length >= 45,
      `${track.name} should have rich multi-layer 2.5D roadside props (got ${track.props.length})`
    );
    let trackHasNewProp = false;
    for (const p of track.props) {
      if (newLandmarkTypes.has(p.type)) {
        observedNewTypes.add(p.type);
        trackHasNewProp = true;
      }
    }
    assert.equal(
      trackHasNewProp,
      true,
      `${track.name} must include upgraded 2.5D motorsport/biome roadside structures`
    );

    // Every single prop must remain outside the driveable asphalt surface
    for (const prop of track.props) {
      const proj = queryTrackProjection(track, prop.x, prop.y);
      assert.ok(
        proj.absLateralDist > track.roadWidth,
        `Prop ${prop.id} (${prop.type}) on ${track.name} must not obstruct the road`
      );
    }
  }

  for (const requiredType of newLandmarkTypes) {
    assert.equal(
      observedNewTypes.has(requiredType),
      true,
      `Upgraded 2.5D prop type '${requiredType}' must be present across the 8 circuits`
    );
  }
});

test('original 8-circuit electronic soundtrack profiles and 4-channel audio mixer volume clamping', () => {
  const expectedCircuitIds = [
    'neon_metropolis',
    'alpine_pass',
    'coastline_drive',
    'desert_run',
    'industrial_district',
    'forest_circuit',
    'grand_prix_circuit',
    'night_drift_docks',
  ] as const;

  const uniqueBpmValues = new Set<number>();
  for (const trackId of expectedCircuitIds) {
    const profile = CIRCUIT_MUSIC_PROFILES[trackId];
    assert.ok(profile, `Missing electronic music profile for ${trackId}`);
    assert.ok(profile.bpm >= 120 && profile.bpm <= 145, `${trackId} BPM should be electronic racing tempo`);
    assert.equal(profile.padChord.length, 4, `${trackId} must have a 4-voice atmospheric pad chord`);
    assert.equal(profile.bassNotes.length, 16, `${trackId} must have a 16-step bass pattern`);
    assert.equal(profile.leadNotes.length, 16, `${trackId} must have a 16-step synth lead pattern`);
    assert.equal(profile.highLeadNotes.length, 16, `${trackId} must have a 16-step high-intensity lead pattern`);
    assert.equal(profile.kickPattern.length, 16, `${trackId} must have a 16-step kick drum pattern`);
    assert.equal(profile.snarePattern.length, 16, `${trackId} must have a 16-step snare drum pattern`);
    assert.equal(profile.hatPattern.length, 16, `${trackId} must have a 16-step hi-hat pattern`);
    uniqueBpmValues.add(profile.bpm);
  }
  assert.ok(uniqueBpmValues.size >= 6, 'Circuit compositions should have distinct tempos and identities');

  // Verify 4-channel audio mixer state and clamping
  const sfx = soundEngine;
  sfx.setVolumes({
    masterVolume: 0.75,
    musicVolume: 0.6,
    vehicleVolume: 0.9,
    ambientVolume: 0.55,
  });
  assert.deepEqual(sfx.getVolumes(), {
    masterVolume: 0.75,
    musicVolume: 0.6,
    vehicleVolume: 0.9,
    ambientVolume: 0.55,
    audioMuted: false,
  });

  // Out-of-bounds volume values must clamp cleanly to [0, 1]
  sfx.setVolumes({
    masterVolume: 1.8,
    musicVolume: -0.4,
    vehicleVolume: 0.85,
    ambientVolume: 2.5,
  });
  assert.deepEqual(sfx.getVolumes(), {
    masterVolume: 1,
    musicVolume: 0,
    vehicleVolume: 0.85,
    ambientVolume: 1,
    audioMuted: false,
  });
});


