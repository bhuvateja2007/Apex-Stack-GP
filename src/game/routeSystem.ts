export const OFFICIAL_PRODUCTION_ORIGIN = 'https://apexstackgp-kohl.vercel.app';
export const OFFICIAL_PRODUCTION_URL = 'https://apexstackgp-kohl.vercel.app/';

export function getPublicAppBaseUrl(currentOrigin?: string): string {
  if (typeof currentOrigin === 'string' && currentOrigin.trim()) {
    const trimmed = currentOrigin.trim().replace(/\/+$/, '');
    if (
      trimmed &&
      (trimmed.startsWith('http://localhost') ||
        trimmed.startsWith('http://127.0.0.1') ||
        trimmed.includes('.run.app'))
    ) {
      return `${trimmed}/`;
    }
  }
  return OFFICIAL_PRODUCTION_URL;
}

export function buildRoomInviteUrl(roomCode: string, currentOrigin?: string): string {
  const baseUrl = getPublicAppBaseUrl(currentOrigin);
  return `${baseUrl}?room=${encodeURIComponent(roomCode.trim().toUpperCase())}`;
}

export type AppMenuTabRoute = 'maps' | 'career' | 'garage' | 'multiplayer' | 'settings';

export interface ParsedAppRoute {
  isValid: boolean;
  normalizedPath: string;
  tab: AppMenuTabRoute | null;
}

const VALID_ROUTE_TAB_MAP: Record<string, AppMenuTabRoute | null> = {
  '/': null,
  '/index.html': null,
  '/maps': 'maps',
  '/tracks': 'maps',
  '/career': 'career',
  '/championship': 'career',
  '/championships': 'career',
  '/garage': 'garage',
  '/customize': 'garage',
  '/multiplayer': 'multiplayer',
  '/friends': 'multiplayer',
  '/settings': 'settings',
  '/options': 'settings',
  '/profile': 'maps',
};

export function normalizePathname(rawPathname: string): string {
  if (!rawPathname) return '/';
  const withoutQuery = rawPathname.split('?')[0].split('#')[0].trim();
  if (!withoutQuery || withoutQuery === '/') return '/';
  const collapsed = withoutQuery.replace(/\/+/g, '/').replace(/\/+$/, '');
  return collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
}

export function parseAppRoute(rawPathname: string): ParsedAppRoute {
  const normalizedPath = normalizePathname(rawPathname);
  const lower = normalizedPath.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(VALID_ROUTE_TAB_MAP, lower)) {
    return {
      isValid: true,
      normalizedPath: lower === '/index.html' ? '/' : lower,
      tab: VALID_ROUTE_TAB_MAP[lower],
    };
  }
  return {
    isValid: false,
    normalizedPath,
    tab: null,
  };
}

export function isStaticOrInternalAssetPath(pathname: string): boolean {
  const clean = pathname.split('?')[0];
  if (
    clean.startsWith('/@') ||
    clean.startsWith('/src/') ||
    clean.startsWith('/node_modules/') ||
    clean.startsWith('/assets/')
  ) {
    return true;
  }
  if (
    clean === '/sw.js' ||
    clean === '/manifest.webmanifest' ||
    clean === '/icon.svg' ||
    clean === '/favicon.ico' ||
    clean === '/apple-touch-icon.png' ||
    /^\/pwa-.*\.png$/i.test(clean)
  ) {
    return true;
  }
  return /\.(?:js|mjs|cjs|ts|tsx|css|map|json|webmanifest|svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|otf|mp3|wav|ogg)$/i.test(
    clean
  );
}
