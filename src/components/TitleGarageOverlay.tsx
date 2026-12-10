import React, { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../game/audioSystem';
import {
  CAREER_SERIES,
  DEFAULT_CONTROL_SETTINGS,
  GAME_MODE_META,
  getTotalCareerStars,
} from '../game/careerSystem';
import { ConnectionState, MultiplayerRoomState } from '../game/multiplayerClient';
import { renderGarageVehiclePreview } from '../game/spriteStackRenderer';
import { TRACKS } from '../game/trackSystem';
import {
  AiDifficulty,
  CameraMode,
  CareerEvent,
  GameMode,
  GraphicsQuality,
  LiveryStyle,
  PlayerProfile,
  TouchControlLayout,
  TouchControlOffsetY,
  TouchControlSize,
  TrackDefinition,
  VehicleCustomization,
  VehicleSpec,
} from '../game/types';
import {
  getDefaultCustomization,
  LIVERY_PRESETS,
  PAINT_PRESETS,
  RIM_PRESETS,
  VEHICLES,
} from '../game/vehicles';
import { AvatarBadge, MultiplayerHubPanel } from './MultiplayerPanel';
import {
  FullscreenToggleButton,
  PWAInstallButton,
  requestLandscapeOrientationLock,
  useViewportFormFactor,
} from './PwaInstallControl';
import { formatRaceTime } from './RacingHud';

export type MainMenuTab = 'maps' | 'career' | 'garage' | 'multiplayer' | 'settings';

interface TitleGarageOverlayProps {
  selectedVehicleId: string;
  selectedTrackId: string;
  selectedMode: GameMode;
  activeCareerEvent: CareerEvent | null;
  profile: PlayerProfile;
  isMuted: boolean;
  cameraMode: CameraMode;
  activeRoom: MultiplayerRoomState | null;
  connectionState: ConnectionState;
  activeTab: MainMenuTab;
  initialMultiplayerSubView?: 'hub' | 'join' | 'friends';
  onChangeTab: (tab: MainMenuTab) => void;
  onOpenIdentityModal: () => void;
  onSelectVehicle: (id: string) => void;
  onUnlockVehicle: (vehicle: VehicleSpec) => void;
  onUpdateCustomization: (vehicleId: string, next: VehicleCustomization) => void;
  onSelectTrack: (id: string) => void;
  onSelectMode: (mode: GameMode) => void;
  onLaunchCareerEvent: (event: CareerEvent) => void;
  onUpdateSettings: (partial: {
    aiDifficulty?: AiDifficulty;
    weatherParticles?: boolean;
    cameraMode?: CameraMode;
    graphicsQuality?: GraphicsQuality;
    controlSize?: TouchControlSize;
    controlOpacity?: number;
    controlLayout?: TouchControlLayout;
    controlOffsetY?: TouchControlOffsetY;
    steeringSensitivity?: number;
    vibrationEnabled?: boolean;
    tutorialCompleted?: boolean;
    masterVolume?: number;
    musicVolume?: number;
    vehicleVolume?: number;
    ambientVolume?: number;
    audioMuted?: boolean;
  }) => void;
  onToggleCameraMode: () => void;
  onToggleMute: () => void;
  onStartRace: () => void;
}

function TrackMinimapPreview({ track }: { track: TrackDefinition }) {
  const samples = track.samples;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }

  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const sc = 80 / Math.max(w, h);
  const ox = (100 - w * sc) * 0.5;
  const oy = (100 - h * sc) * 0.5;

  const toSvg = (wx: number, wy: number) => ({
    x: ox + (wx - minX) * sc,
    y: oy + (wy - minY) * sc,
  });

  const pathD =
    samples
      .filter((_, idx) => idx % 4 === 0)
      .map((s, idx) => {
        const p = toSvg(s.x, s.y);
        return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  const start = toSvg(samples[0].x, samples[0].y);

  return (
    <svg
      viewBox="0 0 100 100"
      className="w-16 h-12 sm:w-20 sm:h-14 shrink-0 bg-slate-950/90 border border-slate-800 rounded"
      aria-label={`${track.name} circuit layout`}
    >
      <path d={pathD} fill="none" stroke="#334155" strokeWidth="7" strokeLinejoin="round" />
      <path d={pathD} fill="none" stroke="#f8fafc" strokeWidth="3" strokeLinejoin="round" />
      <circle cx={start.x} cy={start.y} r="4.5" fill="#ef4444" />
    </svg>
  );
}

export const TitleGarageOverlay: React.FC<TitleGarageOverlayProps> = ({
  selectedVehicleId,
  selectedTrackId,
  selectedMode,
  activeCareerEvent,
  profile,
  isMuted,
  cameraMode,
  activeRoom,
  connectionState,
  activeTab,
  initialMultiplayerSubView,
  onChangeTab,
  onOpenIdentityModal,
  onSelectVehicle,
  onUnlockVehicle,
  onUpdateCustomization,
  onSelectTrack,
  onSelectMode,
  onLaunchCareerEvent,
  onUpdateSettings,
  onToggleCameraMode,
  onToggleMute,
  onStartRace,
}) => {
  const [explodedSlices, setExplodedSlices] = useState(false);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(CAREER_SERIES[0].id);
  const [manualTurntableYaw, setManualTurntableYaw] = useState<number | null>(null);
  const dragStartRef = useRef<{ x: number; yaw: number } | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayScrollRef = useRef<HTMLDivElement | null>(null);
  const mapGridScrollRef = useRef<HTMLDivElement | null>(null);
  const careerScrollRef = useRef<HTMLDivElement | null>(null);
  const settingsScrollRef = useRef<HTMLDivElement | null>(null);
  const { isMobile, isTablet } = useViewportFormFactor();

  // Reset scroll containers to top whenever switching main menu tabs so destination tabs (e.g. Garage -> Maps) never stay scrolled out of view
  useEffect(() => {
    if (overlayScrollRef.current) overlayScrollRef.current.scrollTop = 0;
    if (mapGridScrollRef.current) mapGridScrollRef.current.scrollTop = 0;
    if (careerScrollRef.current) careerScrollRef.current.scrollTop = 0;
    if (settingsScrollRef.current) settingsScrollRef.current.scrollTop = 0;
  }, [activeTab]);

  const selectedVehicle: VehicleSpec =
    VEHICLES.find((v) => v.id === selectedVehicleId) || VEHICLES[0];
  const selectedTrack: TrackDefinition =
    TRACKS.find((t) => t.id === selectedTrackId) || TRACKS[0];

  const isVehicleUnlocked = profile.unlockedVehicles.includes(selectedVehicle.id);
  const currentCustomization: VehicleCustomization =
    profile.customizations[selectedVehicle.id] || getDefaultCustomization(selectedVehicle);

  const totalStars = getTotalCareerStars(profile);
  const playerLevel = profile.level;
  const xpProgressPct = Math.min(100, Math.round(((profile.xp % 1000) / 1000) * 100));
  const trackRec = profile.trackRecords[selectedTrack.id] || { bestLap: null, bestDrift: 0 };

  // Rotate 2.5D sprite-stacked vehicle preview in Garage (auto-rotate unless touch-dragged)
  useEffect(() => {
    if (activeTab !== 'garage') return;
    let angle = manualTurntableYaw ?? -0.55;
    if (previewCanvasRef.current) {
      renderGarageVehiclePreview(
        previewCanvasRef.current,
        selectedVehicle,
        angle,
        explodedSlices,
        currentCustomization
      );
    }
    if (manualTurntableYaw !== null) {
      return;
    }
    const timer = window.setInterval(() => {
      angle += 0.035;
      if (previewCanvasRef.current) {
        renderGarageVehiclePreview(
          previewCanvasRef.current,
          selectedVehicle,
          angle,
          explodedSlices,
          currentCustomization
        );
      }
    }, 33);
    return () => clearInterval(timer);
  }, [activeTab, selectedVehicle, explodedSlices, currentCustomization, manualTurntableYaw]);

  const selectedSeries =
    CAREER_SERIES.find((s) => s.id === selectedSeriesId) || CAREER_SERIES[0];

  return (
    <div
      ref={overlayScrollRef}
      data-testid="title-garage-overlay"
      className="fixed inset-0 z-20 flex flex-col justify-start gap-2 sm:gap-3 p-2 sm:p-3.5 lg:p-5 pointer-events-auto safe-area-hud overflow-y-auto overflow-x-hidden touch-pan-y overscroll-contain"
    >
      {/* Measured left-side scrim leaving right side of live 2.5D circuit tour open */}
      <div
        className="fixed inset-0 -z-10 pointer-events-none"
        style={{
          background: isMobile
            ? 'linear-gradient(180deg, rgba(9,13,22,0.92) 0%, rgba(9,13,22,0.88) 70%, rgba(9,13,22,0.95) 100%)'
            : 'linear-gradient(90deg, rgba(9,13,22,0.95) 0%, rgba(9,13,22,0.84) 52%, rgba(9,13,22,0.22) 80%, rgba(9,13,22,0.06) 100%)',
        }}
      />

      {/* Top Row: Bespoke Inline SVG Motorsport Title Emblem Lockup + Player Profile Card */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-3 pointer-events-auto">
        <div className="max-w-[230px] sm:max-w-md lg:max-w-xl shrink-0">
          <svg
            viewBox="0 0 460 74"
            className="w-48 sm:w-72 lg:w-88 h-auto drop-shadow"
            role="img"
            aria-label="Apex Stack GP — 2.5D Sprite-Stack Racing"
          >
            <polygon points="8,6 442,6 430,68 0,68" fill="#0f172a" stroke="#ef4444" strokeWidth="3" />
            <polygon points="14,10 88,10 78,64 6,64" fill="#dc2626" />
            <rect x="20" y="16" width="12" height="12" fill="#f8fafc" />
            <rect x="32" y="16" width="12" height="12" fill="#090d16" />
            <rect x="44" y="16" width="12" height="12" fill="#f8fafc" />
            <rect x="20" y="28" width="12" height="12" fill="#090d16" />
            <rect x="32" y="28" width="12" height="12" fill="#f8fafc" />
            <rect x="44" y="28" width="12" height="12" fill="#090d16" />
            <rect x="20" y="40" width="12" height="12" fill="#f8fafc" />
            <rect x="32" y="40" width="12" height="12" fill="#090d16" />
            <rect x="44" y="40" width="12" height="12" fill="#f8fafc" />
            <text
              x="100"
              y="38"
              fill="#f8fafc"
              fontFamily="'Silkscreen', monospace"
              fontWeight="700"
              fontSize="24"
              letterSpacing="1"
            >
              APEX STACK GP
            </text>
            <text
              x="102"
              y="56"
              fill="#facc15"
              fontFamily="'JetBrains Mono', monospace"
              fontWeight="700"
              fontSize="10.5"
              letterSpacing="2"
            >
              WORLD TOUR · 8 CIRCUITS · ONLINE MP
            </text>
          </svg>
        </div>

        {/* Player Identity, Level/XP Bar, Credits, Stars & PWA Install */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs font-mono-tabular text-slate-200 bg-slate-950/92 border border-slate-800 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded shadow-lg max-w-full min-w-0">
          <button
            type="button"
            data-testid="open-profile-btn"
            onClick={() => {
              soundEngine.playUiClick(700);
              onOpenIdentityModal();
            }}
            className="flex items-center gap-2 pr-2 border-r border-slate-800 hover:text-white cursor-pointer text-left min-w-0"
            title="Edit Player Identity & Profile"
          >
            <AvatarBadge avatarId={profile.identity.avatarId} size="sm" />
            <div className="leading-tight min-w-0">
              <div className="font-bold text-white text-[11px] sm:text-xs truncate max-w-[110px] sm:max-w-[150px]">
                {profile.identity.displayName}
              </div>
              <div className="text-[10px] text-slate-400 truncate max-w-[125px] sm:max-w-[160px]">
                @{profile.identity.username}
                {profile.identity.isGuest ? ' (GUEST)' : ''}
              </div>
            </div>
          </button>

          <div className="flex flex-col justify-center">
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-amber-400 font-bold">LVL {playerLevel}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400 font-bold">
                {profile.credits.toLocaleString()} CR
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-yellow-300 font-bold">★ {totalStars}/54</span>
            </div>
            <div className="w-full h-1 bg-slate-800 rounded overflow-hidden mt-0.5">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${xpProgressPct}%` }}
              />
            </div>
          </div>

          <FullscreenToggleButton />
          <PWAInstallButton />
        </div>
      </div>

      {/* Left/Center Focal Panel: Maps, Career, Garage, Online Multiplayer, Options */}
      <div
        data-testid="main-menu-panel"
        className={`w-full shrink-0 ${
          isTablet ? 'max-w-3xl' : 'max-w-2xl'
        } bg-slate-950/94 border border-slate-800 rounded-md p-2.5 sm:p-4 shadow-2xl pointer-events-auto`}
      >
        {/* 5-Tab Navigation Bar: Responsive 2-row grid on compact mobile (<640px), 5-column row on >=640px */}
        <nav
          aria-label="Main Menu Navigation"
          data-testid="main-menu-tabs"
          className="grid grid-cols-6 sm:grid-cols-5 gap-1.5 p-1.5 bg-slate-900 border border-slate-800 rounded mb-2.5 sm:mb-3"
        >
          <button
            type="button"
            data-testid="tab-maps"
            aria-current={activeTab === 'maps' ? 'page' : undefined}
            onClick={() => {
              soundEngine.playUiClick(640);
              onChangeTab('maps');
            }}
            className={`col-span-2 sm:col-span-1 min-h-[38px] py-2 px-2 text-[11px] sm:text-xs font-bold tracking-tight rounded border transition-colors cursor-pointer flex items-center justify-center text-center leading-tight ${
              activeTab === 'maps'
                ? 'bg-red-600 text-white border-red-400 shadow-sm'
                : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700'
            }`}
          >
            01. MAPS ({TRACKS.length})
          </button>
          <button
            type="button"
            data-testid="tab-career"
            aria-current={activeTab === 'career' ? 'page' : undefined}
            onClick={() => {
              soundEngine.playUiClick(660);
              onChangeTab('career');
            }}
            className={`col-span-2 sm:col-span-1 min-h-[38px] py-2 px-2 text-[11px] sm:text-xs font-bold tracking-tight rounded border transition-colors cursor-pointer flex items-center justify-center text-center leading-tight ${
              activeTab === 'career'
                ? 'bg-red-600 text-white border-red-400 shadow-sm'
                : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700'
            }`}
          >
            02. CAREER (6)
          </button>
          <button
            type="button"
            data-testid="tab-garage"
            aria-current={activeTab === 'garage' ? 'page' : undefined}
            onClick={() => {
              soundEngine.playUiClick(700);
              onChangeTab('garage');
            }}
            className={`col-span-2 sm:col-span-1 min-h-[38px] py-2 px-2 text-[11px] sm:text-xs font-bold tracking-tight rounded border transition-colors cursor-pointer flex items-center justify-center text-center leading-tight ${
              activeTab === 'garage'
                ? 'bg-red-600 text-white border-red-400 shadow-sm'
                : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700'
            }`}
          >
            03. GARAGE ({VEHICLES.length})
          </button>
          <button
            type="button"
            data-testid="tab-multiplayer"
            aria-current={activeTab === 'multiplayer' ? 'page' : undefined}
            onClick={() => {
              soundEngine.playUiClick(720);
              onChangeTab('multiplayer');
            }}
            className={`col-span-3 sm:col-span-1 min-h-[38px] py-2 px-2 text-[11px] sm:text-xs font-bold tracking-tight rounded border transition-colors cursor-pointer flex items-center justify-center gap-1 text-center leading-tight ${
              activeTab === 'multiplayer'
                ? 'bg-red-600 text-white border-red-400 shadow-sm'
                : 'bg-slate-950/70 border-slate-800 text-amber-300 hover:text-white hover:border-slate-700'
            }`}
          >
            <span>04. MULTIPLAYER</span>
            {activeRoom && (
              <span className="px-1 py-0.5 bg-emerald-500 text-slate-950 rounded text-[9px] font-mono-tabular font-extrabold">
                {activeRoom.code}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="tab-settings"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            onClick={() => {
              soundEngine.playUiClick(740);
              onChangeTab('settings');
            }}
            className={`col-span-3 sm:col-span-1 min-h-[38px] py-2 px-2 text-[11px] sm:text-xs font-bold tracking-tight rounded border transition-colors cursor-pointer flex items-center justify-center text-center leading-tight ${
              activeTab === 'settings'
                ? 'bg-red-600 text-white border-red-400 shadow-sm'
                : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700'
            }`}
          >
            05. OPTIONS
          </button>
        </nav>

        {/* TAB 1: 8-MAP WORLD COLLECTION & QUICK RACE SELECTOR */}
        {activeTab === 'maps' && (
          <div data-testid="maps-panel" className="space-y-2.5">
            {/* Active Selected Map Highlight Panel */}
            <div className="flex items-center gap-2.5 sm:gap-3 p-2 sm:p-2.5 bg-slate-900/95 border border-slate-700 rounded">
              <TrackMinimapPreview track={selectedTrack} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] font-mono-tabular text-amber-400">
                  <span>{selectedTrack.mapNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTrack.biome}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTrack.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTrack.defaultLaps} Laps</span>
                </div>
                <div className="text-sm sm:text-base font-bold text-white truncate">
                  {selectedTrack.name}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-300 line-clamp-1 mt-0.5">
                  {selectedTrack.characteristics.join(' · ')}
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[10px] sm:text-[11px] font-mono-tabular text-slate-400 mt-1">
                  <span>
                    BEST LAP:{' '}
                    <strong className="text-emerald-400">
                      {formatRaceTime(trackRec.bestLap)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    BEST DRIFT:{' '}
                    <strong className="text-amber-400">
                      {trackRec.bestDrift.toLocaleString()} PTS
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            {/* 8-Map Grid Selector: Independently scrollable on compact mobile & fully visible on larger screens */}
            <div
              ref={mapGridScrollRef}
              data-testid="map-selection-grid"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-[340px] sm:max-h-none overflow-y-auto touch-pan-y overscroll-contain pr-0.5"
            >
              {TRACKS.map((track) => {
                const isSelected = track.id === selectedTrackId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    data-testid={`select-map-${track.id}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      soundEngine.playUiClick(620);
                      onSelectTrack(track.id);
                    }}
                    className={`min-h-[64px] p-2.5 rounded border text-left transition-colors cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'bg-slate-800 border-red-500 ring-1 ring-red-500/70 text-white'
                        : 'bg-slate-900/85 border-slate-800 text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono-tabular text-amber-400">
                      <span>{track.mapNumber}</span>
                      <span>{track.difficulty}</span>
                    </div>
                    <div className="text-xs font-bold text-white truncate mt-0.5">{track.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">{track.biome}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: 6-SERIES CAREER MODE PROGRESSION */}
        {activeTab === 'career' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
              {CAREER_SERIES.map((series, idx) => {
                const isLocked = totalStars < series.requiredStars;
                const isSelected = series.id === selectedSeries.id;
                const seriesStars = series.events.reduce(
                  (acc, ev) => acc + (profile.completedEvents[ev.id]?.stars || 0),
                  0
                );
                return (
                  <button
                    key={series.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(650);
                      setSelectedSeriesId(series.id);
                    }}
                    className={`p-1.5 rounded border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-800 border-red-500 text-white'
                        : isLocked
                          ? 'bg-slate-950/70 border-slate-800/70 text-slate-500'
                          : 'bg-slate-900/85 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-[10px] font-mono-tabular text-amber-400 flex justify-between">
                      <span>S0{idx + 1}</span>
                      <span>{isLocked ? `${series.requiredStars}★` : `${seriesStars}/9★`}</span>
                    </div>
                    <div className="text-[11px] font-bold truncate mt-0.5">
                      {series.title
                        .replace(/^\d+\.\s*/, '')
                        .replace(' Series', '')
                        .replace(' Championship', '')}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded px-3 py-2">
              <div>
                <div className="text-xs font-bold text-white">{selectedSeries.title}</div>
                <div className="text-[11px] text-slate-400">{selectedSeries.subtitle}</div>
              </div>
              <div className="text-right font-mono-tabular text-xs">
                {totalStars < selectedSeries.requiredStars ? (
                  <span className="text-amber-400">
                    Requires {selectedSeries.requiredStars} ★ (Have {totalStars} ★)
                  </span>
                ) : (
                  <span className="text-emerald-400 font-bold">SERIES UNLOCKED</span>
                )}
              </div>
            </div>

            <div
              ref={careerScrollRef}
              className="space-y-1.5 max-h-[260px] sm:max-h-[280px] overflow-y-auto touch-pan-y overscroll-contain pr-0.5"
            >
              {selectedSeries.events.map((ev) => {
                const track = TRACKS.find((t) => t.id === ev.trackId) || TRACKS[0];
                const stars = profile.completedEvents[ev.id]?.stars || 0;
                const seriesLocked = totalStars < selectedSeries.requiredStars;
                const isActiveEvent = activeCareerEvent?.id === ev.id;
                return (
                  <div
                    key={ev.id}
                    className={`flex items-center justify-between gap-2 p-2 sm:p-2.5 rounded border ${
                      isActiveEvent
                        ? 'bg-slate-800 border-red-500'
                        : 'bg-slate-900/85 border-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular text-amber-400">
                        <span>{GAME_MODE_META[ev.gameMode]?.shortLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{track.name}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-400">+{ev.rewardCredits} CR</span>
                      </div>
                      <div className="text-xs font-bold text-white truncate">{ev.title}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Target: {ev.targetObjective}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-xs font-mono-tabular text-yellow-400">
                        {'★'.repeat(stars)}
                        <span className="text-slate-700">{'★'.repeat(3 - stars)}</span>
                      </div>
                      <button
                        type="button"
                        disabled={seriesLocked}
                        onClick={() => {
                          soundEngine.playUiClick(820);
                          onLaunchCareerEvent(ev);
                        }}
                        className={`px-2.5 py-1.5 rounded text-[11px] font-bold font-mono-tabular transition-colors cursor-pointer ${
                          seriesLocked
                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            : 'bg-red-600 hover:bg-red-500 text-white'
                        }`}
                      >
                        {seriesLocked ? 'LOCKED' : 'RACE'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: GARAGE (6 CARS), INTERACTIVE TOUCH TURNTABLE & PAINT/LIVERY CUSTOMIZATION */}
        {activeTab === 'garage' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 items-center bg-slate-900/90 border border-slate-800 rounded p-2.5">
              {/* Interactive 2.5D Stacked-Slice Turntable Canvas (supports touch drag & buttons) */}
              <div className="relative flex flex-col items-center">
                <canvas
                  ref={previewCanvasRef}
                  width={200}
                  height={145}
                  className="w-[180px] h-[130px] sm:w-[200px] sm:h-[145px] pixelated cursor-grab active:cursor-grabbing touch-none"
                  data-testid="garage-preview-canvas"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const startYaw = manualTurntableYaw ?? -0.55;
                    setManualTurntableYaw(startYaw);
                    dragStartRef.current = { x: e.clientX, yaw: startYaw };
                  }}
                  onPointerMove={(e) => {
                    if (!dragStartRef.current) return;
                    const deltaX = e.clientX - dragStartRef.current.x;
                    setManualTurntableYaw(dragStartRef.current.yaw + deltaX * 0.025);
                  }}
                  onPointerUp={() => {
                    dragStartRef.current = null;
                  }}
                  onPointerCancel={() => {
                    dragStartRef.current = null;
                  }}
                />
                <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(640);
                      setManualTurntableYaw((prev) => (prev ?? -0.55) - 0.45);
                    }}
                    className="px-2.5 py-1.5 text-[10px] font-mono-tabular bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded cursor-pointer"
                    aria-label="Rotate vehicle left"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(750);
                      setExplodedSlices((prev) => !prev);
                    }}
                    className="px-2.5 py-1.5 text-[10px] font-mono-tabular font-semibold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {explodedSlices ? 'Assemble 16 Slices' : 'Inspect 16 Slices'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(640);
                      setManualTurntableYaw((prev) => (prev ?? -0.55) + 0.45);
                    }}
                    className="px-2.5 py-1.5 text-[10px] font-mono-tabular bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded cursor-pointer"
                    aria-label="Rotate vehicle right"
                  >
                    ▶
                  </button>
                  {!isVehicleUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(800);
                        onUnlockVehicle(selectedVehicle);
                      }}
                      className="px-2 py-1 text-[10px] font-mono-tabular font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      UNLOCK ({selectedVehicle.unlockCost} CR)
                    </button>
                  )}
                </div>
              </div>

              {/* Selected Vehicle Specs & Customization Controls */}
              <div className="space-y-2">
                <div>
                  <div className="text-[11px] font-mono-tabular text-amber-400">
                    {selectedVehicle.category} ·{' '}
                    {isVehicleUnlocked ? 'OWNED' : `${selectedVehicle.unlockCost} CR`}
                  </div>
                  <h2 className="text-base font-bold text-white leading-tight">
                    {selectedVehicle.name}
                  </h2>
                </div>

                {/* Compact Performance Bars */}
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 font-mono-tabular text-[10px]">
                  <div>
                    <div className="flex justify-between text-slate-300">
                      <span>SPEED</span>
                      <span>{Math.round(selectedVehicle.stats.topSpeed * 0.3)} KM/H</span>
                    </div>
                    <div className="h-1 bg-slate-800 rounded overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-red-500"
                        style={{ width: `${(selectedVehicle.stats.topSpeed / 950) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-300">
                      <span>ACCEL</span>
                      <span>{(selectedVehicle.stats.acceleration / 100).toFixed(1)}</span>
                    </div>
                    <div className="h-1 bg-slate-800 rounded overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-amber-400"
                        style={{ width: `${(selectedVehicle.stats.acceleration / 850) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-300">
                      <span>GRIP</span>
                      <span>{selectedVehicle.stats.handling.toFixed(1)}</span>
                    </div>
                    <div className="h-1 bg-slate-800 rounded overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${selectedVehicle.stats.handling * 10}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-300">
                      <span>DRIFT</span>
                      <span>{selectedVehicle.stats.driftControl.toFixed(1)}</span>
                    </div>
                    <div className="h-1 bg-slate-800 rounded overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-sky-400"
                        style={{ width: `${selectedVehicle.stats.driftControl * 10}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Paint, Livery & Rim Shop Controls */}
                <div className="pt-1 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-mono-tabular text-slate-400">PAINT</span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {PAINT_PRESETS.map((p) => (
                        <button
                          key={p.name}
                          type="button"
                          title={p.name}
                          aria-label={`Paint ${p.name}`}
                          onClick={() => {
                            soundEngine.playUiClick(690);
                            onUpdateCustomization(selectedVehicle.id, {
                              ...currentCustomization,
                              paintPrimary: p.primary,
                              paintSecondary: p.secondary,
                            });
                          }}
                          className={`w-6 h-6 sm:w-5 sm:h-5 rounded-xs border cursor-pointer ${
                            currentCustomization.paintPrimary === p.primary
                              ? 'border-white ring-2 ring-white'
                              : 'border-slate-700'
                          }`}
                          style={{ backgroundColor: p.primary }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-mono-tabular text-slate-400">RIMS</span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {RIM_PRESETS.map((r) => (
                        <button
                          key={r.name}
                          type="button"
                          title={r.name}
                          aria-label={`Rims ${r.name}`}
                          onClick={() => {
                            soundEngine.playUiClick(710);
                            onUpdateCustomization(selectedVehicle.id, {
                              ...currentCustomization,
                              rimColor: r.color,
                            });
                          }}
                          className={`w-6 h-6 sm:w-5 sm:h-5 rounded-full border cursor-pointer ${
                            currentCustomization.rimColor === r.color
                              ? 'border-white ring-2 ring-white'
                              : 'border-slate-700'
                          }`}
                          style={{ backgroundColor: r.color }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-mono-tabular text-slate-400">LIVERY</span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {LIVERY_PRESETS.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick(730);
                            onUpdateCustomization(selectedVehicle.id, {
                              ...currentCustomization,
                              livery: l.id as LiveryStyle,
                            });
                          }}
                          className={`px-2 py-1 text-[10px] font-mono-tabular rounded border cursor-pointer ${
                            currentCustomization.livery === l.id
                              ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 6-Vehicle Roster Selector Buttons */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {VEHICLES.map((v) => {
                const isSelected = v.id === selectedVehicleId;
                const unlocked = profile.unlockedVehicles.includes(v.id);
                const custom = profile.customizations[v.id] || getDefaultCustomization(v);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(580);
                      setManualTurntableYaw(null);
                      onSelectVehicle(v.id);
                    }}
                    className={`p-1.5 text-left rounded border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-800 border-red-500 text-white'
                        : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1">
                        <span
                          className="w-2.5 h-2.5 rounded-xs border border-slate-700 shrink-0"
                          style={{ backgroundColor: custom.paintPrimary }}
                        />
                        <span
                          className="w-2 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: custom.paintSecondary }}
                        />
                      </div>
                      {!unlocked && (
                        <span className="text-[9px] font-mono-tabular text-amber-400">
                          {v.unlockCost}CR
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-bold truncate">{v.name}</div>
                    <div className="text-[10px] font-mono-tabular text-slate-400">
                      {Math.round(v.stats.topSpeed * 0.3)} km/h
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: ONLINE MULTIPLAYER WITH FRIENDS & INVITATION CODES */}
        {activeTab === 'multiplayer' && (
          <MultiplayerHubPanel
            profile={profile}
            selectedVehicleId={selectedVehicleId}
            selectedTrackId={selectedTrackId}
            selectedMode={selectedMode}
            activeRoom={activeRoom}
            connectionState={connectionState}
            initialSubView={initialMultiplayerSubView}
            onSelectVehicle={onSelectVehicle}
            onUpdateCustomization={onUpdateCustomization}
            onOpenIdentityModal={onOpenIdentityModal}
          />
        )}

        {/* TAB 5: OPTIONS, GRAPHICS QUALITY & MOBILE/TABLET TOUCH CUSTOMIZATION */}
        {activeTab === 'settings' && (
          <div
            ref={settingsScrollRef}
            className="space-y-2 font-mono-tabular text-xs max-h-[340px] sm:max-h-[360px] overflow-y-auto touch-pan-y overscroll-contain pr-1"
          >
            {/* Quick Action Bar: Reset Controls to Defaults & Replay Control Tutorial */}
            <div className="p-2 bg-slate-900/95 border border-slate-800 rounded flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] text-slate-300 font-bold">
                LANDSCAPE MOBILE &amp; TABLET CONTROL PRESETS
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="reset-controls-btn"
                  onClick={() => {
                    soundEngine.playUiClick(640);
                    onUpdateSettings({ ...DEFAULT_CONTROL_SETTINGS });
                  }}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                >
                  RESET CONTROLS TO DEFAULTS
                </button>

                <button
                  type="button"
                  data-testid="replay-tutorial-btn"
                  onClick={() => {
                    soundEngine.playUiClick(740);
                    onUpdateSettings({ tutorialCompleted: false });
                  }}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-amber-500/60 text-[10px] font-bold text-amber-300 cursor-pointer"
                >
                  {profile.settings.tutorialCompleted
                    ? 'REPLAY CONTROL TUTORIAL'
                    : 'TUTORIAL QUEUED FOR NEXT RACE'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {/* Camera Angle Selector: Exclusively MIRROR VIEW and FRONT VIEW */}
              <div
                data-testid="camera-mode-selector"
                className="p-2.5 bg-slate-900/90 border border-slate-800 rounded sm:col-span-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                  <span className="text-[10px] text-slate-400 font-bold">
                    DRIVING CAMERA ANGLE (2D / 2.5D PERSPECTIVE)
                  </span>
                  <span className="text-[10px] text-sky-400 font-bold">
                    {cameraMode === 'mirror_view'
                      ? 'MIRROR VIEW · FORWARD + REAR MIRROR'
                      : 'FRONT VIEW · FRONT HOOD PERSPECTIVE'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="camera-mode-mirror_view"
                    onClick={() => {
                      soundEngine.playUiClick(690);
                      onUpdateSettings({ cameraMode: 'mirror_view' });
                    }}
                    className={`py-2 px-2.5 rounded font-bold uppercase text-[10px] border cursor-pointer text-left transition-colors ${
                      cameraMode === 'mirror_view'
                        ? 'bg-sky-600 border-sky-300 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-extrabold">01. MIRROR VIEW</div>
                    <div className="text-[9px] opacity-85 font-normal">
                      2.5D driving view + live rear-view mirror
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="camera-mode-front_view"
                    onClick={() => {
                      soundEngine.playUiClick(690);
                      onUpdateSettings({ cameraMode: 'front_view' });
                    }}
                    className={`py-2 px-2.5 rounded font-bold uppercase text-[10px] border cursor-pointer text-left transition-colors ${
                      cameraMode === 'front_view'
                        ? 'bg-sky-600 border-sky-300 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-extrabold">02. FRONT VIEW</div>
                    <div className="text-[9px] opacity-85 font-normal">
                      Front-of-vehicle perspective looking ahead
                    </div>
                  </button>
                </div>
              </div>

              {/* 4-Channel Audio Mixer & Circuit Electronic Soundtrack Panel */}
              <div
                data-testid="audio-mixer-panel"
                className="p-2.5 bg-slate-900/90 border border-slate-800 rounded sm:col-span-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                  <div>
                    <div className="text-[10px] text-slate-400 font-bold">
                      4-CHANNEL AUDIO MIXER &amp; ELECTRONIC SOUNDTRACK
                    </div>
                    <div className="text-[10px] text-emerald-400 font-bold">
                      {soundEngine.getCircuitMusicProfile(selectedTrack.id).title} ·{' '}
                      {soundEngine.getCircuitMusicProfile(selectedTrack.id).style}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="mixer-mute-btn"
                    onClick={() => {
                      onToggleMute();
                    }}
                    className={`px-2.5 py-1 rounded font-bold text-[10px] border cursor-pointer ${
                      isMuted
                        ? 'bg-red-600 border-red-400 text-white'
                        : 'bg-emerald-700/80 border-emerald-400 text-white'
                    }`}
                  >
                    {isMuted ? 'AUDIO MUTED (UNMUTE)' : 'AUDIO ACTIVE (MUTE)'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Master Volume */}
                  <div className="bg-slate-950/70 border border-slate-800 rounded p-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>MASTER VOLUME</span>
                      <span className="text-white font-bold">
                        {Math.round((profile.settings.masterVolume ?? 0.8) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="slider-master-volume"
                      aria-label="Master volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={profile.settings.masterVolume ?? 0.8}
                      onChange={(e) =>
                        onUpdateSettings({ masterVolume: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </div>

                  {/* Music Volume */}
                  <div className="bg-slate-950/70 border border-slate-800 rounded p-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>ELECTRONIC MUSIC</span>
                      <span className="text-sky-400 font-bold">
                        {Math.round((profile.settings.musicVolume ?? 0.7) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="slider-music-volume"
                      aria-label="Music volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={profile.settings.musicVolume ?? 0.7}
                      onChange={(e) =>
                        onUpdateSettings({ musicVolume: Number(e.target.value) })
                      }
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                  </div>

                  {/* Vehicle SFX Volume */}
                  <div className="bg-slate-950/70 border border-slate-800 rounded p-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>VEHICLE ENGINE &amp; TIRES</span>
                      <span className="text-amber-400 font-bold">
                        {Math.round((profile.settings.vehicleVolume ?? 0.85) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="slider-vehicle-volume"
                      aria-label="Vehicle sound effects volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={profile.settings.vehicleVolume ?? 0.85}
                      onChange={(e) =>
                        onUpdateSettings({ vehicleVolume: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </div>

                  {/* Environmental Ambience Volume */}
                  <div className="bg-slate-950/70 border border-slate-800 rounded p-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>CIRCUIT AMBIENCE</span>
                      <span className="text-red-400 font-bold">
                        {Math.round((profile.settings.ambientVolume ?? 0.65) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="slider-ambient-volume"
                      aria-label="Environmental ambience volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={profile.settings.ambientVolume ?? 0.65}
                      onChange={(e) =>
                        onUpdateSettings({ ambientVolume: Number(e.target.value) })
                      }
                      className="w-full accent-red-400 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Touch Control Layout (Right-Handed Recommended vs Left-Handed) */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="text-[10px] text-slate-400 mb-1.5">
                  TOUCH CONTROL LAYOUT (LANDSCAPE)
                </div>
                <div className="flex gap-1">
                  {(
                    [
                      { id: 'standard', label: 'RIGHT-HAND (REC)' },
                      { id: 'left_handed', label: 'LEFT-HANDED' },
                    ] as { id: TouchControlLayout; label: string }[]
                  ).map((lay) => (
                    <button
                      key={lay.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        onUpdateSettings({ controlLayout: lay.id });
                      }}
                      className={`flex-1 py-1.5 rounded font-bold uppercase text-[10px] border cursor-pointer ${
                        profile.settings.controlLayout === lay.id ||
                        (lay.id === 'standard' && profile.settings.controlLayout === 'arcade')
                          ? 'bg-sky-600 border-sky-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {lay.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Touch Control Button Size */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="text-[10px] text-slate-400 mb-1.5">
                  TOUCH CONTROL SIZE (PHONE / TABLET)
                </div>
                <div className="flex gap-1">
                  {(['compact', 'standard', 'large'] as TouchControlSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        onUpdateSettings({ controlSize: sz });
                      }}
                      className={`flex-1 py-1.5 rounded font-bold uppercase text-[10px] border cursor-pointer ${
                        profile.settings.controlSize === sz
                          ? 'bg-sky-600 border-sky-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              {/* Steering Sensitivity Slider */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span>STEERING SENSITIVITY</span>
                  <span className="text-sky-400 font-bold">
                    {Math.round((profile.settings.steeringSensitivity ?? 1.0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Steering sensitivity"
                  min={0.7}
                  max={1.35}
                  step={0.05}
                  value={profile.settings.steeringSensitivity ?? 1.0}
                  onChange={(e) =>
                    onUpdateSettings({ steeringSensitivity: Number(e.target.value) })
                  }
                  className="w-full accent-sky-500 cursor-pointer"
                />
                <div className="flex justify-between text-[9px] text-slate-400 mt-0.5">
                  <span>SMOOTH (70%)</span>
                  <span>BALANCED (100%)</span>
                  <span>QUICK (135%)</span>
                </div>
              </div>

              {/* Touch Control Opacity & Vertical Position */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span>CONTROL OPACITY</span>
                  <span className="text-white font-bold">
                    {Math.round(profile.settings.controlOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Control opacity"
                  min={0.45}
                  max={1}
                  step={0.05}
                  value={profile.settings.controlOpacity}
                  onChange={(e) =>
                    onUpdateSettings({ controlOpacity: Number(e.target.value) })
                  }
                  className="w-full accent-red-500 cursor-pointer"
                />
                <div className="flex gap-1 mt-1.5">
                  {(['low', 'mid', 'high'] as TouchControlOffsetY[]).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        onUpdateSettings({ controlOffsetY: pos });
                      }}
                      className={`flex-1 py-1 rounded font-bold uppercase text-[9px] border cursor-pointer ${
                        profile.settings.controlOffsetY === pos
                          ? 'bg-amber-500 border-amber-300 text-slate-950'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      POS: {pos}
                    </button>
                  ))}
                </div>
              </div>

              {/* Adaptive Graphics Quality Preset */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="text-[10px] text-slate-400 mb-1.5">
                  GRAPHICS QUALITY & PIXEL SCALING
                </div>
                <div className="flex gap-1">
                  {(['performance', 'balanced', 'high'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        onUpdateSettings({ graphicsQuality: q });
                      }}
                      className={`flex-1 py-1.5 rounded font-bold uppercase text-[10px] border cursor-pointer ${
                        profile.settings.graphicsQuality === q
                          ? 'bg-red-600 border-red-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {q === 'performance' ? 'PERF' : q === 'balanced' ? 'BALANCED' : 'HIGH'}
                    </button>
                  ))}
                </div>
              </div>

              {/* AI Difficulty Selector */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded">
                <div className="text-[10px] text-slate-400 mb-1.5">AI RACER DIFFICULTY</div>
                <div className="flex gap-1">
                  {(['rookie', 'pro', 'elite'] as AiDifficulty[]).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        onUpdateSettings({ aiDifficulty: diff });
                      }}
                      className={`flex-1 py-1.5 rounded font-bold uppercase text-[10px] border cursor-pointer ${
                        profile.settings.aiDifficulty === diff
                          ? 'bg-red-600 border-red-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {diff}
                    </button>
                  ))}
                </div>
              </div>

              {/* Weather, Camera, Audio & Vibration Toggles */}
              <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded sm:col-span-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(680);
                      onUpdateSettings({
                        vibrationEnabled: !profile.settings.vibrationEnabled,
                      });
                    }}
                    className="py-1.5 px-2 rounded font-bold text-[10px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-400 cursor-pointer"
                  >
                    VIBRATION: {profile.settings.vibrationEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(680);
                      onUpdateSettings({
                        weatherParticles: !profile.settings.weatherParticles,
                      });
                    }}
                    className="py-1.5 px-2 rounded font-bold text-[10px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-400 cursor-pointer"
                  >
                    WEATHER: {profile.settings.weatherParticles ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick(680);
                      onToggleCameraMode();
                    }}
                    className="py-1.5 px-2 rounded font-bold text-[10px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
                  >
                    CAM: {cameraMode === 'mirror_view' ? 'MIRROR VIEW' : 'FRONT VIEW'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleMute();
                    }}
                    className="py-1.5 px-2 rounded font-bold text-[10px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-400 cursor-pointer"
                  >
                    AUDIO: {isMuted ? 'MUTED' : 'ACTIVE'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Quick Mode Bar (All 8 Single-Player Race Event Modes) + Primary Start Race CTA */}
        {activeTab !== 'multiplayer' && (
          <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-xs font-mono-tabular text-slate-400 flex-1 min-w-0">
              {(
                Object.entries(GAME_MODE_META) as [
                  GameMode,
                  (typeof GAME_MODE_META)[GameMode],
                ][]
              ).map(([modeId, m]) => (
                <button
                  key={modeId}
                  type="button"
                  title={m.summary}
                  onClick={() => {
                    soundEngine.playUiClick(640);
                    onSelectMode(modeId);
                  }}
                  className={`px-1.5 py-1 rounded text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer ${
                    selectedMode === modeId
                      ? 'bg-slate-800 text-amber-400 border border-slate-700'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-start="true"
              data-testid="start-race-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.playUiClick(880);
                requestLandscapeOrientationLock();
                onStartRace();
              }}
              className="px-5 py-2.5 bg-red-600 hover:bg-red-500 active:bg-red-700 text-white font-pixel text-xs tracking-wider rounded shadow-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              START SOLO RACE
            </button>
          </div>
        )}
      </div>

      {/* Bottom Safe Margin: Single flat borderless inline control hint */}
      <div className="hidden sm:block shrink-0 mt-auto pt-1 text-xs font-mono-tabular text-slate-300 drop-shadow pointer-events-none">
        WASD / Arrows or Multi-Touch Drive · Space / DRIFT Handbrake · C Camera Mode · R Reset Car · P Pause
      </div>
    </div>
  );
};
