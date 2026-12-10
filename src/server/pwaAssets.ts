import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Generates valid, specification-compliant PNG files (180x180, 192x192, 512x512,
 * and maskable 512x512 with 15% safe-zone padding) using Node's built-in zlib
 * so that Chromium, Android, and iOS Safari PWA installability checks succeed
 * without requiring native image libraries.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateApexIconPng(size: number, maskable: boolean): Buffer {
  const width = size;
  const height = size;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);

  const margin = maskable ? Math.round(size * 0.16) : Math.round(size * 0.08);
  const innerMin = margin;
  const innerMax = size - margin;

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      // Dark slate background (#090d16)
      let r = 9;
      let g = 13;
      let b = 22;

      const inSafeBox = x >= innerMin && x < innerMax && y >= innerMin && y < innerMax;
      if (inSafeBox) {
        const nx = (x - innerMin) / (innerMax - innerMin);
        const ny = (y - innerMin) / (innerMax - innerMin);

        // Red motorsport border frame (#ef4444)
        if (nx < 0.07 || nx > 0.93 || ny < 0.07 || ny > 0.93) {
          r = 239;
          g = 68;
          b = 68;
        } else if (nx >= 0.22 && nx <= 0.78 && ny >= 0.26 && ny <= 0.74) {
          // 2.5D Stacked Pixel Car Silhouette in center
          if (ny >= 0.34 && ny <= 0.66 && nx >= 0.32 && nx <= 0.68) {
            // Cyan windshield & roof highlight (#38bdf8)
            r = 56;
            g = 189;
            b = 248;
          } else {
            // Racing red car body (#dc2626)
            r = 220;
            g = 38;
            b = 38;
          }
        } else if (((Math.floor(nx * 8) + Math.floor(ny * 8)) & 1) === 0 && ny > 0.76) {
          // Checkered kerb stripe at bottom (#facc15)
          r = 250;
          g = 204;
          b = 21;
        } else {
          r = 15;
          g = 23;
          b = 42;
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ensurePwaPublicAssets(rootDir: string): void {
  const publicDir = path.resolve(rootDir, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  const targets: { file: string; size: number; maskable: boolean }[] = [
    { file: 'apple-touch-icon.png', size: 180, maskable: false },
    { file: 'pwa-192x192.png', size: 192, maskable: false },
    { file: 'pwa-512x512.png', size: 512, maskable: false },
    { file: 'pwa-maskable-512x512.png', size: 512, maskable: true },
  ];

  for (const t of targets) {
    const outPath = path.join(publicDir, t.file);
    if (!fs.existsSync(outPath)) {
      fs.writeFileSync(outPath, generateApexIconPng(t.size, t.maskable));
    }
  }
}
