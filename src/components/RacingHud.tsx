import React, { useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../game/audioSystem';
import { InputController, TouchControlName } from '../game/inputSystem';
import { ConnectionState, MultiplayerRoomState } from '../game/multiplayerClient';
import {
  PlayerProfile,
  RaceTelemetry,
  TrackDefinition,
  VehicleState,
} from '../game/types';
import { FullscreenToggleButton, useViewportFormFactor } from './PwaInstallControl';

interface RacingHudProps {
  telemetry: RaceTelemetry;
  track: TrackDefinition;
  vehicles: VehicleState[];
  inputController: InputController | null;
  profile: PlayerProfile;
  isMultiplayerRace: boolean;
  activeRoom: MultiplayerRoomState | null;
  connectionState: ConnectionState;
  isMuted: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onResetCar: () => void;
  onPause: () => void;
}

export function formatRaceTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '--:--.-';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getOrdinalSuffix(pos: number): string {
  if (pos === 1) return 'ST';
  if (pos === 2) return 'ND';
  if (pos === 3) return 'RD';
  return 'TH';
}

const LiveCircuitMinimap: React.FC<{
  track: TrackDefinition;
  vehicles: VehicleState[];
  sizeVariant: 'small_phone' | 'phone' | 'tablet';
}> = ({ track, vehicles, sizeVariant }) => {
  const { minX, minY, scale, offsetX, offsetY, pathD, startPt } = useMemo(() => {
    const samples = track.samples;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;

    for (const s of samples) {
      if (s.x < x0) x0 = s.x;
      if (s.x > x1) x1 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.y > y1) y1 = s.y;
    }

    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);
    const sc = 80 / Math.max(w, h);
    const ox = (100 - w * sc) * 0.5;
    const oy = (100 - h * sc) * 0.5;

    const toSvg = (wx: number, wy: number) => ({
      x: ox + (wx - x0) * sc,
      y: oy + (wy - y0) * sc,
    });

    const d =
      samples
        .filter((_, idx) => idx % 4 === 0)
        .map((s, idx) => {
          const p = toSvg(s.x, s.y);
          return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    const sp = toSvg(samples[0].x, samples[0].y);

    return {
      minX: x0,
      minY: y0,
      scale: sc,
      offsetX: ox,
      offsetY: oy,
      pathD: d,
      startPt: sp,
    };
  }, [track]);

  const dimClass =
    sizeVariant === 'small_phone'
      ? 'w-18 h-13'
      : sizeVariant === 'phone'
        ? 'w-22 h-16'
        : 'w-28 h-21 lg:w-32 lg:h-24';

  return (
    <svg
      viewBox="0 0 100 100"
      className={`${dimClass} bg-slate-950/82 border border-slate-700/90 rounded shadow-lg`}
      aria-label="Live circuit minimap"
    >
      <path d={pathD} fill="none" stroke="#334155" strokeWidth="7" strokeLinejoin="round" />
      <path d={pathD} fill="none" stroke="#94a3b8" strokeWidth="3" strokeLinejoin="round" />
      <circle cx={startPt.x} cy={startPt.y} r="4" fill="#f8fafc" />

      {vehicles.map((v) => {
        const rx = v.renderX ?? v.x;
        const ry = v.renderY ?? v.y;
        const vx = offsetX + (rx - minX) * scale;
        const vy = offsetY + (ry - minY) * scale;
        return (
          <circle
            key={v.id}
            cx={vx}
            cy={vy}
            r={v.isPlayer ? 5.2 : v.isRemoteHuman ? 4.5 : 3.5}
            fill={
              v.eliminated
                ? '#64748b'
                : v.isPlayer
                  ? '#ef4444'
                  : v.isRemoteHuman
                    ? '#facc15'
                    : '#38bdf8'
            }
            stroke="#090d16"
            strokeWidth="1.4"
          />
        );
      })}
    </svg>
  );
};

export const RacingHud: React.FC<RacingHudProps> = ({
  telemetry,
  track,
  vehicles,
  inputController,
  profile,
  isMultiplayerRace,
  activeRoom,
  connectionState,
  isMuted,
  onToggleMute,
  onToggleCamera,
  onResetCar,
  onPause,
}) => {
  const { isSmallPhone, isMobile, isTablet, width } = useViewportFormFactor();
  const isNarrowPortrait = width < 480;
  const isUltraNarrow = width < 380;
  const [pressedControls, setPressedControls] = useState<Record<TouchControlName, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
    handbrake: false,
  });

  // Sync visual button pressed state with InputController without triggering redundant renders
  const syncPressedState = () => {
    if (!inputController) return;
    const nextUp = inputController.isControlActive('up');
    const nextDown = inputController.isControlActive('down');
    const nextLeft = inputController.isControlActive('left');
    const nextRight = inputController.isControlActive('right');
    const nextHb = inputController.isControlActive('handbrake');
    setPressedControls((prev) => {
      if (
        prev.up === nextUp &&
        prev.down === nextDown &&
        prev.left === nextLeft &&
        prev.right === nextRight &&
        prev.handbrake === nextHb
      ) {
        return prev;
      }
      return {
        up: nextUp,
        down: nextDown,
        left: nextLeft,
        right: nextRight,
        handbrake: nextHb,
      };
    });
  };

  useEffect(() => {
    const onGlobalRelease = () => {
      syncPressedState();
    };
    window.addEventListener('pointerup', onGlobalRelease);
    window.addEventListener('pointercancel', onGlobalRelease);
    window.addEventListener('keyup', onGlobalRelease);
    window.addEventListener('keydown', onGlobalRelease);
    window.addEventListener('blur', onGlobalRelease);
    window.addEventListener('orientationchange', onGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
      window.removeEventListener('keyup', onGlobalRelease);
      window.removeEventListener('keydown', onGlobalRelease);
      window.removeEventListener('blur', onGlobalRelease);
      window.removeEventListener('orientationchange', onGlobalRelease);
    };
  }, [inputController]);

  const gearLabel =
    telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : String(telemetry.gear);

  const rpmRatio = Math.max(0, Math.min(1, (telemetry.rpm - 1000) / 7500));
  const rpmSegments = isSmallPhone || isNarrowPortrait ? 10 : 12;
  const activeRpmSegments = Math.round(rpmRatio * rpmSegments);

  const {
    controlSize,
    controlOpacity,
    controlLayout,
    controlOffsetY,
    vibrationEnabled,
  } = profile.settings;

  // Responsive button dimensions tailored to Narrow Portrait (320..430), Small Phones (568x320), Standard/Large Phones (812x375, 932x430), and Tablets
  const steerBtnClass = useMemo(() => {
    if (isUltraNarrow) {
      return 'w-11 h-11';
    }
    if (isNarrowPortrait) {
      return 'w-13 h-12';
    }
    if (isSmallPhone) {
      return controlSize === 'large'
        ? 'w-16 h-14'
        : controlSize === 'compact'
          ? 'w-13 h-12'
          : 'w-14 h-13';
    }
    if (isMobile) {
      return controlSize === 'large'
        ? 'w-19 h-17'
        : controlSize === 'compact'
          ? 'w-14 h-13'
          : 'w-17 h-15';
    }
    if (isTablet) {
      return controlSize === 'large'
        ? 'w-24 h-21'
        : controlSize === 'compact'
          ? 'w-17 h-15'
          : 'w-20 h-18';
    }
    return controlSize === 'large'
      ? 'w-20 h-18'
      : controlSize === 'compact'
        ? 'w-15 h-14'
        : 'w-17 h-15';
  }, [isUltraNarrow, isNarrowPortrait, isSmallPhone, isMobile, isTablet, controlSize]);

  const secondaryPedalClass = useMemo(() => {
    if (isUltraNarrow) {
      return 'w-11 h-11';
    }
    if (isNarrowPortrait) {
      return 'w-12 h-11';
    }
    if (isSmallPhone) {
      return controlSize === 'large'
        ? 'w-15 h-14'
        : controlSize === 'compact'
          ? 'w-12 h-11'
          : 'w-14 h-13';
    }
    if (isMobile) {
      return controlSize === 'large'
        ? 'w-18 h-16'
        : controlSize === 'compact'
          ? 'w-14 h-13'
          : 'w-16 h-14';
    }
    if (isTablet) {
      return controlSize === 'large'
        ? 'w-22 h-19'
        : controlSize === 'compact'
          ? 'w-16 h-15'
          : 'w-19 h-17';
    }
    return 'w-16 h-15';
  }, [isUltraNarrow, isNarrowPortrait, isSmallPhone, isMobile, isTablet, controlSize]);

  const primaryGasClass = useMemo(() => {
    if (isUltraNarrow) {
      return 'w-13 h-12';
    }
    if (isNarrowPortrait) {
      return 'w-15 h-13';
    }
    if (isSmallPhone) {
      return controlSize === 'large'
        ? 'w-18 h-16'
        : controlSize === 'compact'
          ? 'w-15 h-13'
          : 'w-16 h-14';
    }
    if (isMobile) {
      return controlSize === 'large'
        ? 'w-22 h-19'
        : controlSize === 'compact'
          ? 'w-17 h-15'
          : 'w-20 h-17';
    }
    if (isTablet) {
      return controlSize === 'large'
        ? 'w-27 h-23'
        : controlSize === 'compact'
          ? 'w-20 h-17'
          : 'w-24 h-20';
    }
    return 'w-20 h-17';
  }, [isUltraNarrow, isNarrowPortrait, isSmallPhone, isMobile, isTablet, controlSize]);

  const offsetBottomClass =
    controlOffsetY === 'high'
      ? 'mb-4 sm:mb-6'
      : controlOffsetY === 'mid'
        ? 'mb-2 sm:mb-3'
        : 'mb-0';

  const triggerHaptic = () => {
    if (
      vibrationEnabled &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore unsupported vibration
      }
    }
  };

  const bindMultiTouch = (control: TouchControlName) => ({
    'aria-pressed': pressedControls[control],
    'data-pressed': pressedControls[control] ? 'true' : 'false',
    'data-control': control,
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events may not support capture
      }
      triggerHaptic();
      inputController?.pressPointerControl(e.pointerId, control);
      syncPressedState();
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!inputController || !inputController.getPointerControl(e.pointerId)) return;
      if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') {
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const targetBtn = el?.closest?.('button[data-control]') as HTMLElement | null;
      const targetCtrl = targetBtn?.dataset?.control as TouchControlName | undefined;
      if (targetCtrl && inputController.getPointerControl(e.pointerId) !== targetCtrl) {
        triggerHaptic();
        inputController.pressPointerControl(e.pointerId, targetCtrl);
        syncPressedState();
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      inputController?.releasePointerControl(e.pointerId);
      syncPressedState();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      inputController?.releasePointerControl(e.pointerId);
      syncPressedState();
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      inputController?.releasePointerControl(e.pointerId);
      syncPressedState();
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
  });

  // LEFT SIDE — STEERING ZONE (LEFT & RIGHT ARROWS)
  const steeringZone = (
    <div
      data-testid="control-zone-steering"
      className="flex items-end gap-1 sm:gap-3 pointer-events-auto touch-none select-none"
      style={{ opacity: controlOpacity }}
    >
      <button
        type="button"
        aria-label="Steer Left"
        data-testid="touch-steer-left"
        {...bindMultiTouch('left')}
        className={`${steerBtnClass} rounded-md border-2 flex flex-col items-center justify-center shadow-xl transition-colors select-none cursor-pointer touch-none ${
          pressedControls.left
            ? 'bg-sky-500 border-white text-slate-950'
            : 'bg-slate-950/88 border-slate-600 text-slate-100 hover:border-slate-400'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 sm:w-7 sm:h-7 fill-current">
          <path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z" />
        </svg>
        <span className="text-[10px] sm:text-xs font-mono-tabular font-extrabold tracking-wider">
          LEFT
        </span>
      </button>

      <button
        type="button"
        aria-label="Steer Right"
        data-testid="touch-steer-right"
        {...bindMultiTouch('right')}
        className={`${steerBtnClass} rounded-md border-2 flex flex-col items-center justify-center shadow-xl transition-colors select-none cursor-pointer touch-none ${
          pressedControls.right
            ? 'bg-sky-500 border-white text-slate-950'
            : 'bg-slate-950/88 border-slate-600 text-slate-100 hover:border-slate-400'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 sm:w-7 sm:h-7 fill-current">
          <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z" />
        </svg>
        <span className="text-[10px] sm:text-xs font-mono-tabular font-extrabold tracking-wider">
          RIGHT
        </span>
      </button>
    </div>
  );

  // RIGHT SIDE — DRIVING ZONE (DRIFT, BRAKE/REV, LARGE PRIMARY GAS)
  const drivingZone = (
    <div
      data-testid="control-zone-driving"
      className="flex items-end gap-1 sm:gap-2.5 pointer-events-auto touch-none select-none"
      style={{ opacity: controlOpacity }}
    >
      {/* Dedicated DRIFT Button */}
      <button
        type="button"
        aria-label="Handbrake Drift"
        data-testid="touch-drift"
        {...bindMultiTouch('handbrake')}
        className={`${secondaryPedalClass} rounded-md border-2 flex flex-col items-center justify-center shadow-xl transition-colors select-none cursor-pointer touch-none ${
          pressedControls.handbrake
            ? 'bg-amber-400 border-white text-slate-950'
            : 'bg-slate-950/88 border-amber-500/85 text-amber-300'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 sm:w-6 sm:h-6 fill-current">
          <path d="M4 17c2.5-3 5.5-4.5 9-4.5 2.2 0 4.2.6 6 1.8l-1.5 2.2c-1.4-.9-2.9-1.3-4.5-1.3-2.6 0-5 1.2-7.1 3.6L4 17zm3-7c2.2-2.4 4.8-3.6 7.8-3.6 1.8 0 3.5.5 5.2 1.5l-1.4 2.2c-1.3-.8-2.5-1.1-3.8-1.1-2.2 0-4.2.9-6 2.8L7 10z" />
        </svg>
        <span className="text-[10px] sm:text-xs font-mono-tabular font-extrabold tracking-wider mt-0.5">
          DRIFT
        </span>
      </button>

      {/* Separate BRAKE / REVERSE Button */}
      <button
        type="button"
        aria-label="Brake or Reverse"
        data-testid="touch-brake"
        {...bindMultiTouch('down')}
        className={`${secondaryPedalClass} rounded-md border-2 flex flex-col items-center justify-center shadow-xl transition-colors select-none cursor-pointer touch-none ${
          pressedControls.down
            ? 'bg-red-600 border-white text-white'
            : 'bg-slate-950/88 border-red-500/85 text-red-200'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 sm:w-6 sm:h-6 fill-current">
          <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z" />
        </svg>
        <span className="text-[10px] sm:text-xs font-mono-tabular font-extrabold tracking-wider mt-0.5">
          BRAKE
        </span>
      </button>

      {/* Large Primary GAS Accelerator Button */}
      <button
        type="button"
        aria-label="Accelerate Gas"
        data-testid="touch-gas"
        {...bindMultiTouch('up')}
        className={`${primaryGasClass} rounded-md border-2 flex flex-col items-center justify-center shadow-2xl transition-colors select-none cursor-pointer touch-none ${
          pressedControls.up
            ? 'bg-emerald-400 border-white text-slate-950'
            : 'bg-emerald-700/92 border-emerald-400 text-white'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 sm:w-7 sm:h-7 fill-current">
          <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6 1.41 1.41z" />
        </svg>
        <span className="text-xs sm:text-sm font-mono-tabular font-extrabold tracking-wider mt-0.5">
          GAS
        </span>
      </button>
    </div>
  );

  // BOTTOM-LEFT SPEEDOMETER & GEAR CLUSTER (sits cleanly above the left thumb steering zone)
  const speedometerCluster = (
    <div
      data-testid="hud-speedometer"
      className="bg-slate-950/92 border border-slate-700/90 border-l-2 border-l-red-500 rounded px-2.5 py-1.5 sm:px-3 sm:py-2 shadow-lg font-mono-tabular self-start"
    >
      {/* Segmented RPM LED bar */}
      <div className="flex items-center gap-0.5 mb-1">
        {Array.from({ length: rpmSegments }).map((_, idx) => {
          const isLit = idx < activeRpmSegments;
          const colorClass =
            idx >= rpmSegments - 2
              ? 'bg-red-500'
              : idx >= rpmSegments - 5
                ? 'bg-amber-400'
                : 'bg-emerald-400';
          return (
            <span
              key={idx}
              className={`h-1.5 w-2 sm:w-2.5 rounded-xs ${
                isLit ? colorClass : 'bg-slate-800'
              }`}
            />
          );
        })}
      </div>

      <div className="flex items-baseline gap-2.5">
        <div className="flex items-baseline gap-1 bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5">
          <span className="text-[9px] text-slate-400">G</span>
          <span
            className={`text-sm sm:text-base font-extrabold leading-none ${
              telemetry.gear === -1 ? 'text-amber-400' : 'text-red-400'
            }`}
          >
            {gearLabel}
          </span>
        </div>

        <div className="flex items-baseline gap-1">
          <span className="text-lg sm:text-2xl font-extrabold text-white leading-none">
            {telemetry.speedKmh}
          </span>
          <span className="text-[9px] sm:text-[10px] text-slate-400 font-bold">KM/H</span>
        </div>

        {!isSmallPhone && (
          <span className="text-[9px] text-slate-400 hidden sm:inline">
            {telemetry.rpm} RPM
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`fixed inset-0 z-10 pointer-events-none flex flex-col justify-between ${
        isSmallPhone || isNarrowPortrait ? 'p-1.5' : 'p-2 sm:p-3.5 lg:p-5'
      } safe-area-hud select-none`}
    >
      {/* TOP LANDSCAPE PERIMETER BAR: Top-Left Race Telemetry | Top-Center Notifications | Top-Right Pause & Minimap */}
      <div
        className={
          isNarrowPortrait
            ? 'flex flex-wrap items-start justify-between gap-1.5'
            : 'grid grid-cols-3 items-start gap-2'
        }
      >
        {/* TOP LEFT: Unified Motorsport Telemetry Strip (Position | Lap | Timer | MP Status) */}
        <div
          data-testid="hud-top-left"
          className="flex flex-wrap items-center gap-1.5 justify-self-start min-w-0"
        >
          <div className="bg-slate-950/92 border border-slate-700/90 border-l-2 border-l-red-500 rounded flex items-stretch divide-x divide-slate-800 shadow-lg font-mono-tabular">
            {/* Position Cell */}
            <div className="px-1.5 py-1 sm:px-2.5 sm:py-1.5">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">
                POS
              </div>
              <div className="flex items-baseline gap-0.5">
                <span className="text-base sm:text-2xl font-extrabold text-amber-400 leading-none">
                  {telemetry.position}
                </span>
                <span className="text-[9px] sm:text-xs font-bold text-slate-300">
                  {getOrdinalSuffix(telemetry.position)}/{telemetry.totalCars}
                </span>
              </div>
            </div>

            {/* Lap Counter Cell */}
            <div className="px-1.5 py-1 sm:px-2.5 sm:py-1.5">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">
                {telemetry.gameMode === 'sprint_race' ? 'STAGE' : 'LAP'}
              </div>
              <div className="text-sm sm:text-xl font-extrabold text-white leading-none mt-0.5">
                {telemetry.totalLaps > 0
                  ? `${telemetry.lap}/${telemetry.totalLaps}`
                  : `${telemetry.lap}`}
              </div>
            </div>

            {/* Race Timer Cell */}
            <div className="px-1.5 py-1 sm:px-2.5 sm:py-1.5">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">
                TIME {!isSmallPhone && !isNarrowPortrait && telemetry.bestLapTime ? `· BEST ${formatRaceTime(telemetry.bestLapTime)}` : ''}
              </div>
              <div className="text-xs sm:text-lg font-bold text-emerald-400 leading-none mt-0.5">
                {formatRaceTime(telemetry.raceTimer)}
              </div>
            </div>
          </div>

          {/* Compact Online Multiplayer Badge */}
          {isMultiplayerRace && activeRoom && (
            <div className="bg-slate-950/92 border border-emerald-500/80 rounded px-2 py-1 shadow-md font-mono-tabular">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connectionState === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>MP · {activeRoom.code}</span>
              </div>
              <div className="text-[10px] sm:text-xs font-bold text-white leading-none mt-0.5">
                {activeRoom.members.length} RACERS
              </div>
            </div>
          )}
        </div>

        {/* TOP CENTER: Countdown, Checkpoint/Elimination Timer, Active Drift Score & Alerts */}
        <div
          data-testid="hud-top-center"
          className={`flex flex-col items-center justify-start justify-self-center gap-1 text-center ${
            isNarrowPortrait
              ? 'w-full order-3 pt-11'
              : telemetry.cameraMode === 'mirror_view'
                ? 'pt-14 sm:pt-16'
                : ''
          }`}
        >
          {/* Active Drift Score & Multiplier Pill */}
          {(telemetry.driftScore > 0 || telemetry.isDrifting) && (
            <div
              className={`px-2.5 py-1 rounded border font-mono-tabular shadow-md transition-colors ${
                telemetry.isDrifting
                  ? 'bg-slate-950/92 border-amber-400 text-amber-300'
                  : 'bg-slate-950/82 border-slate-700 text-slate-200'
              }`}
            >
              <span className="text-[10px] sm:text-xs font-bold">
                DRIFT {telemetry.driftScore.toLocaleString()} PTS
              </span>
              {telemetry.driftMultiplier > 1 && (
                <span className="ml-1.5 px-1 py-0.2 bg-amber-400 text-slate-950 rounded text-[10px] font-extrabold">
                  {telemetry.driftMultiplier}X
                </span>
              )}
              {telemetry.driftCombo > 0 && (
                <span className="ml-1 text-[10px] sm:text-xs font-extrabold text-amber-400">
                  +{telemetry.driftCombo}
                </span>
              )}
            </div>
          )}

          {/* Mode-Specific Checkpoint / Elimination Countdown */}
          {telemetry.gameMode === 'checkpoint_challenge' && (
            <div className="px-2.5 py-1 bg-slate-950/90 border border-sky-400 rounded font-mono-tabular text-xs font-bold text-sky-300 shadow">
              GATE {telemetry.checkpointsCleared} ·{' '}
              <span className={telemetry.modeTimer <= 5 ? 'text-red-400' : 'text-white'}>
                {telemetry.modeTimer.toFixed(1)}S
              </span>
            </div>
          )}

          {telemetry.gameMode === 'elimination_race' && (
            <div className="px-2.5 py-1 bg-slate-950/90 border border-red-500 rounded font-mono-tabular text-xs font-bold text-red-300 shadow">
              KNOCKOUT IN {telemetry.modeTimer.toFixed(1)}S · {telemetry.eliminatedCount} OUT
            </div>
          )}

          {/* Race Start Countdown */}
          {telemetry.countdown >= 0 && (
            <div
              className={`font-pixel text-3xl sm:text-5xl font-bold hud-text-stroke mt-0.5 ${
                telemetry.countdown === 0 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {telemetry.countdown === 0 ? 'GO!' : telemetry.countdown}
            </div>
          )}

          {/* Wrong Way Warning */}
          {telemetry.wrongWay && telemetry.countdown < 0 && (
            <div className="px-3 py-1 bg-red-600/95 border border-white rounded font-pixel text-[11px] sm:text-xs text-white tracking-wider shadow">
              WRONG WAY
            </div>
          )}
        </div>

        {/* TOP RIGHT: Pause, Utility Buttons & Live Circuit Minimap */}
        <div
          data-testid="hud-top-right"
          className="flex items-start justify-end gap-1.5 sm:gap-2 justify-self-end"
        >
          <div className="flex items-center gap-1 pointer-events-auto">
            {/* Camera View Toggle [C]: MIRROR VIEW / FRONT VIEW */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-camera-btn"
              aria-label={`Switch camera mode (current: ${
                telemetry.cameraMode === 'mirror_view' ? 'MIRROR VIEW' : 'FRONT VIEW'
              })`}
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.playUiClick(700);
                onToggleCamera();
              }}
              className="h-7 sm:h-8 px-1.5 sm:px-2 bg-slate-950/86 hover:bg-slate-900 border border-slate-700 rounded flex items-center gap-1 text-[10px] sm:text-xs font-mono-tabular font-bold text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-sky-400 shrink-0">
                <path d="M4 6h10v3l6-3v12l-6-3v3H4V6zm2 2v8h6V8H6z" />
              </svg>
              <span className="inline sm:hidden">
                {telemetry.cameraMode === 'mirror_view' ? 'MIRROR' : 'FRONT'}
              </span>
              <span className="hidden sm:inline">
                {telemetry.cameraMode === 'mirror_view' ? 'MIRROR VIEW' : 'FRONT VIEW'}
              </span>
            </button>

            {/* Reset Car to Track [R] */}
            <button
              type="button"
              tabIndex={-1}
              aria-label="Reset vehicle onto track"
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.playUiClick(620);
                onResetCar();
              }}
              className="w-7 h-7 sm:w-8 sm:h-8 bg-slate-950/86 hover:bg-slate-900 border border-slate-700 rounded flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-amber-400">
                <path d="M12 5V2L7 6l5 4V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z" />
              </svg>
            </button>

            {/* Audio Mute Toggle [M] */}
            <button
              type="button"
              tabIndex={-1}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-7 h-7 sm:w-8 sm:h-8 bg-slate-950/86 hover:bg-slate-900 border border-slate-700 rounded flex items-center justify-center text-slate-200 cursor-pointer"
            >
              {isMuted ? (
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-red-400">
                  <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current text-emerald-400">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                </svg>
              )}
            </button>

            <FullscreenToggleButton compact />

            {/* Pause Button [P] */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-pause-btn"
              aria-label="Pause game"
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.playUiClick(540);
                onPause();
              }}
              className="h-7 sm:h-8 px-2 bg-slate-950/86 hover:bg-slate-900 border border-slate-700 rounded flex items-center gap-1 text-[10px] sm:text-xs font-mono-tabular font-bold text-slate-100 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
              <span className="hidden sm:inline">PAUSE</span>
            </button>
          </div>

          <LiveCircuitMinimap
            track={track}
            vehicles={vehicles}
            sizeVariant={
              isSmallPhone || isNarrowPortrait
                ? 'small_phone'
                : isMobile
                  ? 'phone'
                  : 'tablet'
            }
          />
        </div>
      </div>

      {/* BOTTOM LANDSCAPE AREA: Bottom-Left Speedometer + Left Thumb Steering | Right Thumb Driving Pedals */}
      <div className={`flex items-end justify-between gap-2 sm:gap-4 ${offsetBottomClass}`}>
        {/* Left column: Speedometer/Gear readout stacked cleanly above Left Thumb Controls */}
        <div className="flex flex-col items-start gap-1.5 sm:gap-2">
          {speedometerCluster}
          {controlLayout === 'left_handed' ? drivingZone : steeringZone}
        </div>

        {/* Right column: Right Thumb Controls (or Steering if Left-Handed) */}
        <div className="flex flex-col items-end">
          {controlLayout === 'left_handed' ? steeringZone : drivingZone}
        </div>
      </div>
    </div>
  );
};
