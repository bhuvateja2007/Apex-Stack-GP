/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import {
  FirstTimeControlsTutorialModal,
  RotateToLandscapeOverlay,
} from './components/LandscapeOverlays';
import { PlayerIdentityModal } from './components/MultiplayerPanel';
import { NotFoundPage } from './components/NotFoundPage';
import {
  OfflineIndicator,
  requestLandscapeOrientationLock,
  useViewportFormFactor,
} from './components/PwaInstallControl';
import { RacingHud } from './components/RacingHud';
import { StatusModals } from './components/StatusModals';
import { MainMenuTab, TitleGarageOverlay } from './components/TitleGarageOverlay';
import { soundEngine } from './game/audioSystem';
import { parseAppRoute } from './game/routeSystem';
import {
  evaluateAndRecordSession,
  loadPlayerProfile,
  savePlayerProfile,
} from './game/careerSystem';
import { RacingGameEngine } from './game/gameEngine';
import {
  ConnectionState,
  multiplayerClient,
  MultiplayerRoomState,
} from './game/multiplayerClient';
import { TRACKS } from './game/trackSystem';
import {
  AiDifficulty,
  CameraMode,
  CareerEvent,
  GameMode,
  GraphicsQuality,
  PlayerProfile,
  RaceTelemetry,
  TouchControlLayout,
  TouchControlOffsetY,
  TouchControlSize,
  VehicleCustomization,
  VehicleSpec,
} from './game/types';
import { VEHICLES } from './game/vehicles';

