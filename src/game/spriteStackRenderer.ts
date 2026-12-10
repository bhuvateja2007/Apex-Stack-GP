import {
  PropType,
  SceneryProp,
  VehicleCustomization,
  VehicleSpec,
  VehicleState,
} from './types';

export interface CachedVehicleSlices {
  cacheKey: string;
  normalSlices: HTMLCanvasElement[];
  brakeSlices: HTMLCanvasElement[];
  shadedSlices: HTMLCanvasElement[];
  width: number;
  height: number;
}

export interface CachedPropSlices {
  type: PropType;
  slices: HTMLCanvasElement[];
  width: number;
  height: number;
  sliceStep: number;
}

const vehicleCache = new Map<string, CachedVehicleSlices>();
const propCache = new Map<PropType, CachedPropSlices>();

function getEffectivePalette(
  spec: VehicleSpec,
  custom?: VehicleCustomization
): VehicleSpec['palette'] {
  if (!custom) return spec.palette;
  return {
    ...spec.palette,
    bodyPrimary: custom.paintPrimary || spec.palette.bodyPrimary,
    bodySecondary: custom.paintSecondary || spec.palette.bodySecondary,
    rim: custom.rimColor || spec.palette.rim,
  };
}

function resolveTokenColor(
  token: string,
  x: number,
  y: number,
  z: number,
  palette: VehicleSpec['palette'],
  custom: VehicleCustomization | undefined,
  isBraking: boolean,
  darken: boolean
): string | null {
  if (token === '.') return null;
  if (token === 'S') return 'rgba(6, 9, 15, 0.55)';

  // Apply custom livery patterns onto primary/secondary body tokens ('P' / '2')
  const livery = custom?.livery || 'classic_stripe';
  let effectiveToken = token;
  if ((token === 'P' || token === '2') && z >= 4) {
    if (livery === 'twin_rally') {
      effectiveToken = y === 6 || y === 11 ? '2' : 'P';
    } else if (livery === 'two_tone') {
      effectiveToken = x >= 19 || z <= 4 ? '2' : 'P';
    } else if (livery === 'apex_pro') {
      effectiveToken = (x + y) % 7 === 0 || y === 8 || y === 9 ? '2' : 'P';
    }
  }

  switch (effectiveToken) {
    case 'P':
      return darken ? palette.bodyDark : palette.bodyPrimary;
    case '2':
      return palette.bodySecondary;
    case 'D':
      return palette.bodyDark;
    case 'A':
      return palette.accent;
    case 'W':
      return palette.window;
    case 'G':
      return palette.windowHighlight;
    case 'T':
      return palette.tire;
    case 'R':
      return palette.rim;
    case 'H':
      return palette.headlight;
    case 'L':
      return isBraking ? '#ff3b3b' : palette.taillight;
    case 'I':
      return palette.interior;
    case 'C':
      return '#111827';
    default:
      return palette.bodyPrimary;
  }
}

