import { CameraState, Skidmark, TrackDefinition } from './types';

interface BakedTrackSurface {
  trackId: string;
  canvas: HTMLCanvasElement;
  worldMinX: number;
  worldMinY: number;
  worldWidth: number;
  worldHeight: number;
}

const MAX_BAKED_TRACKS = 3;
const bakedTrackCache = new Map<string, BakedTrackSurface>();

export function getBakedTrackCacheSize(): number {
  return bakedTrackCache.size;
}

export function clearBakedTrackCache(): void {
  for (const entry of bakedTrackCache.values()) {
    entry.canvas.width = 0;
    entry.canvas.height = 0;
  }
  bakedTrackCache.clear();
}

function computeTrackWorldBounds(track: TrackDefinition): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pad = track.roadWidth + track.barrierMargin + 420;
  for (const s of track.samples) {
    if (s.x - pad < minX) minX = s.x - pad;
    if (s.y - pad < minY) minY = s.y - pad;
    if (s.x + pad > maxX) maxX = s.x + pad;
    if (s.y + pad > maxY) maxY = s.y + pad;
  }

  for (const z of track.zones) {
    if (z.x - 120 < minX) minX = z.x - 120;
    if (z.y - 120 < minY) minY = z.y - 120;
    if (z.x + z.width + 120 > maxX) maxX = z.x + z.width + 120;
    if (z.y + z.height + 120 > maxY) maxY = z.y + z.height + 120;
  }

  return {
    minX: Math.floor(minX),
    minY: Math.floor(minY),
    maxX: Math.ceil(maxX),
    maxY: Math.ceil(maxY),
  };
}

/**
 * Pre-renders the entire static circuit environment (biome terrain contours, structured
 * environment zones, runoff verges, 3D-shaded barrier walls, FIA apex kerbs, multi-layer
 * asphalt with darkened racing-line groove, bridge decks, tunnel ribs, lane markings, and
 * starting grid slots) into an offscreen canvas once per track.
 *
 * Uses a 0.5 px/unit pixel-art bake scale and a 3-track LRU cache that immediately zeroes
 * evicted canvas backing stores so mobile Safari/Chrome GPU memory remains bounded.
 */
