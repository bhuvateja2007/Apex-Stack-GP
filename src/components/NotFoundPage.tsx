import React, { useEffect, useRef } from 'react';
import { soundEngine } from '../game/audioSystem';
import { renderGarageVehiclePreview } from '../game/spriteStackRenderer';
import { getDefaultCustomization, VEHICLES } from '../game/vehicles';

interface NotFoundPageProps {
  requestedPath: string;
  canGoBack: boolean;
  onReturnToMainMenu: () => void;
  onGoBack: () => void;
}

/**
 * Custom 404 Not Found experience for Apex Stack GP.
 * Uses the game's authentic 16-slice 2.5D sprite-stack vehicle renderer inside a
 * severed pixel-art circuit diorama with FIA red/white barriers, skidmarks, and
 * motorsport telemetry styling.
 */
export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  requestedPath,
  canGoBack,
  onReturnToMainMenu,
  onGoBack,
}) => {
  const carCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = carCanvasRef.current;
    if (!canvas) return;
    const heroVehicle = VEHICLES[0];
    const defaultCustom = getDefaultCustomization(heroVehicle);
    renderGarageVehiclePreview(canvas, heroVehicle, -0.34, false, defaultCustom, false);
  }, []);

  return (
    <main
      data-testid="not-found-page"
      className="fixed inset-0 z-50 w-screen h-screen overflow-y-auto overflow-x-hidden bg-slate-950 text-slate-100 select-none flex items-center justify-center p-3 sm:p-6 safe-area-hud"
    >
      {/* Subtle Pixel-Art Topographic Circuit Grid Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(to right, #1e293b 1px, transparent 1px), linear-gradient(to bottom, #1e293b 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      <section
        aria-labelledby="not-found-heading"
        className="relative w-full max-w-4xl bg-slate-900/95 border-2 border-slate-700 rounded-md shadow-2xl overflow-hidden my-auto"
      >
        {/* Top Motorsport Telemetry Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-950 border-b-2 border-slate-800 border-l-4 border-l-red-500 font-mono-tabular text-[10px] sm:text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 bg-red-500" />
            <span className="font-bold tracking-widest text-slate-200 uppercase">
              APEX STACK GP · RACE CONTROL TELEMETRY
            </span>
          </div>
          <div className="flex items-center gap-3 text-slate-400">
            <span>SECTOR: OFF-GRID</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-400 font-bold">HTTP 404</span>
          </div>
        </header>

        {/* Main Responsive Content Grid: Compact side-by-side in mobile landscape & desktop */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 p-4 sm:p-6 items-center min-w-0">
          {/* Left Column: Pixel-Art Broken Circuit & 2.5D Sprite-Stacked Race Car Diorama */}
          <div className="md:col-span-6 bg-slate-950 border-2 border-slate-800 rounded p-3 flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400 mb-2">
              <span>GPS TRACKER: SIGNAL LOST</span>
              <span className="text-red-400 font-bold">DEAD-END DETOUR</span>
            </div>

            <div className="relative w-full h-36 sm:h-48 bg-slate-900 border border-slate-800 rounded overflow-hidden flex items-center justify-center">
              {/* Pixel-Art Severed Racing Track & FIA Chicane Barrier SVG */}
              <svg
                viewBox="0 0 360 180"
                className="w-full h-full object-cover pixelated"
                role="img"
                aria-label="Broken racing track ending at a red-and-white FIA roadblock barrier"
              >
                {/* Dark night terrain bands */}
                <rect x="0" y="0" width="360" height="180" fill="#090d16" />
                <rect x="0" y="28" width="360" height="24" fill="#0d1424" />
                <rect x="0" y="84" width="360" height="28" fill="#0d1424" />
                <rect x="0" y="142" width="360" height="24" fill="#0d1424" />

                {/* Severed 2.5D Asphalt Road Coming From Left and Breaking Off at x=228 */}
                <polygon
                  points="0,126 196,68 232,88 220,104 236,118 214,132 0,176"
                  fill="#1e293b"
                />
                {/* Road Sub-Base Depth Edge at Severed Cliff */}
                <polygon
                  points="232,88 232,102 220,116 236,130 214,144 214,132 236,118 220,104"
                  fill="#0f172a"
                />

                {/* Alternating Red & White FIA Kerb Blocks (Top Edge) */}
                <polygon points="0,120 36,110 36,116 0,126" fill="#dc2626" />
                <polygon points="36,110 72,99 72,105 36,116" fill="#f8fafc" />
                <polygon points="72,99 108,89 108,95 72,105" fill="#dc2626" />
                <polygon points="108,89 144,78 144,84 108,95" fill="#f8fafc" />
                <polygon points="144,78 180,68 180,74 144,84" fill="#dc2626" />

                {/* Dashed Center Racing Line */}
                <line
                  x1="14"
                  y1="148"
                  x2="176"
                  y2="98"
                  stroke="#facc15"
                  strokeWidth="3"
                  strokeDasharray="12 10"
                />

                {/* Dual Tire Skidmarks Braking Before the Broken Edge */}
                <path
                  d="M 48 142 Q 116 118 168 106"
                  fill="none"
                  stroke="#060911"
                  strokeWidth="4"
                />
                <path
                  d="M 56 154 Q 124 130 176 118"
                  fill="none"
                  stroke="#060911"
                  strokeWidth="4"
                />

                {/* FIA Red/White Chicane Roadblock Barrier Before the Drop-Off */}
                <g transform="translate(192, 62)">
                  <rect x="0" y="0" width="14" height="58" fill="#0f172a" />
                  <rect x="2" y="2" width="10" height="12" fill="#ef4444" />
                  <rect x="2" y="14" width="10" height="12" fill="#f8fafc" />
                  <rect x="2" y="26" width="10" height="12" fill="#ef4444" />
                  <rect x="2" y="38" width="10" height="12" fill="#f8fafc" />
                  {/* Amber Hazard Beacon on Top of Barrier */}
                  <rect x="3" y="-6" width="8" height="6" fill="#facc15" />
                </g>

                {/* Disconnected Floating Track Fragment on the Right ("404 GAP") */}
                <polygon
                  points="292,52 360,32 360,78 304,96 296,74"
                  fill="#1e293b"
                  opacity="0.7"
                />
                <text
                  x="258"
                  y="112"
                  fill="#ef4444"
                  fontFamily="'Silkscreen', monospace"
                  fontWeight="700"
                  fontSize="16"
                >
                  404
                </text>
                <text
                  x="244"
                  y="128"
                  fill="#64748b"
                  fontFamily="'JetBrains Mono', monospace"
                  fontWeight="700"
                  fontSize="8"
                >
                  NO CIRCUIT DATA
                </text>
              </svg>

              {/* Authentic 16-Slice 2.5D Sprite-Stacked Car Rendered on the Track */}
              <div className="absolute left-3 sm:left-6 bottom-2 sm:bottom-3 pointer-events-none">
                <canvas
                  ref={carCanvasRef}
                  width={180}
                  height={116}
                  className="w-32 sm:w-40 h-auto pixelated"
                  aria-label="2.5D sprite-stacked racing car stopped at the broken track edge"
                />
              </div>
            </div>

            {/* Bottom Diorama Telemetry Readout */}
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-400 bg-slate-900/90 border border-slate-800 rounded px-2.5 py-1.5 min-w-0">
              <div className="min-w-0 flex-1 break-all">
                REQUESTED ROUTE:{' '}
                <strong className="text-amber-300 break-all" data-testid="not-found-path">
                  {requestedPath}
                </strong>
              </div>
              <span className="shrink-0 text-red-400 font-bold">OFF-TRACK</span>
            </div>
          </div>

          {/* Right Column: Clear 404 Hierarchy, Game-Appropriate Message & Actions */}
          <div className="md:col-span-6 flex flex-col justify-between space-y-3 sm:space-y-4 min-w-0">
            <div>
              <div className="inline-block px-2.5 py-1 bg-red-950/90 border border-red-500/70 rounded text-[10px] sm:text-xs font-mono-tabular font-bold uppercase tracking-widest text-red-300">
                ERROR CODE 404 · NAVIGATION FAULT
              </div>

              <h1
                id="not-found-heading"
                className="text-xl sm:text-3xl font-pixel text-white mt-2.5 tracking-wide leading-snug"
              >
                404 — ROUTE NOT FOUND
              </h1>

              <p className="text-sm sm:text-base font-bold text-amber-300 font-mono-tabular mt-2">
                Looks like you&apos;ve taken the wrong turn.
              </p>

              <p className="text-xs sm:text-sm text-slate-300 font-mono-tabular mt-1.5 leading-relaxed">
                The destination you&apos;re looking for doesn&apos;t exist or may have been moved
                off the circuit map. Return to the main paddock to select an active track, career
                series, or multiplayer lobby.
              </p>
            </div>

            {/* Structured Circuit Status Checklist */}
            <div className="grid grid-cols-3 gap-2 font-mono-tabular text-center">
              <div className="bg-slate-950 border border-slate-800 rounded p-2">
                <div className="text-[9px] text-slate-400">CIRCUITS</div>
                <div className="text-xs sm:text-sm font-bold text-emerald-400 mt-0.5">
                  8 ACTIVE
                </div>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded p-2">
                <div className="text-[9px] text-slate-400">GARAGE</div>
                <div className="text-xs sm:text-sm font-bold text-sky-400 mt-0.5">
                  6 MACHINES
                </div>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded p-2">
                <div className="text-[9px] text-slate-400">ONLINE MP</div>
                <div className="text-xs sm:text-sm font-bold text-amber-400 mt-0.5">
                  6-CHAR ROOMS
                </div>
              </div>
            </div>

            {/* Primary & Secondary Action Controls */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                data-testid="return-main-menu-btn"
                onClick={() => {
                  soundEngine.playUiClick(780);
                  onReturnToMainMenu();
                }}
                className="flex-1 py-3 px-4 bg-red-600 hover:bg-red-500 active:bg-red-700 text-white font-pixel text-xs tracking-wider rounded border border-red-400 shadow-lg transition-colors cursor-pointer text-center"
              >
                RETURN TO MAIN MENU
              </button>

              <button
                type="button"
                data-testid="go-back-btn"
                onClick={() => {
                  soundEngine.playUiClick(620);
                  onGoBack();
                }}
                className="py-3 px-4 bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-slate-200 font-mono-tabular font-bold text-xs tracking-wider rounded border border-slate-600 transition-colors cursor-pointer text-center"
              >
                {canGoBack ? 'GO BACK' : 'GO BACK TO PADDOCK'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};