function buildSliceCanvas(
  grid: string[][],
  z: number,
  palette: VehicleSpec['palette'],
  custom: VehicleCustomization | undefined,
  isBraking: boolean,
  darken: boolean,
  isTopHighlight: boolean
): HTMLCanvasElement {
  const rows = grid.length;
  const cols = grid[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const token = grid[y][x];
      const color = resolveTokenColor(token, x, y, z, palette, custom, isBraking, darken);
      if (!color) continue;

      const isEdge =
        y === 0 ||
        y === rows - 1 ||
        x === 0 ||
        x === cols - 1 ||
        grid[y - 1]?.[x] === '.' ||
        grid[y + 1]?.[x] === '.' ||
        grid[y]?.[x - 1] === '.' ||
        grid[y]?.[x + 1] === '.';

      if (token === 'S') {
        // Multi-ring ambient occlusion contact shadow (darker core, softer outer penumbra)
        ctx.fillStyle = isEdge ? 'rgba(6, 9, 15, 0.34)' : 'rgba(6, 9, 15, 0.64)';
        ctx.fillRect(x, y, 1, 1);
        continue;
      }

      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);

      if (isEdge) {
        if (darken) {
          ctx.fillStyle = 'rgba(6, 9, 15, 0.38)';
          ctx.fillRect(x, y, 1, 1);
        } else if (token !== 'H' && token !== 'L' && token !== 'G') {
          // Crisp dark panel outline on outer perimeter for defined pixel-art silhouette
          ctx.fillStyle = 'rgba(9, 13, 22, 0.24)';
          ctx.fillRect(x, y, 1, 1);
        }
      } else if (isTopHighlight && (token === 'P' || token === '2')) {
        // Directional top-front specular sheen on upper bodywork
        const isLitSide = y <= Math.floor(rows * 0.45) || x >= Math.floor(cols * 0.65);
        ctx.fillStyle = isLitSide ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return canvas;
}

export function getOrBuildVehicleSlices(
  spec: VehicleSpec,
  custom?: VehicleCustomization
): CachedVehicleSlices {
  const cacheKey = custom
    ? `${spec.id}_${custom.paintPrimary}_${custom.paintSecondary}_${custom.rimColor}_${custom.livery}`
    : spec.id;

  const existing = vehicleCache.get(cacheKey);
  if (existing) return existing;

  const palette = getEffectivePalette(spec, custom);
  const normalSlices: HTMLCanvasElement[] = [];
  const brakeSlices: HTMLCanvasElement[] = [];
  const shadedSlices: HTMLCanvasElement[] = [];

  for (let z = 0; z < spec.slices.length; z++) {
    const grid = spec.slices[z];
    const isTop = z >= 12 || z === 6;
    normalSlices.push(buildSliceCanvas(grid, z, palette, custom, false, false, isTop));
    brakeSlices.push(buildSliceCanvas(grid, z, palette, custom, true, false, isTop));
    shadedSlices.push(buildSliceCanvas(grid, z, palette, custom, false, true, false));
  }

  const cached: CachedVehicleSlices = {
    cacheKey,
    normalSlices,
    brakeSlices,
    shadedSlices,
    width: spec.slices[0][0].length,
    height: spec.slices[0].length,
  };
  vehicleCache.set(cacheKey, cached);
  return cached;
}

/**
 * Builds 2.5D stacked pixel-art slices for all 18 biome scenery props across the 8 maps
 */
export function getOrBuildPropSlices(type: PropType): CachedPropSlices {
  const existing = propCache.get(type);
  if (existing) return existing;

  const slices: HTMLCanvasElement[] = [];
  let width = 16;
  let height = 16;
  let sliceStep = 2.4;

  if (type === 'pine_tree' || type === 'snow_pine') {
    width = 18;
    height = 18;
    sliceStep = 2.8;
    const isSnow = type === 'snow_pine';
    for (let z = 0; z < 12; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      const cx = 9;
      const cy = 9;

      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.45)';
        ctx.fillRect(cx - 6, cy - 6, 12, 12);
      } else if (z <= 2) {
        ctx.fillStyle = z === 1 ? '#451a03' : '#78350f';
        ctx.fillRect(cx - 2, cy - 2, 4, 4);
      } else {
        const radius = Math.max(2, Math.round(7 - (z - 3) * 0.65));
        ctx.fillStyle = isSnow
          ? z % 2 === 0
            ? '#1e3a3a'
            : '#334155'
          : z % 2 === 0
            ? '#14532d'
            : '#166534';
        for (let y = -radius; y <= radius; y++) {
          for (let x = -radius; x <= radius; x++) {
            if (Math.abs(x) + Math.abs(y) <= radius + 2) {
              ctx.fillRect(cx + x, cy + y, 1, 1);
            }
          }
        }
        ctx.fillStyle = isSnow ? '#e2e8f0' : '#22c55e';
        ctx.fillRect(
          cx - radius + 1,
          cy - radius + 1,
          Math.max(1, radius - 1),
          Math.max(1, radius - 1)
        );
      }
      slices.push(c);
    }
  } else if (type === 'palm_tree') {
    width = 22;
    height = 22;
    sliceStep = 2.7;
    for (let z = 0; z < 11; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      const cx = 11 + Math.round(Math.sin(z * 0.3) * 1.5);
      const cy = 11;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.38)';
        ctx.fillRect(7, 7, 9, 9);
      } else if (z <= 7) {
        ctx.fillStyle = z % 2 === 0 ? '#92400e' : '#b45309';
        ctx.fillRect(cx - 1, cy - 1, 3, 3);
      } else {
        // Radial palm fronds
        ctx.fillStyle = z === 10 ? '#4ade80' : '#16a34a';
        const span = z === 9 ? 8 : 6;
        ctx.fillRect(cx - span, cy - 2, span * 2, 4);
        ctx.fillRect(cx - 2, cy - span, 4, span * 2);
      }
      slices.push(c);
    }
  } else if (type === 'cactus_saguaro') {
    width = 14;
    height = 14;
    sliceStep = 2.4;
    for (let z = 0; z < 10; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.35)';
        ctx.fillRect(3, 3, 8, 8);
      } else {
        ctx.fillStyle = '#15803d';
        ctx.fillRect(5, 5, 4, 4);
        if (z >= 4 && z <= 7) {
          ctx.fillRect(2, 5, 10, 3);
        }
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(6, 6, 1, 1);
      }
      slices.push(c);
    }
  } else if (type === 'neon_tower') {
    width = 26;
    height = 26;
    sliceStep = 3.4;
    for (let z = 0; z < 14; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(1, 1, 24, 24);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(2, 2, 22, 22);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(3, 3, 20, 20);
        // Neon trim bands & lit skyscraper windows
        const neonColor = z % 3 === 0 ? '#22d3ee' : z % 2 === 0 ? '#f43f5e' : '#eab308';
        if (z === 6 || z === 11 || z === 13) {
          ctx.fillStyle = neonColor;
          ctx.fillRect(2, 2, 22, 2);
          ctx.fillRect(2, 22, 22, 2);
        } else {
          ctx.fillStyle = '#38bdf8';
          for (let wx = 4; wx <= 18; wx += 4) {
            ctx.fillRect(wx, 2, 2, 2);
            ctx.fillRect(wx, 22, 2, 2);
          }
        }
      }
      slices.push(c);
    }
  } else if (type === 'shipping_container') {
    width = 28;
    height = 14;
    sliceStep = 2.3;
    for (let z = 0; z < 8; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(1, 1, 26, 12);
      } else {
        const isUpperContainer = z >= 5;
        ctx.fillStyle = isUpperContainer ? '#0284c7' : '#dc2626';
        ctx.fillRect(2, 2, 24, 10);
        // Corrugated steel ribs
        ctx.fillStyle = isUpperContainer ? '#38bdf8' : '#f87171';
        for (let rx = 4; rx <= 22; rx += 3) {
          ctx.fillRect(rx, 2, 1, 10);
        }
      }
      slices.push(c);
    }
  } else if (type === 'harbor_crane') {
    width = 24;
    height = 24;
    sliceStep = 3.2;
    for (let z = 0; z < 12; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(4, 4, 16, 16);
      } else if (z <= 8) {
        // Steel gantry legs
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(4, 4, 3, 3);
        ctx.fillRect(17, 4, 3, 3);
        ctx.fillRect(4, 17, 3, 3);
        ctx.fillRect(17, 17, 3, 3);
      } else {
        // Upper crane boom & cabin
        ctx.fillStyle = '#eab308';
        ctx.fillRect(2, 8, 20, 8);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(8, 10, 8, 4);
      }
      slices.push(c);
    }
  } else if (type === 'sandstone_mesa' || type === 'alpine_rock') {
    width = 22;
    height = 22;
    sliceStep = 2.6;
    const isMesa = type === 'sandstone_mesa';
    for (let z = 0; z < 9; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.fillRect(2, 2, 18, 18);
      } else {
        const shrink = Math.floor(z * 0.6);
        ctx.fillStyle = isMesa
          ? z % 2 === 0
            ? '#9a3412'
            : '#c2410c'
          : z >= 7
            ? '#f8fafc'
            : '#64748b';
        ctx.fillRect(2 + shrink, 2 + shrink, 18 - shrink * 2, 18 - shrink * 2);
      }
      slices.push(c);
    }
  } else if (type === 'street_light') {
    width = 12;
    height = 12;
    sliceStep = 2.6;
    for (let z = 0; z < 10; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.fillRect(1, 1, 10, 10);
      } else if (z < 9) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(5, 5, 2, 2);
      } else {
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(4, 4, 5, 4);
      }
      slices.push(c);
    }
  } else if (type === 'wooden_fence') {
    width = 20;
    height = 8;
    sliceStep = 1.8;
    for (let z = 0; z < 5; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = z % 2 === 0 ? '#78350f' : '#92400e';
      if (z === 2 || z === 4) {
        ctx.fillRect(1, 2, 18, 3);
      } else {
        ctx.fillRect(2, 2, 3, 3);
        ctx.fillRect(15, 2, 3, 3);
      }
      slices.push(c);
    }
  } else if (type === 'beach_cabana') {
    width = 20;
    height = 20;
    sliceStep = 2.4;
    for (let z = 0; z < 8; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(2, 2, 16, 16);
      } else if (z <= 5) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(3, 3, 14, 14);
      } else {
        for (let px = 2; px < 18; px += 4) {
          ctx.fillStyle = (px / 4) % 2 === 0 ? '#0284c7' : '#f8fafc';
          ctx.fillRect(px, 2, 4, 16);
        }
      }
      slices.push(c);
    }
  } else if (type === 'oak_tree') {
    width = 20;
    height = 20;
    sliceStep = 2.6;
    for (let z = 0; z < 10; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      const cx = 10;
      const cy = 10;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.45)';
        ctx.fillRect(cx - 7, cy - 7, 14, 14);
      } else if (z <= 3) {
        ctx.fillStyle = '#5c2d0c';
        ctx.fillRect(cx - 2, cy - 2, 4, 4);
      } else {
        const rad = z === 4 || z === 9 ? 5 : 7;
        ctx.fillStyle = z >= 7 ? '#15803d' : '#166534';
        ctx.fillRect(cx - rad, cy - rad + 1, rad * 2, rad * 2 - 2);
        ctx.fillRect(cx - rad + 1, cy - rad, rad * 2 - 2, rad * 2);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(cx - rad + 2, cy - rad + 2, rad - 1, rad - 1);
      }
      slices.push(c);
    }
  } else if (type === 'tire_stack') {
    width = 10;
    height = 10;
    sliceStep = 1.8;
    for (let z = 0; z < 6; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.45)';
        ctx.fillRect(1, 1, 8, 8);
      } else {
        const isRed = Math.floor((z - 1) / 2) % 2 === 0;
        ctx.fillStyle = isRed ? '#dc2626' : '#f8fafc';
        ctx.fillRect(1, 2, 8, 6);
        ctx.fillRect(2, 1, 6, 8);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(3, 3, 4, 4);
      }
      slices.push(c);
    }
  } else if (type === 'apex_cone') {
    width = 8;
    height = 8;
    sliceStep = 1.6;
    for (let z = 0; z < 5; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(1, 1, 6, 6);
      } else if (z === 1 || z === 3) {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(2, 2, 4, 4);
      } else if (z === 2) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(2, 2, 4, 4);
      } else {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(3, 3, 2, 2);
      }
      slices.push(c);
    }
  } else if (type === 'grandstand') {
    width = 36;
    height = 20;
    sliceStep = 2.8;
    for (let z = 0; z < 10; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.5)';
        ctx.fillRect(1, 1, 34, 18);
      } else if (z <= 6) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(2, 2, 32, 16);
        const stepY = 2 + z * 2;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(3, stepY, 30, 3);
        const crowdColors = ['#ef4444', '#38bdf8', '#facc15', '#f8fafc', '#22c55e'];
        for (let px = 4; px < 32; px += 3) {
          ctx.fillStyle = crowdColors[(px + z) % crowdColors.length];
          ctx.fillRect(px, stepY + 1, 2, 2);
        }
      } else if (z <= 8) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(3, 2, 2, 2);
        ctx.fillRect(17, 2, 2, 2);
        ctx.fillRect(31, 2, 2, 2);
      } else {
        for (let px = 2; px < 34; px += 4) {
          ctx.fillStyle = (px / 4) % 2 === 0 ? '#dc2626' : '#f8fafc';
          ctx.fillRect(px, 2, 4, 14);
        }
      }
      slices.push(c);
    }
  } else if (type === 'ad_billboard') {
    width = 32;
    height = 12;
    sliceStep = 2.6;
    for (let z = 0; z < 10; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.48)';
        ctx.fillRect(2, 2, 28, 8);
      } else if (z <= 3) {
        // Twin steel support pylons
        ctx.fillStyle = '#475569';
        ctx.fillRect(5, 4, 4, 4);
        ctx.fillRect(23, 4, 4, 4);
      } else {
        // Illuminated motorsport sponsorship board
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(2, 3, 28, 6);
        ctx.fillStyle = z === 4 || z === 9 ? '#f43f5e' : '#f8fafc';
        ctx.fillRect(3, 4, 26, 4);
        if (z >= 6 && z <= 7) {
          ctx.fillStyle = '#0284c7';
          ctx.fillRect(5, 4, 10, 4);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(17, 5, 10, 2);
        }
      }
      slices.push(c);
    }
  } else if (type === 'chevron_sign') {
    width = 16;
    height = 10;
    sliceStep = 2.2;
    for (let z = 0; z < 7; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.4)';
        ctx.fillRect(2, 2, 12, 6);
      } else if (z <= 2) {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(3, 4, 2, 2);
        ctx.fillRect(11, 4, 2, 2);
      } else {
        // High-contrast yellow/black corner chevron sign
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(2, 3, 12, 4);
        ctx.fillStyle = '#facc15';
        const shift = z % 2 === 0 ? 0 : 2;
        ctx.fillRect(3 + shift, 3, 3, 4);
        ctx.fillRect(9 + shift, 3, 3, 4);
      }
      slices.push(c);
    }
  } else if (type === 'spectator_stand') {
    width = 28;
    height = 16;
    sliceStep = 2.5;
    for (let z = 0; z < 8; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.46)';
        ctx.fillRect(1, 1, 26, 14);
      } else if (z <= 5) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(2, 2, 24, 12);
        const rowY = 2 + z * 2;
        ctx.fillStyle = '#475569';
        ctx.fillRect(3, rowY, 22, 2);
        const fanPalette = ['#38bdf8', '#f43f5e', '#facc15', '#4ade80', '#f8fafc'];
        for (let fx = 4; fx < 24; fx += 3) {
          ctx.fillStyle = fanPalette[(fx + z) % fanPalette.length];
          ctx.fillRect(fx, rowY, 2, 2);
        }
      } else {
        // Team canopy awning
        ctx.fillStyle = z === 7 ? '#f8fafc' : '#0ea5e9';
        ctx.fillRect(2, 2, 24, 10);
      }
      slices.push(c);
    }
  } else if (type === 'floodlight_tower') {
    width = 16;
    height = 16;
    sliceStep = 3.1;
    for (let z = 0; z < 12; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
        ctx.fillRect(1, 1, 14, 14);
      } else if (z <= 9) {
        ctx.fillStyle = z % 2 === 0 ? '#64748b' : '#94a3b8';
        ctx.fillRect(6, 6, 4, 4);
      } else {
        // High-intensity stadium halide light bank
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(2, 5, 12, 6);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(3, 6, 10, 4);
      }
      slices.push(c);
    }
  } else if (type === 'wind_turbine') {
    width = 22;
    height = 22;
    sliceStep = 3.2;
    for (let z = 0; z < 13; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.38)';
        ctx.fillRect(5, 5, 12, 12);
      } else if (z <= 9) {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(9, 9, 4, 4);
      } else if (z === 10) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(7, 8, 8, 6);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(10, 10, 2, 2);
      } else {
        // Aerodynamic rotor blades
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(2, 10, 18, 2);
        ctx.fillRect(10, 2, 2, 18);
      }
      slices.push(c);
    }
  } else {
    // pit_building, control_tower, factory_warehouse
    width = 30;
    height = 18;
    sliceStep = 2.6;
    const total = type === 'control_tower' ? 13 : 9;
    for (let z = 0; z < total; z++) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (z === 0) {
        ctx.fillStyle = 'rgba(6, 9, 15, 0.5)';
        ctx.fillRect(1, 1, 28, 16);
      } else if (z <= 6) {
        ctx.fillStyle = type === 'factory_warehouse' ? '#475569' : '#e2e8f0';
        ctx.fillRect(2, 2, 26, 14);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(4, 14, 6, 2);
        ctx.fillRect(12, 14, 6, 2);
        ctx.fillRect(20, 14, 6, 2);
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(4, 3, 22, 12);
        ctx.fillStyle = type === 'control_tower' ? '#38bdf8' : '#ef4444';
        ctx.fillRect(4, 13, 22, 2);
      }
      slices.push(c);
    }
  }

  const cached: CachedPropSlices = {
    type,
    slices,
    width,
    height,
    sliceStep,
  };
  propCache.set(type, cached);
  return cached;
}