export function getOrBakeTrackSurface(track: TrackDefinition): BakedTrackSurface {
  const cached = bakedTrackCache.get(track.id);
  if (cached) {
    bakedTrackCache.delete(track.id);
    bakedTrackCache.set(track.id, cached);
    return cached;
  }

  while (bakedTrackCache.size >= MAX_BAKED_TRACKS) {
    const oldestKey = bakedTrackCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = bakedTrackCache.get(oldestKey);
    if (evicted) {
      evicted.canvas.width = 0;
      evicted.canvas.height = 0;
    }
    bakedTrackCache.delete(oldestKey);
  }

  const bounds = computeTrackWorldBounds(track);
  const worldWidth = bounds.maxX - bounds.minX;
  const worldHeight = bounds.maxY - bounds.minY;

  // 0.5 px per world unit reduces offscreen track canvas pixels and bake time by ~42% on mobile while preserving crisp pixel-art texels
  const bakeScale = 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(512, Math.round(worldWidth * bakeScale));
  canvas.height = Math.max(512, Math.round(worldHeight * bakeScale));

  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.save();
  ctx.scale(bakeScale, bakeScale);
  ctx.translate(-bounds.minX, -bounds.minY);

  // 1. Base biome terrain fill
  ctx.fillStyle = track.theme.grassPrimary;
  ctx.fillRect(bounds.minX, bounds.minY, worldWidth, worldHeight);

  // 2. Deliberate topographic terrain bands & circuit-specific biome ground details
  ctx.fillStyle = track.theme.grassSecondary;
  const bandStep = 160;
  for (let y = bounds.minY; y < bounds.maxY; y += bandStep) {
    ctx.fillRect(bounds.minX, y, worldWidth, 56);
  }

  // Circuit-specific terrain texture stratification (pixel-art contour beds, snow drifts, desert strata, forest clearings)
  if (track.id === 'alpine_pass') {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
    for (let y = bounds.minY + 36; y < bounds.maxY; y += 220) {
      for (let x = bounds.minX + 40; x < bounds.maxX; x += 280) {
        ctx.fillRect(x, y, 160, 28);
        ctx.fillRect(x + 24, y + 28, 96, 14);
      }
    }
  } else if (track.id === 'desert_run') {
    ctx.fillStyle = 'rgba(124, 45, 18, 0.24)';
    for (let y = bounds.minY + 48; y < bounds.maxY; y += 200) {
      ctx.fillRect(bounds.minX, y, worldWidth, 24);
    }
  } else if (track.id === 'forest_circuit') {
    ctx.fillStyle = 'rgba(34, 197, 94, 0.12)';
    for (let y = bounds.minY + 60; y < bounds.maxY; y += 210) {
      for (let x = bounds.minX + 60; x < bounds.maxX; x += 240) {
        ctx.fillRect(x, y, 110, 48);
      }
    }
  } else if (track.id === 'grand_prix_circuit') {
    // FIA stadium mowed grass stripes
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let x = bounds.minX; x < bounds.maxX; x += 140) {
      ctx.fillRect(x, bounds.minY, 70, worldHeight);
    }
  }

  // 3. Art-directed biome EnvironmentZones (Ocean water, sandy beaches, city blocks, dock aprons, canyon strata)
  for (const zone of track.zones) {
    ctx.save();
    if (zone.type === 'water') {
      ctx.fillStyle = track.isNight ? '#061222' : '#0369a1';
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
      // Shallow coastal shelf border
      ctx.strokeStyle = track.isNight ? '#0284c7' : '#0ea5e9';
      ctx.lineWidth = 18;
      ctx.strokeRect(zone.x + 9, zone.y + 9, zone.width - 18, zone.height - 18);
      // Crisp pixel wave crests
      ctx.fillStyle = track.isNight ? 'rgba(56, 189, 248, 0.35)' : 'rgba(186, 230, 253, 0.55)';
      for (let wy = zone.y + 44; wy < zone.y + zone.height - 44; wy += 84) {
        for (let wx = zone.x + 44; wx < zone.x + zone.width - 44; wx += 116) {
          const shift = ((wy / 84) % 2) * 38;
          ctx.fillRect(wx + shift, wy, 26, 4);
          ctx.fillRect(wx + shift + 8, wy + 6, 14, 3);
        }
      }
    } else if (zone.type === 'sand_beach') {
      ctx.fillStyle = '#d97706';
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(zone.x + 14, zone.y + 14, zone.width - 28, zone.height - 28);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(zone.x + 28, zone.y + 28, zone.width - 56, zone.height - 56);
    } else if (zone.type === 'city_plaza') {
      ctx.fillStyle = '#0d1424';
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
      // Structured urban block paving grid + neon reflection strips
      ctx.fillStyle = '#131c31';
      for (let py = zone.y + 24; py < zone.y + zone.height - 48; py += 120) {
        for (let px = zone.x + 24; px < zone.x + zone.width - 48; px += 140) {
          ctx.fillRect(px, py, 112, 92);
          ctx.fillStyle = (px + py) % 280 === 0 ? 'rgba(34, 211, 238, 0.16)' : 'rgba(244, 63, 94, 0.14)';
          ctx.fillRect(px + 8, py + 8, 96, 6);
          ctx.fillStyle = '#131c31';
        }
      }
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 6;
      ctx.strokeRect(zone.x, zone.y, zone.width, zone.height);
    } else if (zone.type === 'dock_apron') {
      ctx.fillStyle = track.isNight ? '#111827' : '#334155';
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
      // Concrete dockyard slab expansion joints & container bay markings
      ctx.strokeStyle = track.isNight ? '#1e293b' : '#475569';
      ctx.lineWidth = 3;
      for (let gx = zone.x + 120; gx < zone.x + zone.width; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, zone.y);
        ctx.lineTo(gx, zone.y + zone.height);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.38)';
      ctx.lineWidth = 6;
      ctx.strokeRect(zone.x + 10, zone.y + 10, zone.width - 20, zone.height - 20);
    } else if (zone.type === 'canyon_rock') {
      ctx.fillStyle = '#7c2d12';
      ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
      ctx.fillStyle = '#9a3412';
      ctx.fillRect(zone.x + 22, zone.y + 22, zone.width - 44, zone.height - 44);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(zone.x + 48, zone.y + 48, zone.width - 96, zone.height - 96);
    }
    ctx.restore();
  }

  const samples = track.samples;
  const n = samples.length;

  const traceFullCenterline = () => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const barrierHalfW = track.roadWidth + track.barrierMargin;

  // 4. Outer terrain shadow & barrier wall base
  traceFullCenterline();
  ctx.lineWidth = barrierHalfW * 2 + 22;
  ctx.strokeStyle = 'rgba(6, 9, 15, 0.55)';
  ctx.stroke();

  traceFullCenterline();
  ctx.lineWidth = barrierHalfW * 2 + 12;
  ctx.strokeStyle = track.theme.barrierPrimary;
  ctx.stroke();

  // Alternating barrier cap blocks for authentic motorsport wall definition
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) {
    const s1 = samples[i];
    const s2 = samples[(i + 1) % n];
    const w = barrierHalfW + 3;
    ctx.moveTo(s1.x - s1.nx * w, s1.y - s1.ny * w);
    ctx.lineTo(s2.x - s2.nx * w, s2.y - s2.ny * w);
    ctx.moveTo(s1.x + s1.nx * w, s1.y + s1.ny * w);
    ctx.lineTo(s2.x + s2.nx * w, s2.y + s2.ny * w);
  }
  ctx.lineWidth = 6;
  ctx.strokeStyle = track.theme.barrierSecondary;
  ctx.stroke();

  // 5. Trackside run-off verge inside the barrier walls
  traceFullCenterline();
  ctx.lineWidth = barrierHalfW * 2 - 4;
  ctx.strokeStyle = track.theme.grassSecondary;
  ctx.stroke();

  // Circuit-specific FIA / Urban / Alpine run-off shoulder detailing
  if (track.id === 'grand_prix_circuit') {
    traceFullCenterline();
    ctx.lineWidth = (track.roadWidth + 26) * 2;
    ctx.strokeStyle = 'rgba(30, 58, 138, 0.55)';
    ctx.stroke();
  } else if (track.id === 'alpine_pass') {
    traceFullCenterline();
    ctx.lineWidth = (track.roadWidth + 24) * 2;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.stroke();
  }

  // Gravel trap / verge transition strip bordering the road
  traceFullCenterline();
  ctx.lineWidth = (track.roadWidth + 18) * 2;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.stroke();

  // 6. FIA-style alternating corner rumble kerbs
  const kerbOffset = track.roadWidth + 4;
  const kerbThickness = 14;

  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) {
    const s1 = samples[i];
    const s2 = samples[(i + 1) % n];
    if (s1.hasLeftKerb) {
      ctx.moveTo(s1.x - s1.nx * kerbOffset, s1.y - s1.ny * kerbOffset);
      ctx.lineTo(s2.x - s2.nx * kerbOffset, s2.y - s2.ny * kerbOffset);
    }
    if (s1.hasRightKerb) {
      ctx.moveTo(s1.x + s1.nx * kerbOffset, s1.y + s1.ny * kerbOffset);
      ctx.lineTo(s2.x + s2.nx * kerbOffset, s2.y + s2.ny * kerbOffset);
    }
  }
  ctx.lineWidth = kerbThickness;
  ctx.strokeStyle = track.theme.kerbRed;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 1; i < n; i += 2) {
    const s1 = samples[i];
    const s2 = samples[(i + 1) % n];
    if (s1.hasLeftKerb) {
      ctx.moveTo(s1.x - s1.nx * kerbOffset, s1.y - s1.ny * kerbOffset);
      ctx.lineTo(s2.x - s2.nx * kerbOffset, s2.y - s2.ny * kerbOffset);
    }
    if (s1.hasRightKerb) {
      ctx.moveTo(s1.x + s1.nx * kerbOffset, s1.y + s1.ny * kerbOffset);
      ctx.lineTo(s2.x + s2.nx * kerbOffset, s2.y + s2.ny * kerbOffset);
    }
  }
  ctx.lineWidth = kerbThickness;
  ctx.strokeStyle = track.theme.kerbWhite;
  ctx.stroke();

  // 7. Continuous Asphalt Road Surface & Crisp Painted Track-Limit Lines
  ctx.lineCap = 'round';
  traceFullCenterline();
  ctx.lineWidth = track.roadWidth * 2 + 2;
  ctx.strokeStyle = '#090d16';
  ctx.stroke();

  traceFullCenterline();
  ctx.lineWidth = track.roadWidth * 2 - 2;
  ctx.strokeStyle = track.isNight ? track.theme.accentGlow : '#e2e8f0';
  ctx.stroke();

  traceFullCenterline();
  ctx.lineWidth = track.roadWidth * 2 - 10;
  ctx.strokeStyle = track.theme.asphaltPrimary;
  ctx.stroke();

  // Inner worn racing-line tarmac shading for realistic circuit depth
  traceFullCenterline();
  ctx.lineWidth = track.roadWidth * 1.15;
  ctx.strokeStyle = track.theme.asphaltSecondary;
  ctx.stroke();

  // 8. Wet-Asphalt Specular Highlights on Night / Rain Circuits
  if (track.isWet || track.isNight) {
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let i = 0; i < n; i += 5) {
      const s1 = samples[i];
      const s2 = samples[(i + 2) % n];
      const lat = ((i % 3) - 1) * (track.roadWidth * 0.42);
      ctx.moveTo(s1.x + s1.nx * lat, s1.y + s1.ny * lat);
      ctx.lineTo(s2.x + s2.nx * lat, s2.y + s2.ny * lat);
    }
    ctx.lineWidth = 8;
    ctx.strokeStyle =
      track.id === 'neon_metropolis'
        ? 'rgba(34, 211, 238, 0.14)'
        : 'rgba(249, 115, 22, 0.14)';
    ctx.stroke();
  }

  // 9. Bridge Deck Guardrails & Tunnel Portal Ribs
  ctx.beginPath();
  let hasBridge = false;
  for (let i = 0; i < n; i++) {
    const s1 = samples[i];
    if (!s1.isBridge) continue;
    hasBridge = true;
    const s2 = samples[(i + 1) % n];
    const railW = track.roadWidth + 10;
    ctx.moveTo(s1.x - s1.nx * railW, s1.y - s1.ny * railW);
    ctx.lineTo(s2.x - s2.nx * railW, s2.y - s2.ny * railW);
    ctx.moveTo(s1.x + s1.nx * railW, s1.y + s1.ny * railW);
    ctx.lineTo(s2.x + s2.nx * railW, s2.y + s2.ny * railW);
  }
  if (hasBridge) {
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();
  }

  ctx.beginPath();
  let hasTunnel = false;
  for (let i = 0; i < n; i += 3) {
    const s = samples[i];
    if (!s.isTunnel) continue;
    hasTunnel = true;
    const w = track.roadWidth + 16;
    ctx.moveTo(s.x - s.nx * w, s.y - s.ny * w);
    ctx.lineTo(s.x + s.nx * w, s.y + s.ny * w);
  }
  if (hasTunnel) {
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.stroke();
  }

  // 10. Center lane dashes & braking zone markers
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 0; i < n; i += 4) {
    const s1 = samples[i];
    const s2 = samples[(i + 2) % n];
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
  }
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
  ctx.stroke();

  // Painted roadside braking zone strips approaching high-curvature corners
  ctx.fillStyle = track.theme.accentGlow;
  for (let i = 0; i < n; i += 6) {
    const ahead = samples[(i + 6) % n];
    if (Math.abs(ahead.curvature) > 0.00075 && Math.abs(samples[i].curvature) < 0.00045) {
      const s = samples[i];
      const outerSide = ahead.curvature > 0 ? -1 : 1;
      const bx = s.x + s.nx * outerSide * (track.roadWidth + 14);
      const by = s.y + s.ny * outerSide * (track.roadWidth + 14);
      ctx.fillRect(bx - 5, by - 5, 10, 10);
    }
  }

  // 11. Starting Grid Slots painted behind Sample 0
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
  ctx.lineWidth = 3;
  for (let slot = 0; slot < 4; slot++) {
    const sampleIdx = (n - (4 + slot * 4)) % n;
    const s = samples[sampleIdx];
    const side = slot % 2 === 0 ? -1 : 1;
    const lat = side * (track.roadWidth * 0.36);
    const gx = s.x + s.nx * lat;
    const gy = s.y + s.ny * lat;
    const angle = Math.atan2(s.ty, s.tx);

    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(18, -14);
    ctx.lineTo(24, -14);
    ctx.lineTo(24, 14);
    ctx.lineTo(18, 14);
    ctx.stroke();
    ctx.restore();
  }

  // 12. Checkered Start / Finish Line & Overhead Gantry Shadow at Sample 0
  const startSample = samples[0];
  const startAngle = Math.atan2(startSample.ty, startSample.tx);
  ctx.save();
  ctx.translate(startSample.x, startSample.y);
  ctx.rotate(startAngle);

  const checkerSize = 12;
  const cols = 3;
  const rows = Math.floor(((track.roadWidth - 6) * 2) / checkerSize);
  const startY = -(rows * checkerSize) * 0.5;

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = (c + r) % 2 === 0 ? '#f8fafc' : '#090d16';
      ctx.fillRect(
        -cols * checkerSize * 0.5 + c * checkerSize,
        startY + r * checkerSize,
        checkerSize,
        checkerSize
      );
    }
  }
  ctx.restore();

  ctx.restore();

  const baked: BakedTrackSurface = {
    trackId: track.id,
    canvas,
    worldMinX: bounds.minX,
    worldMinY: bounds.minY,
    worldWidth,
    worldHeight,
  };
  bakedTrackCache.set(track.id, baked);
  return baked;
}

