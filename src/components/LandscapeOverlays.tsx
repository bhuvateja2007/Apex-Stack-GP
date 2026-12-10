import React from 'react';
import { soundEngine } from '../game/audioSystem';
import { requestLandscapeOrientationLock } from './PwaInstallControl';

interface RotateToLandscapeOverlayProps {
  isOpen: boolean;
  trackName: string;
  onContinueAnyway: () => void;
  onReturnToMenu: () => void;
}

/**
 * Shown when a player enters a race while holding their mobile/tablet device vertically.
 * Explains that Apex Stack GP is a landscape-first racing game and automatically disappears
 * the moment the device rotates to horizontal orientation.
 */
export const RotateToLandscapeOverlay: React.FC<RotateToLandscapeOverlayProps> = ({
  isOpen,
  trackName,
  onContinueAnyway,
  onReturnToMenu,
}) => {
  if (!isOpen) return null;

  return (
    <div
      data-testid="rotate-device-overlay"
      role="dialog"
      aria-labelledby="rotate-device-title"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4 sm:p-5 pointer-events-auto select-none safe-area-hud"
      style={{
        background:
          'radial-gradient(circle at 50% 38%, rgba(15, 23, 42, 0.96) 0%, rgba(9, 13, 22, 0.98) 100%)',
      }}
    >
      <div className="w-full max-w-sm bg-slate-950 border-2 border-red-500/90 rounded-md p-5 sm:p-6 shadow-2xl text-center font-mono-tabular">
        {/* Animated Phone Rotation Graphic */}
        <div className="relative mx-auto w-28 h-24 flex items-center justify-center mb-3">
          <svg
            viewBox="0 0 120 100"
            className="w-28 h-24 overflow-visible"
            aria-hidden="true"
          >
            {/* Dashed ghost portrait phone */}
            <rect
              x="44"
              y="10"
              width="32"
              height="62"
              rx="5"
              fill="none"
              stroke="#475569"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            {/* Curved rotation arrow */}
            <path
              d="M 82 22 A 26 26 0 0 1 96 52"
              fill="none"
              stroke="#facc15"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <polygon points="96,56 91,48 101,49" fill="#facc15" />

            {/* Solid highlighted landscape phone with racing cockpit preview */}
            <g className="animate-pulse">
              <rect
                x="18"
                y="36"
                width="84"
                height="46"
                rx="6"
                fill="#0f172a"
                stroke="#ef4444"
                strokeWidth="3"
              />
              {/* Left thumb steering pad icons inside phone */}
              <rect x="24" y="64" width="10" height="10" rx="2" fill="#334155" />
              <rect x="36" y="64" width="10" height="10" rx="2" fill="#334155" />
              {/* Center pixel race car on road */}
              <path d="M 48 76 L 56 44 L 64 44 L 72 76 Z" fill="#1e293b" />
              <rect x="55" y="54" width="10" height="14" rx="2" fill="#ef4444" />
              {/* Right thumb pedals inside phone */}
              <rect x="74" y="64" width="9" height="10" rx="2" fill="#f59e0b" />
              <rect x="85" y="62" width="11" height="12" rx="2" fill="#10b981" />
            </g>
          </svg>
        </div>

        <div className="inline-block px-2.5 py-0.5 bg-red-600/20 border border-red-500/60 rounded text-[10px] font-bold uppercase tracking-widest text-red-400">
          LANDSCAPE RACING COCKPIT · {trackName}
        </div>

        <h2
          id="rotate-device-title"
          className="text-lg sm:text-xl font-pixel text-white mt-2 leading-snug"
        >
          ROTATE YOUR DEVICE TO LANDSCAPE
        </h2>

        <p className="text-xs text-slate-300 mt-2.5 leading-relaxed">
          <strong>Apex Stack GP</strong> is designed for horizontal racing. Turn your phone sideways
          for full-screen track visibility, wide cornering sightlines, and comfortable left/right
          thumb controls.
        </p>

        <div className="mt-3 p-2.5 bg-slate-900/90 border border-slate-800 rounded text-[11px] text-amber-300">
          The race will start automatically the moment your screen rotates to landscape.
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={async () => {
              soundEngine.playUiClick(780);
              await requestLandscapeOrientationLock();
            }}
            className="w-full py-2.5 px-4 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs tracking-wider rounded shadow-lg cursor-pointer"
          >
            AUTO-LOCK LANDSCAPE
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="continue-portrait-override"
              onClick={() => {
                soundEngine.playUiClick(640);
                onContinueAnyway();
              }}
              className="flex-1 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold rounded cursor-pointer"
            >
              RACE IN CURRENT VIEW
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick(540);
                onReturnToMenu();
              }}
              className="py-2 px-3 bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 text-[11px] font-bold rounded cursor-pointer"
            >
              BACK TO MENU
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FirstTimeControlsTutorialModalProps {
  isOpen: boolean;
  onComplete: () => void;
}

/**
 * Concise, visually animated first-race tutorial overlay introducing the 4 core
 * landscape racing controls (LEFT/RIGHT, GAS, BRAKE/REV, DRIFT) with an immediate skip/start button.
 */