interface CachedCompositeProp {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
  baseWidth: number;
  baseHeight: number;
}

const compositePropCache = new Map<string, CachedCompositeProp>();
const PROP_ANGLE_BUCKETS = 32;
const BASE_PROP_PIXEL_SCALE = 2.4;

function getOrBuildCompositeProp(
  type: PropType,
  relativeAngle: number,
  pitchScale: number
): CachedCompositeProp {
  const normAngle = ((relativeAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const bucket = Math.round((normAngle / (Math.PI * 2)) * PROP_ANGLE_BUCKETS) % PROP_ANGLE_BUCKETS;
  const pitchKey = Math.round(pitchScale * 100);
  const key = `${type}_${bucket}_${pitchKey}`;

  const existing = compositePropCache.get(key);
  if (existing) return existing;

  const cached = getOrBuildPropSlices(type);
  const snappedAngle = (bucket / PROP_ANGLE_BUCKETS) * Math.PI * 2;

  const drawW = cached.width * BASE_PROP_PIXEL_SCALE;
  const drawH = cached.height * BASE_PROP_PIXEL_SCALE;
  const diag = Math.ceil(Math.hypot(drawW, drawH)) + 6;
  const stackHeight = Math.ceil((cached.slices.length - 1) * cached.sliceStep * BASE_PROP_PIXEL_SCALE);

  const canvasW = diag;
  const canvasH = Math.ceil(diag * pitchScale) + stackHeight + 8;
  const anchorX = canvasW * 0.5;
  const anchorY = canvasH - Math.ceil(diag * pitchScale * 0.5) - 4;

  const c = document.createElement('canvas');
  c.width = canvasW;
  c.height = canvasH;
  const cctx = c.getContext('2d')!;
  cctx.imageSmoothingEnabled = false;

  const sinA = Math.sin(snappedAngle);
  const cosA = Math.cos(snappedAngle);

  cctx.save();
  cctx.translate(anchorX, anchorY);
  cctx.scale(1, pitchScale);
  cctx.rotate(snappedAngle);

  for (let z = 0; z < cached.slices.length; z++) {
    const slice = cached.slices[z];
    const hOffset = (z * cached.sliceStep * BASE_PROP_PIXEL_SCALE) / pitchScale;
    const localX = -hOffset * sinA;
    const localY = -hOffset * cosA;
    cctx.drawImage(slice, localX - drawW * 0.5, localY - drawH * 0.5, drawW, drawH);
  }
  cctx.restore();

  const comp: CachedCompositeProp = {
    canvas: c,
    anchorX,
    anchorY,
    baseWidth: canvasW,
    baseHeight: canvasH,
  };
  compositePropCache.set(key, comp);
  return comp;
}

/**
 * Pre-builds composite prop sprites across all 32 camera yaw angle buckets for the
 * distinct prop types present on a track so cornering during a race never triggers
 * synchronous offscreen canvas allocations mid-frame.
 */
export function prewarmTrackPropSprites(props: SceneryProp[], pitchScale: number): void {
  if (typeof document === 'undefined') return;
  const uniqueTypes = new Set<PropType>();
  for (let i = 0; i < props.length; i++) {
    uniqueTypes.add(props[i].type);
  }
  for (const type of uniqueTypes) {
    for (let b = 0; b < PROP_ANGLE_BUCKETS; b++) {
      const angle = (b / PROP_ANGLE_BUCKETS) * Math.PI * 2;
      getOrBuildCompositeProp(type, angle, pitchScale);
    }
  }
}

export function renderSpriteStackedVehicle(
  ctx: CanvasRenderingContext2D,
  vehicle: VehicleState,
  spec: VehicleSpec,
  screenX: number,
  screenY: number,
  cameraYaw: number,
  pitchScale: number,
  zoom: number,
  isNight = false
): void {
  const cached = getOrBuildVehicleSlices(spec, vehicle.customization);
  const vHeading = vehicle.renderHeading ?? vehicle.heading;
  const relativeAngle = vHeading - cameraYaw;
  const isBraking = vehicle.brakeInput > 0.1 || vehicle.handbrakeInput;

  const pixelScale = 2.38 * zoom;
  const sliceVerticalStep = 2.0 * zoom;

  const drawW = cached.width * pixelScale;
  const drawH = cached.height * pixelScale;

  const sinA = Math.sin(relativeAngle);
  const cosA = Math.cos(relativeAngle);
  const invPitch = 1 / pitchScale;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(screenX, screenY);
  ctx.scale(1, pitchScale);
  ctx.rotate(relativeAngle);

  // Render front headlight cones on night maps
  if (isNight) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.16)';
    ctx.beginPath();
    ctx.moveTo(drawW * 0.42, -drawH * 0.25);
    ctx.lineTo(drawW * 1.65, -drawH * 0.75);
    ctx.lineTo(drawW * 1.65, drawH * 0.75);
    ctx.lineTo(drawW * 0.42, drawH * 0.25);
    ctx.closePath();
    ctx.fill();
  }

  const numSlices = cached.normalSlices.length;
  const halfW = drawW * 0.5;
  const halfH = drawH * 0.5;

  // Ground contact shadow (z = 0) with grounded offset
  const shadowOffsetScreen = 2.5 * zoom;
  const shadowLocalX = shadowOffsetScreen * cosA + shadowOffsetScreen * invPitch * sinA;
  const shadowLocalY = -shadowOffsetScreen * sinA + shadowOffsetScreen * invPitch * cosA;
  ctx.drawImage(
    cached.normalSlices[0],
    shadowLocalX - halfW,
    shadowLocalY - halfH,
    drawW,
    drawH
  );

  // Single-matrix vertical slice stack (zero per-slice save/restore overhead and zero sub-pixel shear jitter)
  for (let z = 1; z < numSlices; z++) {
    const topSlice = isBraking ? cached.brakeSlices[z] : cached.normalSlices[z];
    const sideSubSlice = cached.shadedSlices[z];

    const subH = (z - 0.5) * sliceVerticalStep * invPitch;
    const subLocalX = -subH * sinA;
    const subLocalY = -subH * cosA;
    ctx.drawImage(sideSubSlice, subLocalX - halfW, subLocalY - halfH, drawW, drawH);

    const layerH = z * sliceVerticalStep * invPitch;
    const layerLocalX = -layerH * sinA;
    const layerLocalY = -layerH * cosA;
    ctx.drawImage(topSlice, layerLocalX - halfW, layerLocalY - halfH, drawW, drawH);
  }

  if (vehicle.hitFlashTimer > 0) {
    const topZ = numSlices - 1;
    const midH = ((topZ * sliceVerticalStep) / 2) * invPitch;
    ctx.globalAlpha = Math.min(0.65, vehicle.hitFlashTimer * 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(
      -midH * sinA - drawW * 0.42,
      -midH * cosA - drawH * 0.42,
      drawW * 0.84,
      drawH * 0.84
    );
  }

  ctx.restore();
}

export function renderSpriteStackedProp(
  ctx: CanvasRenderingContext2D,
  prop: SceneryProp,
  screenX: number,
  screenY: number,
  cameraYaw: number,
  pitchScale: number,
  zoom: number
): void {
  const relativeAngle = prop.rotation - cameraYaw;
  const comp = getOrBuildCompositeProp(prop.type, relativeAngle, pitchScale);
  const scale = prop.scale * zoom;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    comp.canvas,
    screenX - comp.anchorX * scale,
    screenY - comp.anchorY * scale,
    comp.baseWidth * scale,
    comp.baseHeight * scale
  );
}