/**
 * Renders lightweight 2D parallax atmospheric layers & animated world-space trackside
 * details (moving water ripples, pulsing neon/beacon pools, drifting 2D parallax clouds)
 * without obscuring the racing surface.
 */
function renderAnimatedTrackDetailsInWorld(
  ctx: CanvasRenderingContext2D,
  track: TrackDefinition,
  camera: CameraState,
  timeSec: number
): void {
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4);
  const waveOffset = (timeSec * 28) % 84;

  // 1. Animated water ripples inside visible water zones
  for (const zone of track.zones) {
    if (zone.type === 'water') {
      if (
        camera.x + 1200 < zone.x ||
        camera.x - 1200 > zone.x + zone.width ||
        camera.y + 1200 < zone.y ||
        camera.y - 1200 > zone.y + zone.height
      ) {
        continue;
      }
      ctx.fillStyle = track.isNight
        ? `rgba(56, 189, 248, ${(0.22 + pulse * 0.16).toFixed(2)})`
        : `rgba(224, 242, 254, ${(0.35 + pulse * 0.2).toFixed(2)})`;
      for (let wy = zone.y + 60; wy < zone.y + zone.height - 60; wy += 120) {
        for (let wx = zone.x + 60; wx < zone.x + zone.width - 60; wx += 150) {
          const animX = wx + waveOffset * (wy % 240 === 0 ? 1 : -1);
          ctx.fillRect(animX, wy, 32, 4);
        }
      }
    }
  }

  // 2. Pulsing night neon/floodlight road reflection pools & corner warning beacons
  const samples = track.samples;
  const n = samples.length;
  const step = track.isNight ? 10 : 18;
  for (let i = 0; i < n; i += step) {
    const s = samples[i];
    if (Math.abs(s.x - camera.x) > 950 || Math.abs(s.y - camera.y) > 950) continue;

    if (track.isNight) {
      const side = i % 20 === 0 ? 1 : -1;
      const poolX = s.x + s.nx * side * (track.roadWidth * 0.62);
      const poolY = s.y + s.ny * side * (track.roadWidth * 0.62);
      const localPulse = 0.45 + 0.55 * Math.sin(timeSec * 4.2 + i * 0.7);
      ctx.fillStyle =
        track.id === 'neon_metropolis'
          ? i % 20 === 0
            ? `rgba(34, 211, 238, ${(0.1 + localPulse * 0.1).toFixed(2)})`
            : `rgba(244, 63, 94, ${(0.1 + localPulse * 0.1).toFixed(2)})`
          : `rgba(251, 146, 60, ${(0.11 + localPulse * 0.1).toFixed(2)})`;
      ctx.fillRect(poolX - 18, poolY - 18, 36, 36);
    } else if (Math.abs(s.curvature) > 0.00075) {
      // Animated corner marshal / kerb warning beacon on sharp bends
      const outerSide = s.curvature > 0 ? -1 : 1;
      const bx = s.x + s.nx * outerSide * (track.roadWidth + track.barrierMargin + 4);
      const by = s.y + s.ny * outerSide * (track.roadWidth + track.barrierMargin + 4);
      const flash = Math.sin(timeSec * 6.5 + i) > 0;
      ctx.fillStyle = flash ? '#facc15' : '#ea580c';
      ctx.fillRect(bx - 4, by - 4, 8, 8);
    }
  }
}

