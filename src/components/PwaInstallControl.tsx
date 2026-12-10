import React, { useEffect, useState } from 'react';
import { soundEngine } from '../game/audioSystem';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type DeviceFormFactor =
  | 'small_phone_landscape'
  | 'phone_landscape'
  | 'phone_portrait'
  | 'tablet_landscape'
  | 'tablet_portrait'
  | 'desktop';

/**
 * Attempts to lock screen orientation to landscape via the Screen Orientation API
 * after a user gesture. Fails gracefully on unsupported browsers (iOS Safari, desktop).
 */
export async function requestLandscapeOrientationLock(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const scr = window.screen as Screen & {
      orientation?: {
        lock?: (orientation: string) => Promise<void>;
      };
    };
    if (scr?.orientation && typeof scr.orientation.lock === 'function') {
      await scr.orientation.lock('landscape');
      return true;
    }
  } catch {
    // Orientation lock is optional and not supported in all browsers without fullscreen
  }
  return false;
}

export function useViewportFormFactor(): {
  formFactor: DeviceFormFactor;
  width: number;
  height: number;
  isSmallPhone: boolean;
  isShortLandscape: boolean;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isPortrait: boolean;
  isLandscape: boolean;
} {
  const [dims, setDims] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => {
      setDims({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('fullscreenchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener('fullscreenchange', onResize);
    };
  }, []);

  const { width, height } = dims;
  const isPortrait = height > width;
  const isLandscape = !isPortrait;
  const minEdge = Math.min(width, height);
  const maxEdge = Math.max(width, height);

  let formFactor: DeviceFormFactor = 'desktop';
  if (minEdge <= 480 && maxEdge <= 960) {
    if (isPortrait) {
      formFactor = 'phone_portrait';
    } else if (width <= 640 || height <= 345) {
      formFactor = 'small_phone_landscape';
    } else {
      formFactor = 'phone_landscape';
    }
  } else if (
    (minEdge >= 481 && minEdge <= 1040 && maxEdge <= 1380) ||
    (width <= 1380 && height <= 1040 && (width <= 1100 || height >= 580))
  ) {
    formFactor = isPortrait ? 'tablet_portrait' : 'tablet_landscape';
  } else {
    formFactor = 'desktop';
  }

  const isSmallPhone = formFactor === 'small_phone_landscape';
  const isShortLandscape = isLandscape && height <= 450;
  const isMobile =
    formFactor === 'small_phone_landscape' ||
    formFactor === 'phone_landscape' ||
    formFactor === 'phone_portrait';
  const isTablet =
    formFactor === 'tablet_landscape' || formFactor === 'tablet_portrait';

  return {
    formFactor,
    width,
    height,
    isSmallPhone,
    isShortLandscape,
    isMobile,
    isTablet,
    isDesktop: formFactor === 'desktop',
    isPortrait,
    isLandscape,
  };
}

export function useFullscreenStatus() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  });

  const [isSupported] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    return Boolean(
      (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
        (typeof el.requestFullscreen === 'function' ||
          typeof el.webkitRequestFullscreen === 'function')
    );
  });

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = async (): Promise<{ ok: boolean; reason?: 'unsupported' | 'denied' }> => {
    if (typeof document === 'undefined') return { ok: false, reason: 'unsupported' };
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
        return { ok: true };
      }

      if (typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen();
        requestLandscapeOrientationLock().catch(() => {});
        return { ok: true };
      }
      if (typeof root.webkitRequestFullscreen === 'function') {
        await root.webkitRequestFullscreen();
        requestLandscapeOrientationLock().catch(() => {});
        return { ok: true };
      }
      return { ok: false, reason: 'unsupported' };
    } catch {
      return { ok: false, reason: isSupported ? 'denied' : 'unsupported' };
    }
  };

  return { isFullscreen, isSupported, toggleFullscreen };
}

export const FullscreenToggleButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isFullscreen, toggleFullscreen } = useFullscreenStatus();
  const [showUnsupportedNote, setShowUnsupportedNote] = useState(false);

  return (
    <>
      <button
        type="button"
        data-testid="fullscreen-toggle-btn"
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        title={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
        onClick={async (e) => {
          e.currentTarget.blur();
          soundEngine.playUiClick(720);
          const res = await toggleFullscreen();
          if (!res.ok && res.reason === 'unsupported') {
            setShowUnsupportedNote(true);
          }
        }}
        className={
          compact
            ? 'w-7 h-7 sm:w-8 sm:h-8 bg-slate-950/86 hover:bg-slate-900 border border-slate-700 rounded flex items-center justify-center text-slate-200 cursor-pointer shrink-0'
            : 'px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono-tabular font-bold text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0'
        }
      >
        {isFullscreen ? (
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-amber-400">
            <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-sky-400">
            <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
          </svg>
        )}
        {!compact && <span className="hidden sm:inline">{isFullscreen ? 'EXIT FS' : 'FULLSCREEN'}</span>}
      </button>

      {showUnsupportedNote && (
        <div
          data-testid="fullscreen-unsupported-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(9, 13, 22, 0.85)' }}
        >
          <div className="w-full max-w-sm bg-slate-950 border-2 border-slate-800 rounded-md p-5 shadow-2xl font-mono-tabular text-left">
            <div className="text-xs text-amber-400 font-bold uppercase tracking-wider">
              BROWSER FULLSCREEN LIMITATION
            </div>
            <h3 className="text-base font-pixel text-white mt-1">STANDALONE MODE RECOMMENDED</h3>
            <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">
              iOS Safari and some mobile browsers do not allow web pages to programmatically hide system navigation bars via the Fullscreen API. Tap <strong>Share → Add to Home Screen</strong> to launch Apex Stack GP in full-screen standalone mode.
            </p>
            <button
              type="button"
              onClick={() => setShowUnsupportedNote(false)}
              className="mt-4 w-full py-2 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs rounded cursor-pointer"
            >
              GOT IT
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => {
          soundEngine.playUiClick(740);
          if (isInstallable) {
            install();
          } else {
            setShowGuide(true);
          }
        }}
        className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono-tabular font-bold text-sky-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
        <span>{isIOS ? 'INSTALL iOS' : 'INSTALL APP'}</span>
      </button>

      {showGuide && (
        <div
          data-testid="pwa-install-guide-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(9, 13, 22, 0.85)' }}
        >
          <div className="w-full max-w-sm bg-slate-950 border-2 border-slate-800 rounded-md p-5 shadow-2xl font-mono-tabular">
            <div className="text-xs text-sky-400 font-bold uppercase tracking-wider">
              INSTALLABLE RACING PWA
            </div>
            <h3 className="text-lg font-pixel text-white mt-1">ADD TO HOME SCREEN</h3>
            <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">
              {isIOS ? (
                <>
                  1. Tap the <strong>Share</strong> icon in Safari.<br />
                  2. Choose <strong>Add to Home Screen</strong> for full-screen standalone landscape racing.
                </>
              ) : (
                <>
                  Use your browser&apos;s address bar <strong>Install Apex Stack GP</strong> icon or menu{' '}
                  <strong>Add to Home Screen</strong> to launch in standalone landscape mode with offline single-player caching.
                </>
              )}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs rounded cursor-pointer"
            >
              GOT IT
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-50 px-3 py-1 bg-amber-500 text-slate-950 font-mono-tabular font-bold text-[11px] rounded shadow-lg pointer-events-none">
      OFFLINE MODE · SINGLE-PLAYER & CACHED CIRCUITS ACTIVE
    </div>
  );
};