export function renderGarageVehiclePreview(
  canvas: HTMLCanvasElement,
  spec: VehicleSpec,
  angle: number,
  explodedView: boolean,
  custom?: VehicleCustomization,
  showTurntablePedestal = true
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const cached = getOrBuildVehicleSlices(spec, custom);
  const pitchScale = 0.58;
  const pixelScale = explodedView ? 3.2 : 4.0;
  const sliceStep = explodedView ? 7.5 : 3.0;

  const numSlices = cached.normalSlices.length;
  const totalStackHeight = (numSlices - 1) * sliceStep;
  const centerX = w / 2;
  const baseY = h / 2 + totalStackHeight * 0.45;

  if (showTurntablePedestal) {
    ctx.save();
    ctx.translate(centerX, baseY + 6);
    ctx.scale(1, pitchScale);
    ctx.beginPath();
    ctx.arc(0, 0, 22 * pixelScale, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#334155';
    ctx.stroke();
    ctx.restore();
  }

  const drawW = cached.width * pixelScale;
  const drawH = cached.height * pixelScale;

  for (let z = 0; z < numSlices; z++) {
    const topSlice = cached.normalSlices[z];
    const sideSlice = cached.shadedSlices[z];

    if (!explodedView && z > 0) {
      const subY = baseY - (z - 0.5) * sliceStep;
      ctx.save();
      ctx.translate(centerX, subY);
      ctx.scale(1, pitchScale);
      ctx.rotate(angle);
      ctx.drawImage(sideSlice, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    const layerY = baseY - z * sliceStep;
    ctx.save();
    ctx.translate(centerX, layerY);
    ctx.scale(1, pitchScale);
    ctx.rotate(angle);
    ctx.drawImage(topSlice, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    if (explodedView && z % 3 === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(`Z${z}`, 10, layerY + 3);
    }
  }
}

/**
 * Renders the front-of-vehicle pixel-art hood, front fenders, windshield cowl, and
 * forward headlight beams at the bottom-center of the viewport for `FRONT VIEW` ('front_view')
 * camera mode while preserving the 16-slice pixel-art vehicle palette & livery.
 */
export function renderFrontViewVehicleHood(
  ctx: CanvasRenderingContext2D,
  vehicle: VehicleState,
  spec: VehicleSpec,
  screenX: number,
  screenY: number,
  zoom: number,
  isNight = false
): void {
  const cached = getOrBuildVehicleSlices(spec, vehicle.customization);
  const steerTilt = (vehicle.steerInput || 0) * 0.085;
  const pixelScale = 2.95 * zoom;
  const sliceVerticalStep = 2.35 * zoom;
  const pitchScale = 0.66;

  const drawW = cached.width * pixelScale;
  const drawH = cached.height * pixelScale;
  const halfW = drawW * 0.5;
  const halfH = drawH * 0.5;

  // In vehicle sprite space, +X is the front nose. Rotating by -Math.PI * 0.5 points the nose straight UP (-Y).
  const relativeAngle = -Math.PI * 0.5 + steerTilt;
  const sinA = Math.sin(relativeAngle);
  const cosA = Math.cos(relativeAngle);
  const invPitch = 1 / pitchScale;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(screenX, screenY);
  ctx.scale(1, pitchScale);
  ctx.rotate(relativeAngle);

  if (isNight) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
    ctx.beginPath();
    ctx.moveTo(drawW * 0.36, -drawH * 0.32);
    ctx.lineTo(drawW * 2.2, -drawH * 0.95);
    ctx.lineTo(drawW * 2.2, drawH * 0.95);
    ctx.lineTo(drawW * 0.36, drawH * 0.32);
    ctx.closePath();
    ctx.fill();
  }

  // Render the lower-to-mid hood & front fender slices (z = 1..9) so the forward hood frames the bottom of the screen without the roof blocking the track ahead
  const maxHoodSlice = Math.min(cached.normalSlices.length - 1, 9);
  for (let z = 1; z <= maxHoodSlice; z++) {
    const topSlice = cached.normalSlices[z];
    const sideSubSlice = cached.shadedSlices[z];

    const subH = (z - 0.5) * sliceVerticalStep * invPitch;
    ctx.drawImage(sideSubSlice, -subH * sinA - halfW, -subH * cosA - halfH, drawW, drawH);

    const layerH = z * sliceVerticalStep * invPitch;
    ctx.drawImage(topSlice, -layerH * sinA - halfW, -layerH * cosA - halfH, drawW, drawH);
  }

  if (vehicle.hitFlashTimer > 0) {
    ctx.globalAlpha = Math.min(0.6, vehicle.hitFlashTimer * 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-halfW * 0.5, -halfH * 0.7, drawW * 0.9, drawH * 1.4);
  }

  ctx.restore();
}