/**
 * Renders subtle 2D parallax cloud/mist shadow bands across the outer terrain
 * that shift at a fraction of camera translation for 2.5D environmental depth.
 */
export function renderParallaxAtmosphereLayer(
  ctx: CanvasRenderingContext2D,
  track: TrackDefinition,
  camera: CameraState,
  viewportW: number,
  viewportH: number,
  timeSec: number
): void {
  ctx.save();
  const driftX = (camera.x * 0.18 + timeSec * 14) % 320;
  const driftY = (camera.y * 0.14 + timeSec * 8) % 240;

  if (track.isNight) {
    // Subtle city/harbour searchlight & atmospheric haze beams in outer margin
    ctx.fillStyle =
      track.id === 'neon_metropolis'
        ? 'rgba(34, 211, 238, 0.035)'
        : 'rgba(249, 115, 22, 0.035)';
  } else if (track.id === 'desert_run') {
    ctx.fillStyle = 'rgba(251, 191, 36, 0.04)';
  } else {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.035)';
  }

  for (let y = -driftY; y < viewportH + 120; y += 240) {
    for (let x = -driftX; x < viewportW + 160; x += 320) {
      ctx.fillRect(x, y, 140, 28);
      ctx.fillRect(x + 28, y + 28, 84, 16);
    }
  }
  ctx.restore();
}