export const FirstTimeControlsTutorialModal: React.FC<FirstTimeControlsTutorialModalProps> = ({
  isOpen,
  onComplete,
}) => {
  if (!isOpen) return null;

  return (
    <div
      data-testid="first-time-tutorial"
      role="dialog"
      aria-labelledby="tutorial-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 pointer-events-auto select-none safe-area-hud"
      style={{ backgroundColor: 'rgba(9, 13, 22, 0.88)' }}
    >
      <div className="w-full max-w-2xl bg-slate-950 border-2 border-slate-700 rounded-md p-2.5 sm:p-4 shadow-2xl font-mono-tabular max-h-[96vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5 sm:pb-2">
          <div>
            <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-amber-400">
              FIRST-TIME DRIVER BRIEFING · LANDSCAPE TOUCH & KEYBOARD
            </div>
            <h2 id="tutorial-modal-title" className="text-sm sm:text-lg font-pixel text-white mt-0.5">
              RACING CONTROLS QUICK GUIDE
            </h2>
          </div>

          <button
            type="button"
            data-testid="tutorial-skip-btn"
            onClick={() => {
              soundEngine.playUiClick(680);
              onComplete();
            }}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded text-[11px] font-bold cursor-pointer shrink-0"
          >
            SKIP
          </button>
        </div>

        {/* 4 Visual Control Demonstration Cards (2x2 on narrow portrait phones, 4 columns in landscape/tablet/desktop) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2.5 my-2 sm:my-3">
          {/* Card 1: LEFT / RIGHT STEERING */}
          <div className="p-2 sm:p-2.5 bg-slate-900/95 border border-slate-800 rounded flex flex-col justify-between min-w-0">
            <div>
              <div className="text-[9px] sm:text-[10px] text-sky-400 font-bold uppercase">LEFT THUMB</div>
              <div className="text-[11px] sm:text-sm font-bold text-white mt-0.5">STEER</div>
            </div>
            <div className="my-1.5 sm:my-2 flex items-center justify-center gap-1">
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-800 border-2 border-sky-400 flex items-center justify-center text-white text-xs font-bold animate-pulse">
                ◀
              </span>
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-800 border-2 border-slate-600 flex items-center justify-center text-white text-xs font-bold">
                ▶
              </span>
            </div>
            <div className="text-[9px] sm:text-[10px] text-slate-300 leading-tight">
              Hold <strong>LEFT / RIGHT</strong> to turn smoothly.
            </div>
          </div>

          {/* Card 2: GAS ACCELERATE */}
          <div className="p-2 sm:p-2.5 bg-slate-900/95 border border-slate-800 rounded flex flex-col justify-between min-w-0">
            <div>
              <div className="text-[9px] sm:text-[10px] text-emerald-400 font-bold uppercase">RIGHT THUMB</div>
              <div className="text-[11px] sm:text-sm font-bold text-white mt-0.5">GAS</div>
            </div>
            <div className="my-1.5 sm:my-2 flex items-center justify-center">
              <span className="px-2.5 py-1.5 rounded bg-emerald-600/90 border-2 border-emerald-300 text-white font-extrabold text-[11px] shadow animate-pulse">
                ▲ GAS
              </span>
            </div>
            <div className="text-[9px] sm:text-[10px] text-slate-300 leading-tight">
              Hold <strong>GAS</strong> while steering through 6 gears.
            </div>
          </div>

          {/* Card 3: BRAKE / REVERSE */}
          <div className="p-2 sm:p-2.5 bg-slate-900/95 border border-slate-800 rounded flex flex-col justify-between min-w-0">
            <div>
              <div className="text-[9px] sm:text-[10px] text-red-400 font-bold uppercase">RIGHT THUMB</div>
              <div className="text-[11px] sm:text-sm font-bold text-white mt-0.5">BRAKE / REV</div>
            </div>
            <div className="my-1.5 sm:my-2 flex items-center justify-center">
              <span className="px-2.5 py-1.5 rounded bg-red-950/90 border-2 border-red-500 text-red-200 font-extrabold text-[11px]">
                ▼ BRAKE
              </span>
            </div>
            <div className="text-[9px] sm:text-[10px] text-slate-300 leading-tight">
              Brake for hairpins or hold from a stop to reverse.
            </div>
          </div>

          {/* Card 4: DRIFT */}
          <div className="p-2 sm:p-2.5 bg-slate-900/95 border border-slate-800 rounded flex flex-col justify-between min-w-0">
            <div>
              <div className="text-[9px] sm:text-[10px] text-amber-400 font-bold uppercase">SLIDE</div>
              <div className="text-[11px] sm:text-sm font-bold text-white mt-0.5">DRIFT</div>
            </div>
            <div className="my-1.5 sm:my-2 flex items-center justify-center">
              <span className="px-2.5 py-1.5 rounded bg-amber-500/20 border-2 border-amber-400 text-amber-300 font-extrabold text-[11px]">
                ◈ DRIFT
              </span>
            </div>
            <div className="text-[9px] sm:text-[10px] text-slate-300 leading-tight">
              Hold <strong>DRIFT + STEER</strong> at speed for 5X combos.
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1.5 sm:pt-2 border-t border-slate-800">
          <div className="text-[10px] sm:text-[11px] text-slate-400">
            Multi-touch active: hold <strong>GAS</strong> with right thumb while steering with left thumb.
          </div>

          <button
            type="button"
            data-testid="tutorial-complete-btn"
            onClick={() => {
              soundEngine.playUiClick(880);
              onComplete();
            }}
            className="px-4 sm:px-6 py-2 bg-red-600 hover:bg-red-500 text-white font-pixel text-[11px] sm:text-xs tracking-wider rounded shadow-lg cursor-pointer shrink-0"
          >
            GOT IT — START RACE
          </button>
        </div>
      </div>
    </div>
  );
};