const INITIAL_TELEMETRY: RaceTelemetry = {
  gameState: 'title',
  gameMode: 'circuit_race',
  cameraMode: 'mirror_view',
  trackId: TRACKS[0].id,
  trackName: TRACKS[0].name,
  activeCareerEventId: null,
  countdown: -1,
  raceTimer: 0,
  modeTimer: 0,
  eliminatedCount: 0,
  checkpointsCleared: 0,
  speedKmh: 0,
  gear: 1,
  rpm: 1100,
  lap: 1,
  totalLaps: 3,
  position: 1,
  totalCars: 4,
  currentLapTime: 0,
  bestLapTime: null,
  driftScore: 0,
  driftCombo: 0,
  driftMultiplier: 1,
  isDrifting: false,
  surface: 'asphalt',
  wrongWay: false,
  finished: false,
  playerEliminated: false,
  earnedCredits: 0,
  earnedStars: 0,
  championshipPoints: 0,
  standings: [],
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RacingGameEngine | null>(null);
  const profileRef = useRef<PlayerProfile>(loadPlayerProfile());
  const lastStartedRoomRaceRef = useRef<string | null>(null);
  const { isPortrait, isLandscape } = useViewportFormFactor();

  const [currentPathname, setCurrentPathname] = useState<string>(() => window.location.pathname);
  const [internalNavCount, setInternalNavCount] = useState<number>(0);
  const parsedRoute = parseAppRoute(currentPathname);

  const [profile, setProfile] = useState<PlayerProfile>(() => profileRef.current);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(VEHICLES[0].id);
  const [selectedTrackId, setSelectedTrackId] = useState<string>(TRACKS[0].id);
  const [selectedMode, setSelectedMode] = useState<GameMode>('circuit_race');
  const [activeCareerEvent, setActiveCareerEvent] = useState<CareerEvent | null>(null);
  const [activeTab, setActiveTab] = useState<MainMenuTab>(() => parsedRoute.tab || 'maps');
  const [isMuted, setIsMuted] = useState<boolean>(() => Boolean(profileRef.current.settings.audioMuted));
  const [telemetry, setTelemetry] = useState<RaceTelemetry>(() => ({
    ...INITIAL_TELEMETRY,
    cameraMode: profileRef.current.settings.cameraMode,
  }));
  const [portraitOverride, setPortraitOverride] = useState<boolean>(false);
  const [skipTutorialByParam] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('showTutorial') === '1') return false;
    return params.get('skipTutorial') === '1' || params.get('autostart') === '1';
  });

  useEffect(() => {
    if (parsedRoute.isValid) {
      try {
        sessionStorage.setItem(
          'apex_last_valid_route',
          window.location.pathname + window.location.search
        );
      } catch {
        // Ignore sessionStorage restrictions
      }
      setActiveTab(parsedRoute.tab || 'maps');
      if (
        parsedRoute.normalizedPath === '/championship' ||
        parsedRoute.normalizedPath === '/championships'
      ) {
        setSelectedMode('championship');
        engineRef.current?.configureSession({
          gameMode: 'championship',
          careerEventId: null,
          laps: null,
        });
      } else if (parsedRoute.normalizedPath === '/profile') {
        setIsIdentityModalOpen(true);
      }
    }
  }, [parsedRoute.isValid, parsedRoute.tab, parsedRoute.normalizedPath]);

  useEffect(() => {
    const handlePopState = () => {
      const nextPath = window.location.pathname;
      setCurrentPathname(nextPath);
      const nextParsed = parseAppRoute(nextPath);
      if (nextParsed.isValid) {
        setActiveTab(nextParsed.tab || 'maps');
        if (nextParsed.normalizedPath === '/profile') {
          setIsIdentityModalOpen(true);
        } else if (profileRef.current.identity.isRegistered) {
          setIsIdentityModalOpen(false);
        }
        if (engineRef.current && engineRef.current.gameState !== 'title') {
          engineRef.current.returnToTitle();
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Player Identity Setup Modal & Multiplayer Room State
  const [isIdentityModalOpen, setIsIdentityModalOpen] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' || params.get('skipSetup') === '1') {
      return false;
    }
    return !profileRef.current.identity.isRegistered;
  });
  const [activeRoom, setActiveRoom] = useState<MultiplayerRoomState | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');

  const syncProfile = (next: PlayerProfile) => {
    profileRef.current = next;
    savePlayerProfile(next);
    setProfile(next);
  };

  // Automatically clear portrait override whenever device returns to landscape or leaves active gameplay
  useEffect(() => {
    if (isLandscape && portraitOverride) {
      setPortraitOverride(false);
    }
  }, [isLandscape, portraitOverride]);

  const showRotateOverlay =
    telemetry.gameState === 'playing' && isPortrait && !portraitOverride;

  const showFirstTimeTutorial =
    telemetry.gameState === 'playing' &&
    !showRotateOverlay &&
    !profile.settings.tutorialCompleted &&
    !skipTutorialByParam;

  // Pause single-player race countdown/physics while rotate-device overlay or first-time tutorial is displayed
  useEffect(() => {
    engineRef.current?.setOverlayHold(showRotateOverlay || showFirstTimeTutorial);
  }, [showRotateOverlay, showFirstTimeTutorial]);

  // Subscribe to Authoritative Multiplayer Room & Real-Time Telemetry Streams
  useEffect(() => {
    if (profileRef.current.identity.authToken) {
      multiplayerClient.setAuthToken(profileRef.current.identity.authToken);
    }

    const unsubRoom = multiplayerClient.onRoomUpdate((room) => {
      setActiveRoom(room);
      const engine = engineRef.current;
      if (!engine || !room) {
        lastStartedRoomRaceRef.current = null;
        return;
      }

      const raceKey = `${room.code}_${room.raceStartTimestamp ?? 0}`;
      if (
        (room.status === 'countdown' || room.status === 'racing') &&
        lastStartedRoomRaceRef.current !== raceKey
      ) {
        lastStartedRoomRaceRef.current = raceKey;
        setSelectedTrackId(room.settings.trackId);
        setSelectedMode(room.settings.gameMode);
        setPortraitOverride(false);
        requestLandscapeOrientationLock().catch(() => {});
        engine.startMultiplayerRace(room, profileRef.current.identity.playerId);
      } else if (room.status === 'lobby' && engine.isMultiplayerRace && engine.gameState !== 'title') {
        lastStartedRoomRaceRef.current = null;
        engine.returnToTitle();
        setActiveTab('multiplayer');
      } else if (engine.isMultiplayerRace) {
        engine.applyMultiplayerRacers(
          Array.from(multiplayerClient.remoteRacers.values()),
          profileRef.current.identity.playerId
        );
      }
    });

    const unsubTelemetry = multiplayerClient.onTelemetry((racers) => {
      const engine = engineRef.current;
      if (engine && engine.isMultiplayerRace) {
        engine.applyMultiplayerRacers(racers, profileRef.current.identity.playerId);
      }
    });

    const unsubConn = multiplayerClient.onConnectionState((state) => {
      setConnectionState(state);
    });

    return () => {
      unsubRoom();
      unsubTelemetry();
      unsubConn();
    };
  }, []);

  // Mount isolated 60 FPS Canvas & Game Engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new RacingGameEngine(
      canvas,
      (nextTelemetry) => {
        setTelemetry(nextTelemetry);
        if (nextTelemetry.cameraMode !== profileRef.current.settings.cameraMode) {
          const updatedProf: PlayerProfile = {
            ...profileRef.current,
            settings: {
              ...profileRef.current.settings,
              cameraMode: nextTelemetry.cameraMode,
            },
          };
          syncProfile(updatedProf);
        }
      },
      (summary) => {
        const currentProf = profileRef.current;
        const isMp = Boolean(engineRef.current?.isMultiplayerRace && multiplayerClient.currentRoom);
        const result = evaluateAndRecordSession(currentProf, {
          ...summary,
          isMultiplayer: isMp,
        });
        syncProfile(result.updatedProfile);

        // If finishing an online multiplayer race, report finish to authoritative server
        if (isMp) {
          const playerVehicle = engineRef.current?.vehicles.find((v) => v.isPlayer);
          multiplayerClient
            .reportRaceFinish({
              finishTime: playerVehicle?.finishTime ?? playerVehicle?.currentLapTime ?? 45,
              bestLapTime: summary.bestLapTime,
              driftScore: summary.driftScore,
              distanceMeters: summary.distanceMeters ?? 1800,
            })
            .catch(() => {
              // Handled gracefully
            });
        }

        return {
          earnedCredits: result.earnedCredits,
          earnedStars: result.earnedStars,
          championshipPoints: result.championshipPoints,
        };
      }
    );
    engineRef.current = engine;

    const updateCanvasSize = () => {
      engine.updateViewportSize(window.innerWidth, window.innerHeight);
    };
    updateCanvasSize();

    const initialVehicle = VEHICLES[0];
    soundEngine.setVolumes({
      masterVolume: profileRef.current.settings.masterVolume,
      musicVolume: profileRef.current.settings.musicVolume,
      vehicleVolume: profileRef.current.settings.vehicleVolume,
      ambientVolume: profileRef.current.settings.ambientVolume,
      audioMuted: profileRef.current.settings.audioMuted,
    });
    engine.configureSession({
      vehicleId: initialVehicle.id,
      trackId: TRACKS[0].id,
      gameMode: 'circuit_race',
      cameraMode: profileRef.current.settings.cameraMode,
      aiDifficulty: profileRef.current.settings.aiDifficulty,
      weatherParticles: profileRef.current.settings.weatherParticles,
      graphicsQuality: profileRef.current.settings.graphicsQuality,
      vibrationEnabled: profileRef.current.settings.vibrationEnabled,
      steeringSensitivity: profileRef.current.settings.steeringSensitivity,
      customizations: profileRef.current.customizations,
    });

    engine.startLoop();

    // Support ?autostart=1, ?mode=, ?track=, ?tab=, and ?room= query parameters
    const params = new URLSearchParams(window.location.search);
    const trackParam = params.get('track');
    if (trackParam && TRACKS.some((t) => t.id === trackParam)) {
      setSelectedTrackId(trackParam);
      engine.configureSession({ trackId: trackParam });
    }
    const modeParam = params.get('mode') as GameMode | null;
    if (
      modeParam &&
      [
        'circuit_race',
        'sprint_race',
        'time_trial',
        'drift_challenge',
        'checkpoint_challenge',
        'elimination_race',
        'championship',
        'free_drive',
      ].includes(modeParam)
    ) {
      setSelectedMode(modeParam);
      engine.configureSession({ gameMode: modeParam });
    }
    const tabParam = params.get('tab') as MainMenuTab | null;
    if (
      tabParam &&
      ['maps', 'career', 'garage', 'multiplayer', 'settings'].includes(tabParam)
    ) {
      setActiveTab(tabParam);
    }
    if (params.get('room')) {
      setActiveTab('multiplayer');
    }
    if (params.get('autostart') === '1') {
      engine.startNewRace();
    } else {
      document.body.dataset.state = 'title';
    }

    const win = window as unknown as Record<string, unknown>;
    win.__APEX_FINISH_RACE = () => {
      engine.finishSession();
    };

    const resizeObserver = new ResizeObserver(() => {
      updateCanvasSize();
    });
    resizeObserver.observe(document.body);

    return () => {
      delete win.__APEX_FINISH_RACE;
      resizeObserver.disconnect();
      engine.stopLoop();
      engineRef.current = null;
    };
  }, []);

  // Bind Enter / Space on Title or GameOver screen to trigger Start Race (unless typing in an input or modal)
  useEffect(() => {
    const handleGlobalStartKeys = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || isIdentityModalOpen || activeTab === 'multiplayer') return;

      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        return;
      }

      if (
        (engine.gameState === 'title' || engine.gameState === 'gameover') &&
        (e.code === 'Enter' || e.code === 'Space')
      ) {
        e.preventDefault();
        if (activeEl instanceof HTMLElement) {
          activeEl.blur();
        }
        setPortraitOverride(false);
        requestLandscapeOrientationLock().catch(() => {});
        engine.startNewRace();
      }
    };

    window.addEventListener('keydown', handleGlobalStartKeys);
    return () => window.removeEventListener('keydown', handleGlobalStartKeys);
  }, [isIdentityModalOpen, activeTab]);

  const handleSaveIdentity = (updatedIdentity: {
    playerId: string;
    displayName: string;
    username: string;
    avatarId: string;
    isRegistered: boolean;
    isGuest: boolean;
    authToken: string | null;
  }) => {
    const next: PlayerProfile = {
      ...profileRef.current,
      identity: updatedIdentity,
    };
    syncProfile(next);
  };

  const handleSignOut = () => {
    multiplayerClient.leaveRoom().catch(() => {});
    multiplayerClient.setAuthToken(null);
    const guestSuffix = Math.floor(1000 + Math.random() * 9000);
    const next: PlayerProfile = {
      ...profileRef.current,
      identity: {
        playerId: `plr_guest_${guestSuffix}`,
        displayName: `Driver ${guestSuffix}`,
        username: `driver_${guestSuffix}`,
        avatarId: 'helmet_red',
        isRegistered: false,
        isGuest: true,
        authToken: null,
      },
    };
    syncProfile(next);
  };

  const handleSelectVehicle = (id: string) => {
    setSelectedVehicleId(id);
    engineRef.current?.configureSession({
      vehicleId: id,
      customizations: profileRef.current.customizations,
    });
  };

  const handleUnlockVehicle = (vehicle: VehicleSpec) => {
    const current = profileRef.current;
    if (current.unlockedVehicles.includes(vehicle.id)) return;
    const cost = Math.min(current.credits, vehicle.unlockCost);
    const next: PlayerProfile = {
      ...current,
      credits: Math.max(0, current.credits - cost),
      unlockedVehicles: [...current.unlockedVehicles, vehicle.id],
    };
    syncProfile(next);
    handleSelectVehicle(vehicle.id);
  };

  const handleUpdateCustomization = (vehicleId: string, nextCustom: VehicleCustomization) => {
    const current = profileRef.current;
    const nextCustomizations = {
      ...current.customizations,
      [vehicleId]: nextCustom,
    };
    const next: PlayerProfile = {
      ...current,
      customizations: nextCustomizations,
    };
    syncProfile(next);
    engineRef.current?.configureSession({ customizations: nextCustomizations });
  };

  const handleSelectTrack = (id: string) => {
    setSelectedTrackId(id);
    setActiveCareerEvent(null);
    engineRef.current?.configureSession({ trackId: id, careerEventId: null, laps: null });
  };

  const handleSelectMode = (mode: GameMode) => {
    setSelectedMode(mode);
    setActiveCareerEvent(null);
    engineRef.current?.configureSession({ gameMode: mode, careerEventId: null, laps: null });
  };

  const handleLaunchCareerEvent = (event: CareerEvent) => {
    setSelectedTrackId(event.trackId);
    setSelectedMode(event.gameMode);
    setActiveCareerEvent(event);
    setPortraitOverride(false);
    requestLandscapeOrientationLock().catch(() => {});
    engineRef.current?.configureSession({
      trackId: event.trackId,
      gameMode: event.gameMode,
      aiDifficulty: event.aiDifficulty,
      careerEventId: event.id,
      laps: event.laps,
    });
    engineRef.current?.startNewRace();
  };

  const handleUpdateSettings = (partial: {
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
  }) => {
    const current = profileRef.current;
    const nextSettings = {
      ...current.settings,
      ...partial,
    };
    const next: PlayerProfile = {
      ...current,
      settings: nextSettings,
    };
    syncProfile(next);
    soundEngine.setVolumes({
      masterVolume: nextSettings.masterVolume,
      musicVolume: nextSettings.musicVolume,
      vehicleVolume: nextSettings.vehicleVolume,
      ambientVolume: nextSettings.ambientVolume,
      audioMuted: nextSettings.audioMuted,
    });
    if (partial.audioMuted !== undefined) {
      setIsMuted(Boolean(partial.audioMuted));
    }
    if (partial.cameraMode) {
      engineRef.current?.setCameraMode(partial.cameraMode);
    }
    engineRef.current?.configureSession({
      cameraMode: nextSettings.cameraMode,
      aiDifficulty: nextSettings.aiDifficulty,
      weatherParticles: nextSettings.weatherParticles,
      graphicsQuality: nextSettings.graphicsQuality,
      vibrationEnabled: nextSettings.vibrationEnabled,
      steeringSensitivity: nextSettings.steeringSensitivity,
    });
    if (partial.graphicsQuality) {
      engineRef.current?.updateViewportSize(window.innerWidth, window.innerHeight);
    }
  };

  const handleStartRace = () => {
    setPortraitOverride(false);
    requestLandscapeOrientationLock().catch(() => {});
    engineRef.current?.startNewRace();
  };

  const handleToggleCameraMode = () => {
    const nextMode = engineRef.current?.toggleCameraMode();
    if (nextMode) {
      handleUpdateSettings({ cameraMode: nextMode });
    }
  };

  const handleToggleMute = () => {
    const muted = soundEngine.toggleMute();
    setIsMuted(muted);
    handleUpdateSettings({ audioMuted: muted });
  };

  const handleReturnToMpLobby = async () => {
    if (activeRoom && activeRoom.hostId === profile.identity.playerId) {
      try {
        await multiplayerClient.resetRoomToLobby();
      } catch {
        // Fallback to local return
      }
    }
    engineRef.current?.returnToTitle();
    setActiveTab('multiplayer');
  };

  const handleCompleteTutorial = () => {
    handleUpdateSettings({ tutorialCompleted: true });
  };

  const handleReturnToMainMenuFrom404 = () => {
    window.history.pushState({ apexInternal: true }, '', '/');
    setInternalNavCount((c) => c + 1);
    setCurrentPathname('/');
    setActiveTab('maps');
    engineRef.current?.returnToTitle();
  };

  const hasValidPreviousRouteInSession = (() => {
    try {
      return Boolean(sessionStorage.getItem('apex_last_valid_route')) && window.history.length > 1;
    } catch {
      return false;
    }
  })();
  const canGoBackInHistory = internalNavCount > 0 || hasValidPreviousRouteInSession;

  const handleGoBackFrom404 = () => {
    if (canGoBackInHistory) {
      window.history.back();
    } else {
      handleReturnToMainMenuFrom404();
    }
  };

  const handleChangeTab = (nextTab: MainMenuTab) => {
    setActiveTab(nextTab);
    const nextUrl = nextTab === 'maps' ? '/' : `/${nextTab}`;
    if (currentPathname !== nextUrl) {
      window.history.pushState({ apexInternal: true }, '', nextUrl);
      setInternalNavCount((c) => c + 1);
      setCurrentPathname(nextUrl);
    }
    const overlayEl = document.querySelector('[data-testid="title-garage-overlay"]');
    if (overlayEl instanceof HTMLElement) {
      overlayEl.scrollTop = 0;
    }
  };

  return (
    <main className="relative w-screen h-screen h-[100dvh] overflow-hidden bg-slate-950 select-none">
      <OfflineIndicator />

      {/* Isolated Full-Viewport 2.5D Sprite-Stacking Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="racing-canvas"
        className="block w-full h-full pixelated touch-none"
      />

      {!parsedRoute.isValid ? (
        <NotFoundPage
          requestedPath={parsedRoute.normalizedPath}
          canGoBack={canGoBackInHistory}
          onReturnToMainMenu={handleReturnToMainMenuFrom404}
          onGoBack={handleGoBackFrom404}
        />
      ) : (
        <>
          {/* Title Screen, 8-Map Selector, Career Mode, Garage & Multiplayer Overlay */}
          {telemetry.gameState === 'title' && (
            <TitleGarageOverlay
              selectedVehicleId={selectedVehicleId}
              selectedTrackId={selectedTrackId}
              selectedMode={selectedMode}
              activeCareerEvent={activeCareerEvent}
              profile={profile}
              isMuted={isMuted}
              cameraMode={telemetry.cameraMode}
              activeRoom={activeRoom}
              connectionState={connectionState}
              activeTab={activeTab}
              initialMultiplayerSubView={
                parsedRoute.normalizedPath === '/friends' ? 'friends' : undefined
              }
              onChangeTab={handleChangeTab}
              onOpenIdentityModal={() => setIsIdentityModalOpen(true)}
              onSelectVehicle={handleSelectVehicle}
              onUnlockVehicle={handleUnlockVehicle}
              onUpdateCustomization={handleUpdateCustomization}
              onSelectTrack={handleSelectTrack}
              onSelectMode={handleSelectMode}
              onLaunchCareerEvent={handleLaunchCareerEvent}
              onUpdateSettings={handleUpdateSettings}
              onToggleCameraMode={handleToggleCameraMode}
              onToggleMute={handleToggleMute}
              onStartRace={handleStartRace}
            />
          )}

          {/* Player Registration / Identity / Edit Profile Modal */}
          <PlayerIdentityModal
            profile={profile}
            isOpen={isIdentityModalOpen}
            isInitialSetup={!profile.identity.isRegistered}
            onSaveIdentity={handleSaveIdentity}
            onSignOut={handleSignOut}
            onClose={() => setIsIdentityModalOpen(false)}
          />

          {/* Active Gameplay HUD & Responsive Multi-Touch Controls */}
          {telemetry.gameState !== 'title' && engineRef.current && (
            <RacingHud
              telemetry={telemetry}
              track={engineRef.current.track}
              vehicles={engineRef.current.vehicles}
              inputController={engineRef.current.input}
              profile={profile}
              isMultiplayerRace={engineRef.current.isMultiplayerRace}
              activeRoom={activeRoom}
              connectionState={connectionState}
              isMuted={isMuted}
              onToggleMute={handleToggleMute}
              onToggleCamera={handleToggleCameraMode}
              onResetCar={() => engineRef.current?.resetPlayerToTrack()}
              onPause={() => engineRef.current?.pauseGame()}
            />
          )}

          {/* Landscape-First Rotate Device Overlay when entering race in portrait mode */}
          <RotateToLandscapeOverlay
            isOpen={showRotateOverlay}
            trackName={telemetry.trackName}
            onContinueAnyway={() => setPortraitOverride(true)}
            onReturnToMenu={() => engineRef.current?.returnToTitle()}
          />

          {/* First-Time Mobile Controls Tutorial Overlay */}
          <FirstTimeControlsTutorialModal
            isOpen={showFirstTimeTutorial}
            onComplete={handleCompleteTutorial}
          />

          {/* Pause & Checkered Flag Results Modals */}
          <StatusModals
            telemetry={telemetry}
            isMultiplayerRace={Boolean(engineRef.current?.isMultiplayerRace)}
            activeRoom={activeRoom}
            localPlayerId={profile.identity.playerId}
            onResume={() => engineRef.current?.resumeGame()}
            onRestart={() => {
              setPortraitOverride(false);
              requestLandscapeOrientationLock().catch(() => {});
              engineRef.current?.startNewRace();
            }}
            onReturnToTitle={() => engineRef.current?.returnToTitle()}
            onReturnToMpLobby={handleReturnToMpLobby}
          />
        </>
      )}
    </main>
  );
}