/**
 * Renders the continuous 2.5D racing circuit using the pre-baked static track surface
 * plus animated 2D environmental layers, dynamic checkpoint gates, and persistent tire skidmarks.
 */
export function renderContinuousTrack(
  ctx: CanvasRenderingContext2D,
  track: TrackDefinition,
  camera: CameraState,
  skidmarks: Skidmark[],
  viewportW: number,
  viewportH: number,
  showCheckpointGates = false,
  timeSec = 0
): void {
  // 1. Fill base biome terrain field outside world bounds
  ctx.fillStyle = track.theme.grassPrimary;
  ctx.fillRect(0, 0, viewportW, viewportH);

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  const centerX = viewportW * 0.5 + camera.shakeOffsetX;
  const centerY = viewportH * 0.56 + camera.shakeOffsetY;
  ctx.translate(centerX, centerY);
  ctx.scale(camera.zoom, camera.zoom * camera.pitchScale);
  ctx.rotate(-camera.yaw);
  ctx.translate(-camera.x, -camera.y);

  // 2. Blit only the visible camera region of the pre-baked static track surface aligned to texel boundaries
  const baked = getOrBakeTrackSurface(track);
  const viewHalfW = viewportW / (2 * Math.max(0.4, camera.zoom));
  const viewHalfH = viewportH / (2 * Math.max(0.4, camera.zoom * camera.pitchScale));
  const viewRadius = Math.hypot(viewHalfW, viewHalfH) + 140;

  const clipWorldMinX = Math.max(baked.worldMinX, camera.x - viewRadius);
  const clipWorldMinY = Math.max(baked.worldMinY, camera.y - viewRadius);
  const clipWorldMaxX = Math.min(baked.worldMinX + baked.worldWidth, camera.x + viewRadius);
  const clipWorldMaxY = Math.min(baked.worldMinY + baked.worldHeight, camera.y + viewRadius);

  const scaleX = baked.canvas.width / baked.worldWidth;
  const scaleY = baked.canvas.height / baked.worldHeight;

  const sx = Math.max(0, Math.floor((clipWorldMinX - baked.worldMinX) * scaleX));
  const sy = Math.max(0, Math.floor((clipWorldMinY - baked.worldMinY) * scaleY));
  const ex = Math.min(baked.canvas.width, Math.ceil((clipWorldMaxX - baked.worldMinX) * scaleX));
  const ey = Math.min(baked.canvas.height, Math.ceil((clipWorldMaxY - baked.worldMinY) * scaleY));
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw > 0 && sh > 0) {
    const dx = baked.worldMinX + sx / scaleX;
    const dy = baked.worldMinY + sy / scaleY;
    const dw = sw / scaleX;
    const dh = sh / scaleY;
    ctx.drawImage(baked.canvas, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  // 2b. Animated 2D world-space environmental details (water waves, neon reflection pools, corner beacons)
  renderAnimatedTrackDetailsInWorld(ctx, track, camera, timeSec);

  // 3. Optional Checkpoint Arch Lines on Road
  if (showCheckpointGates) {
    const samples = track.samples;
    ctx.beginPath();
    for (let c = 1; c < track.checkpoints.length; c++) {
      const cp = track.checkpoints[c];
      const s = samples[cp.sampleIndex];
      ctx.moveTo(s.x - s.nx * track.roadWidth, s.y - s.ny * track.roadWidth);
      ctx.lineTo(s.x + s.nx * track.roadWidth, s.y + s.ny * track.roadWidth);
    }
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.stroke();
  }

  // 4. Batched persistent tire skidmarks (frustum-culled to camera vicinity)
  if (skidmarks.length > 0) {
    const cullRadius = 1100;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < skidmarks.length; i++) {
      const sk = skidmarks[i];
      if (sk.alpha <= 0.05) continue;
      if (
        Math.abs(sk.x1 - camera.x) > cullRadius ||
        Math.abs(sk.y1 - camera.y) > cullRadius
      ) {
        continue;
      }
      ctx.moveTo(sk.x1, sk.y1);
      ctx.lineTo(sk.x2, sk.y2);
    }
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.58)';
    ctx.stroke();
  }

  ctx.restore();
}
