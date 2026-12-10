import React, { useEffect, useState } from 'react';
import { soundEngine } from '../game/audioSystem';
import { AVATAR_PRESETS, GAME_MODE_META } from '../game/careerSystem';
import {
  ConnectionState,
  multiplayerClient,
  MultiplayerRoomState,
  PublicPlayerProfile,
} from '../game/multiplayerClient';
import { buildRoomInviteUrl } from '../game/routeSystem';
import { TRACKS } from '../game/trackSystem';
import {
  AiDifficulty,
  GameMode,
  PlayerProfile,
  VehicleCustomization,
} from '../game/types';
import { getDefaultCustomization, PAINT_PRESETS, VEHICLES } from '../game/vehicles';

export const AvatarBadge: React.FC<{ avatarId: string; size?: 'sm' | 'md' | 'lg' }> = ({
  avatarId,
  size = 'md',
}) => {
  const preset = AVATAR_PRESETS.find((a) => a.id === avatarId) || AVATAR_PRESETS[0];
  const dim =
    size === 'sm'
      ? 'w-6 h-6 text-[11px]'
      : size === 'lg'
        ? 'w-11 h-11 text-base'
        : 'w-8 h-8 text-xs';
  return (
    <span
      className={`${dim} rounded border-2 flex items-center justify-center font-pixel font-bold shrink-0 select-none`}
      style={{
        backgroundColor: preset.bg,
        borderColor: preset.accent,
        color: '#f8fafc',
      }}
      title={preset.label}
    >
      {preset.icon}
    </span>
  );
};

interface PlayerSetupModalProps {
  profile: PlayerProfile;
  isOpen: boolean;
  isInitialSetup: boolean;
  onSaveIdentity: (updated: {
    playerId: string;
    displayName: string;
    username: string;
    avatarId: string;
    isRegistered: boolean;
    isGuest: boolean;
    authToken: string | null;
  }) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export const PlayerIdentityModal: React.FC<PlayerSetupModalProps> = ({
  profile,
  isOpen,
  isInitialSetup,
  onSaveIdentity,
  onSignOut,
  onClose,
}) => {
  const [mode, setMode] = useState<'register' | 'login' | 'edit'>(
    profile.identity.isRegistered ? 'edit' : 'register'
  );
  const [displayName, setDisplayName] = useState(profile.identity.displayName || 'Apex Driver');
  const [username, setUsername] = useState(profile.identity.username || '');
  const [avatarId, setAvatarId] = useState(profile.identity.avatarId || 'helmet_red');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDisplayName(profile.identity.displayName);
    setUsername(profile.identity.username);
    setAvatarId(profile.identity.avatarId);
    setMode(profile.identity.isRegistered ? 'edit' : 'register');
    setErrorMsg(null);
  }, [profile.identity, isOpen]);

  if (!isOpen) return null;

  const handleRegisterOrSave = async (asGuest: boolean) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const cleanName = asGuest
        ? displayName.trim() || 'Guest Driver'
        : displayName.trim();
      const cleanUser = asGuest
        ? `guest_${Math.floor(1000 + Math.random() * 9000)}`
        : username
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '');

      if (mode === 'edit' && profile.identity.authToken) {
        const updated = await multiplayerClient.updateProfile({
          displayName: cleanName,
          username: cleanUser,
          avatarId,
        });
        onSaveIdentity({
          playerId: updated.playerId,
          displayName: updated.displayName,
          username: updated.username,
          avatarId: updated.avatarId,
          isRegistered: true,
          isGuest: updated.isGuest,
          authToken: profile.identity.authToken,
        });
        onClose();
        return;
      }

      if (mode === 'login') {
        const res = await multiplayerClient.loginIdentity({
          username: cleanUser,
          password: password || undefined,
        });
        onSaveIdentity({
          playerId: res.player.playerId,
          displayName: res.player.displayName,
          username: res.player.username,
          avatarId: res.player.avatarId,
          isRegistered: true,
          isGuest: res.player.isGuest,
          authToken: res.token,
        });
        onClose();
        return;
      }

      const res = await multiplayerClient.registerIdentity({
        displayName: cleanName,
        username: cleanUser,
        avatarId,
        password: password || undefined,
        isGuest: asGuest,
      });
      onSaveIdentity({
        playerId: res.player.playerId,
        displayName: res.player.displayName,
        username: res.player.username,
        avatarId: res.player.avatarId,
        isRegistered: true,
        isGuest: asGuest,
        authToken: res.token,
      });
      onClose();
    } catch (err) {
      // If offline during guest setup, allow local fallback profile
      if (asGuest) {
        const fallbackId = `plr_guest_${Math.floor(10000 + Math.random() * 90000)}`;
        onSaveIdentity({
          playerId: fallbackId,
          displayName: displayName.trim() || 'Guest Driver',
          username: username.trim().toLowerCase() || `guest_${fallbackId.slice(-4)}`,
          avatarId,
          isRegistered: true,
          isGuest: true,
          authToken: null,
        });
        onClose();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to save driver identity.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="identity-modal"
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5 pointer-events-auto overflow-y-auto touch-pan-y"
      style={{ backgroundColor: 'rgba(9, 13, 22, 0.88)' }}
    >
      <div
        role="dialog"
        aria-labelledby="driver-identity-title"
        className="w-full max-w-md bg-slate-950 border-2 border-slate-800 rounded-md p-4 sm:p-6 shadow-2xl my-auto"
      >
        <div className="flex items-center justify-between">
          <div className="text-xs font-mono-tabular uppercase tracking-widest text-amber-400">
            {isInitialSetup ? 'WELCOME TO APEX STACK GP' : 'DRIVER LICENSE & PROFILE'}
          </div>
          {!isInitialSetup && (
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-mono-tabular text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
            >
              ESC / CLOSE
            </button>
          )}
        </div>

        <h2 id="driver-identity-title" className="text-xl sm:text-2xl font-pixel text-white mt-1">
          {mode === 'login'
            ? 'RECOVER DRIVER ACCOUNT'
            : mode === 'edit'
              ? 'EDIT DRIVER LICENSE'
              : 'CREATE DRIVER IDENTITY'}
        </h2>

        {/* Mode Switcher for New vs Existing Account */}
        {!profile.identity.isRegistered && (
          <div className="flex gap-1.5 mt-3 p-1 bg-slate-900 border border-slate-800 rounded">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-bold rounded cursor-pointer ${
                mode === 'register' ? 'bg-red-600 text-white' : 'text-slate-300'
              }`}
            >
              NEW DRIVER
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-bold rounded cursor-pointer ${
                mode === 'login' ? 'bg-red-600 text-white' : 'text-slate-300'
              }`}
            >
              EXISTING ACCOUNT
            </button>
          </div>
        )}

        <div className="space-y-3 mt-4 font-mono-tabular text-xs">
          {mode !== 'login' && (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                DRIVER DISPLAY NAME (VISIBLE IN RACES & LEADERBOARDS)
              </label>
              <input
                type="text"
                value={displayName}
                maxLength={24}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Takumi Fujiwara"
                data-testid="driver-display-name-input"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-white text-sm focus:border-red-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              UNIQUE USERNAME (@HANDLE FOR FRIENDS & MULTIPLAYER)
            </label>
            <input
              type="text"
              value={username}
              maxLength={20}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
              }
              placeholder="e.g. apex_takumi"
              data-testid="driver-username-input"
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-white text-sm focus:border-red-500 focus:outline-none"
            />
          </div>

          {mode !== 'edit' && (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                ACCOUNT PASSCODE (OPTIONAL · HASHED WITH SCRYPT FOR SESSION RECOVERY)
              </label>
              <input
                type="password"
                value={password}
                maxLength={32}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Optional recovery password"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded text-white text-sm focus:border-red-500 focus:outline-none"
              />
            </div>
          )}

          {mode !== 'login' && (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1.5">
                SELECT HELMET EMBLEM AVATAR
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {AVATAR_PRESETS.map((av) => {
                  const selected = avatarId === av.id;
                  return (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        setAvatarId(av.id);
                      }}
                      className={`px-1 py-1.5 rounded border flex flex-col items-center gap-1 cursor-pointer min-w-0 ${
                        selected
                          ? 'bg-slate-800 border-amber-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      <AvatarBadge avatarId={av.id} size="md" />
                      <span className="text-[9px] truncate w-full text-center">
                        {av.label.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lifetime Driver Statistics Summary when editing */}
          {profile.identity.isRegistered && (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800">
              <div className="bg-slate-900/90 border border-slate-800 rounded p-2">
                <div className="text-[10px] text-slate-400">RACES / WINS</div>
                <div className="text-sm font-bold text-white">
                  {profile.stats.totalRaces} / {profile.stats.wins}W
                </div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 rounded p-2">
                <div className="text-[10px] text-slate-400">PODIUMS</div>
                <div className="text-sm font-bold text-amber-400">{profile.stats.podiums}</div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 rounded p-2">
                <div className="text-[10px] text-slate-400">DISTANCE</div>
                <div className="text-sm font-bold text-emerald-400">
                  {(profile.stats.totalDistanceMeters / 1000).toFixed(1)} KM
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 bg-red-950/90 border border-red-500 rounded text-red-200 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              data-testid="save-driver-identity-btn"
              onClick={() => handleRegisterOrSave(false)}
              className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs tracking-wider rounded cursor-pointer"
            >
              {busy
                ? 'SAVING...'
                : mode === 'login'
                  ? 'SIGN IN DRIVER'
                  : mode === 'edit'
                    ? 'SAVE PROFILE'
                    : 'REGISTER DRIVER'}
            </button>

            {!profile.identity.isRegistered && (
              <button
                type="button"
                disabled={busy}
                data-testid="guest-driver-btn"
                onClick={() => handleRegisterOrSave(true)}
                className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded border border-slate-700 cursor-pointer"
              >
                GUEST MODE
              </button>
            )}

            {profile.identity.isRegistered && (
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
                className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold text-xs rounded border border-slate-800 cursor-pointer"
              >
                SIGN OUT
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface MultiplayerHubPanelProps {
  profile: PlayerProfile;
  selectedVehicleId: string;
  selectedTrackId: string;
  selectedMode: GameMode;
  activeRoom: MultiplayerRoomState | null;
  connectionState: ConnectionState;
  initialSubView?: 'hub' | 'join' | 'friends';
  onSelectVehicle: (id: string) => void;
  onUpdateCustomization: (vehicleId: string, next: VehicleCustomization) => void;
  onOpenIdentityModal: () => void;
}

export const MultiplayerHubPanel: React.FC<MultiplayerHubPanelProps> = ({
  profile,
  selectedVehicleId,
  selectedTrackId,
  selectedMode,
  activeRoom,
  connectionState,
  initialSubView,
  onSelectVehicle,
  onUpdateCustomization,
  onOpenIdentityModal,
}) => {
  const [subView, setSubView] = useState<'hub' | 'join' | 'friends'>(initialSubView || 'hub');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (initialSubView) {
      setSubView(initialSubView);
    }
  }, [initialSubView]);

  // Friends state
  const [friendsList, setFriendsList] = useState<PublicPlayerProfile[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<PublicPlayerProfile[]>([]);
  const [roomInvites, setRoomInvites] = useState<
    { roomCode: string; fromPlayerId: string; fromDisplayName: string; trackId: string }[]
  >([]);
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicPlayerProfile[]>([]);
  const [friendStatusMsg, setFriendStatusMsg] = useState<string | null>(null);

  const selectedSpec = VEHICLES.find((v) => v.id === selectedVehicleId) || VEHICLES[0];
  const currentCustomization =
    profile.customizations[selectedSpec.id] || getDefaultCustomization(selectedSpec);

  const ensureAuthenticatedWithBackend = async () => {
    if (multiplayerClient.getAuthToken()) {
      const me = await multiplayerClient.fetchMe();
      if (me) return;
    }
    const baseUsername =
      profile.identity.username || `racer_${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const res = await multiplayerClient.registerIdentity({
        displayName: profile.identity.displayName || 'Apex Driver',
        username: baseUsername,
        avatarId: profile.identity.avatarId || 'helmet_red',
        isGuest: profile.identity.isGuest,
      });
      profile.identity.authToken = res.token;
      profile.identity.playerId = res.player.playerId;
      profile.identity.username = res.player.username;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 409 && profile.identity.isGuest) {
        const fallbackUsername = `racer_${Math.floor(10000 + Math.random() * 90000)}`;
        const retryRes = await multiplayerClient.registerIdentity({
          displayName: profile.identity.displayName || 'Apex Driver',
          username: fallbackUsername,
          avatarId: profile.identity.avatarId || 'helmet_red',
          isGuest: true,
        });
        profile.identity.authToken = retryRes.token;
        profile.identity.playerId = retryRes.player.playerId;
        profile.identity.username = retryRes.player.username;
        return;
      }
      throw err;
    }
  };

  const refreshFriends = async () => {
    try {
      await ensureAuthenticatedWithBackend();
      const data = await multiplayerClient.fetchFriendsData();
      setFriendsList(data.friends);
      setIncomingRequests(data.incoming);
      setRoomInvites(data.invites);
    } catch {
      // Ignore if offline or unauthenticated
    }
  };

  useEffect(() => {
    if (subView === 'friends') {
      refreshFriends();
    }
  }, [subView]);

  const handleCreateRoom = async () => {
    setStatusError(null);
    setBusyAction(true);
    try {
      await ensureAuthenticatedWithBackend();
      await multiplayerClient.createRoom({
        trackId: selectedTrackId,
        gameMode: selectedMode,
        laps: 3,
        maxPlayers: 4,
        aiCount: 2,
        collisionsEnabled: true,
        aiDifficulty: profile.settings.aiDifficulty,
        vehicleId: selectedSpec.id,
        customization: currentCustomization,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinByCode = async (codeToJoin?: string) => {
    const code = (codeToJoin ?? joinCodeInput).trim().toUpperCase();
    setStatusError(null);
    if (code.length !== 6) {
      setStatusError('Enter a valid 6-character invitation code (e.g. AX7K9P).');
      return;
    }
    setBusyAction(true);
    try {
      await ensureAuthenticatedWithBackend();
      await multiplayerClient.joinRoom({
        code,
        vehicleId: selectedSpec.id,
        customization: currentCustomization,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to join room.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickMatch = async () => {
    setStatusError(null);
    setBusyAction(true);
    try {
      await ensureAuthenticatedWithBackend();
      await multiplayerClient.quickMatch({
        vehicleId: selectedSpec.id,
        customization: currentCustomization,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Quick match failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyRoomCode = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleShareInvite = (code: string) => {
    const shareUrl = buildRoomInviteUrl(code, window.location.origin);
    if (typeof navigator !== 'undefined' && navigator.share) {
      navigator
        .share({
          title: 'Apex Stack GP — Multiplayer Race Invite',
          text: `Join my 2.5D pixel-art race in Apex Stack GP! Room Code: ${code}`,
          url: shareUrl,
        })
        .catch(() => {});
    } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  // --- ACTIVE ROOM LOBBY VIEW ---
  if (activeRoom) {
    const localMember =
      activeRoom.members.find((m) => m.playerId === profile.identity.playerId) ||
      activeRoom.members[0];
    const isHost = activeRoom.hostId === profile.identity.playerId;
    const roomTrack =
      TRACKS.find((t) => t.id === activeRoom.settings.trackId) || TRACKS[0];
    const allHumansReady = activeRoom.members
      .filter((m) => m.connectionStatus !== 'disconnected')
      .every((m) => m.ready || m.isHost);
    const enoughRacers =
      activeRoom.members.length >= 2 || activeRoom.settings.aiCount > 0;

    return (
      <div className="space-y-2.5 font-mono-tabular text-xs" data-testid="mp-lobby-view">
        {/* Top Room Code Banner + Copy / Share / Leave Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-900 border-2 border-red-500/80 rounded">
          <div>
            <div className="text-[10px] text-slate-400 uppercase">
              PRIVATE ROOM CODE · {connectionState.toUpperCase()}
            </div>
            <div
              className="text-xl sm:text-2xl font-pixel text-amber-400 tracking-widest mt-0.5 select-all"
              data-testid="mp-room-code-display"
            >
              {activeRoom.code}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick(740);
                handleCopyRoomCode(activeRoom.code);
              }}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-[11px] font-bold text-white cursor-pointer"
            >
              {copiedCode ? 'COPIED!' : 'COPY CODE'}
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick(760);
                handleShareInvite(activeRoom.code);
              }}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-[11px] font-bold text-sky-400 cursor-pointer"
            >
              SHARE LINK
            </button>
            <button
              type="button"
              data-testid="mp-leave-room-btn"
              onClick={() => {
                soundEngine.playUiClick(520);
                multiplayerClient.leaveRoom();
              }}
              className="px-2.5 py-1.5 bg-slate-950 hover:bg-red-950 border border-slate-800 rounded text-[11px] font-bold text-red-400 cursor-pointer"
            >
              LEAVE
            </button>
          </div>
        </div>

        {/* Host Race Settings & Circuit Configuration */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-900/90 border border-slate-800 rounded p-2">
          <div>
            <label className="block text-[9px] text-slate-400">CIRCUIT MAP</label>
            <select
              disabled={!isHost}
              value={activeRoom.settings.trackId}
              onChange={(e) =>
                multiplayerClient.updateRoomSettings({ trackId: e.target.value })
              }
              className="w-full mt-0.5 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-white"
            >
              {TRACKS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.mapNumber} · {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[9px] text-slate-400">RACE MODE</label>
            <select
              disabled={!isHost}
              value={activeRoom.settings.gameMode}
              onChange={(e) =>
                multiplayerClient.updateRoomSettings({
                  gameMode: e.target.value as GameMode,
                })
              }
              className="w-full mt-0.5 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-white"
            >
              {(
                Object.entries(GAME_MODE_META) as [
                  GameMode,
                  (typeof GAME_MODE_META)[GameMode],
                ][]
              ).map(([mId, meta]) => (
                <option key={mId} value={mId}>
                  {meta.shortLabel}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[9px] text-slate-400">LAPS & AI GRID</label>
            <div className="flex gap-1 mt-0.5">
              <select
                disabled={!isHost}
                value={activeRoom.settings.laps}
                onChange={(e) =>
                  multiplayerClient.updateRoomSettings({ laps: Number(e.target.value) })
                }
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-1 text-[11px] text-white"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}L
                  </option>
                ))}
              </select>
              <select
                disabled={!isHost}
                value={activeRoom.settings.aiCount}
                onChange={(e) =>
                  multiplayerClient.updateRoomSettings({ aiCount: Number(e.target.value) })
                }
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-1 text-[11px] text-white"
              >
                {[0, 1, 2, 3].map((ai) => (
                  <option key={ai} value={ai}>
                    +{ai} AI
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[9px] text-slate-400">COLLISIONS & DIFF</label>
            <div className="flex gap-1 mt-0.5">
              <button
                type="button"
                disabled={!isHost}
                onClick={() =>
                  multiplayerClient.updateRoomSettings({
                    collisionsEnabled: !activeRoom.settings.collisionsEnabled,
                  })
                }
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[10px] font-bold text-amber-400 cursor-pointer"
              >
                {activeRoom.settings.collisionsEnabled ? 'COL: ON' : 'GHOST'}
              </button>
              <select
                disabled={!isHost}
                value={activeRoom.settings.aiDifficulty}
                onChange={(e) =>
                  multiplayerClient.updateRoomSettings({
                    aiDifficulty: e.target.value as AiDifficulty,
                  })
                }
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-1 text-[10px] text-white uppercase"
              >
                <option value="rookie">ROOKIE</option>
                <option value="pro">PRO</option>
                <option value="elite">ELITE</option>
              </select>
            </div>
          </div>
        </div>

        {/* Lobby Vehicle & Paint Quick-Selector for Local Player */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-900/80 border border-slate-800 rounded">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <span className="text-[10px] text-slate-400 shrink-0">YOUR CAR:</span>
            {VEHICLES.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  onSelectVehicle(v.id);
                  const custom =
                    profile.customizations[v.id] || getDefaultCustomization(v);
                  multiplayerClient.updateMember({
                    vehicleId: v.id,
                    customization: custom,
                  });
                }}
                className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 cursor-pointer ${
                  selectedSpec.id === v.id
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {v.name.split(' ')[0]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {PAINT_PRESETS.slice(0, 5).map((p) => (
              <button
                key={p.name}
                type="button"
                title={p.name}
                onClick={() => {
                  const nextCustom: VehicleCustomization = {
                    ...currentCustomization,
                    paintPrimary: p.primary,
                    paintSecondary: p.secondary,
                  };
                  onUpdateCustomization(selectedSpec.id, nextCustom);
                  multiplayerClient.updateMember({
                    vehicleId: selectedSpec.id,
                    customization: nextCustom,
                  });
                }}
                className="w-3.5 h-3.5 rounded-xs border border-slate-600 cursor-pointer"
                style={{ backgroundColor: p.primary }}
              />
            ))}
          </div>
        </div>

        {/* Connected Racers Roster */}
        <div className="space-y-1.5 max-h-[145px] overflow-y-auto pr-0.5">
          {activeRoom.members.map((m) => {
            const carSpec = VEHICLES.find((v) => v.id === m.vehicleId) || VEHICLES[0];
            return (
              <div
                key={m.playerId}
                className="flex items-center justify-between gap-2 p-2 bg-slate-900 border border-slate-800 rounded"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AvatarBadge avatarId={m.avatarId} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white truncate">
                        {m.displayName}
                      </span>
                      {m.isHost && (
                        <span className="text-[9px] text-amber-400 font-bold">HOST</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                      <span
                        className="w-2.5 h-2.5 rounded-xs inline-block border border-slate-700"
                        style={{
                          backgroundColor:
                            m.customization?.paintPrimary || carSpec.palette.bodyPrimary,
                        }}
                      />
                      <span className="truncate">{carSpec.name}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[10px] font-bold ${
                      m.connectionStatus === 'connected'
                        ? 'text-emerald-400'
                        : m.connectionStatus === 'reconnecting'
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }`}
                  >
                    {m.connectionStatus.toUpperCase()}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      m.ready || m.isHost
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                        : 'bg-slate-800 text-amber-300 border border-slate-700'
                    }`}
                  >
                    {m.ready || m.isHost ? 'READY' : 'WAITING'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {statusError && (
          <div className="p-2 bg-red-950/90 border border-red-500 rounded text-red-200 text-xs">
            {statusError}
          </div>
        )}

        {/* Lobby Footer Controls: Ready Toggle & Host Start Race */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            data-testid="mp-toggle-ready-btn"
            onClick={() => {
              soundEngine.playUiClick(720);
              multiplayerClient.updateMember({ ready: !localMember?.ready });
            }}
            className={`px-4 py-2 rounded font-bold text-xs cursor-pointer ${
              localMember?.ready
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {localMember?.ready ? 'UNREADY' : 'MARK READY'}
          </button>

          {isHost ? (
            <button
              type="button"
              data-testid="mp-start-race-btn"
              disabled={!allHumansReady || !enoughRacers}
              onClick={async () => {
                setStatusError(null);
                try {
                  soundEngine.playUiClick(880);
                  await multiplayerClient.startRace();
                } catch (err) {
                  setStatusError(
                    err instanceof Error ? err.message : 'Cannot start race yet.'
                  );
                }
              }}
              className={`flex-1 py-2.5 px-4 rounded font-pixel text-xs tracking-wider cursor-pointer ${
                allHumansReady && enoughRacers
                  ? 'bg-red-600 hover:bg-red-500 text-white shadow-lg'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              START MULTIPLAYER GP ({roomTrack.name.split(' ')[0]})
            </button>
          ) : (
            <div className="text-xs text-amber-400 font-bold">
              WAITING FOR HOST TO START...
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- MULTIPLAYER LANDING / JOIN / FRIENDS VIEW ---
  return (
    <div className="space-y-2.5 font-mono-tabular text-xs min-w-0" data-testid="mp-hub-view">
      {/* Driver Identity & Online Multiplayer Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-900/95 border border-slate-800 rounded min-w-0">
        <div className="flex items-center gap-2.5 min-w-[160px] flex-1">
          <AvatarBadge avatarId={profile.identity.avatarId} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
              <span className="text-sm font-bold text-white truncate max-w-full">
                {profile.identity.displayName}
              </span>
              <span className="text-[11px] text-amber-400 truncate max-w-full">
                @{profile.identity.username}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>
                MP RACES: <strong className="text-white">{profile.stats.multiplayerRaces}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                MP WINS: <strong className="text-emerald-400">{profile.stats.multiplayerWins}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                PODIUMS: <strong className="text-amber-400">{profile.stats.podiums}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="mp-toggle-friends-btn"
            onClick={() => setSubView(subView === 'friends' ? 'hub' : 'friends')}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-[11px] font-bold text-sky-400 cursor-pointer"
          >
            {subView === 'friends' ? 'BACK TO LOBBY' : 'FRIENDS & INVITES'}
          </button>
          <button
            type="button"
            onClick={onOpenIdentityModal}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-[11px] font-bold text-slate-200 cursor-pointer"
          >
            EDIT PROFILE
          </button>
        </div>
      </div>

      {/* Incoming Room Invites Banner */}
      {roomInvites.length > 0 && (
        <div className="p-2 bg-sky-950/80 border border-sky-500 rounded flex items-center justify-between gap-2 min-w-0">
          <div className="text-[11px] text-sky-200 truncate min-w-0 flex-1">
            <strong>{roomInvites[0].fromDisplayName}</strong> invited you to Room{' '}
            <strong className="text-amber-300">{roomInvites[0].roomCode}</strong>
          </div>
          <button
            type="button"
            onClick={() => handleJoinByCode(roomInvites[0].roomCode)}
            className="px-2.5 py-1 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-[11px] rounded shrink-0 cursor-pointer"
          >
            JOIN INVITE
          </button>
        </div>
      )}

      {subView === 'friends' ? (
        /* FRIENDS & USERNAME SEARCH VIEW */
        <div className="space-y-2.5 bg-slate-900/90 border border-slate-800 rounded p-2.5 min-w-0">
          <div className="flex gap-1.5 min-w-0">
            <input
              type="text"
              value={friendSearchQuery}
              onChange={(e) => setFriendSearchQuery(e.target.value)}
              placeholder="Search drivers by @username..."
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-white text-xs"
            />
            <button
              type="button"
              onClick={async () => {
                setFriendStatusMsg(null);
                try {
                  await ensureAuthenticatedWithBackend();
                  const res = await multiplayerClient.searchPlayers(friendSearchQuery);
                  setSearchResults(res);
                } catch {
                  setFriendStatusMsg('Could not search players.');
                }
              }}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-bold rounded text-xs shrink-0 cursor-pointer"
            >
              SEARCH
            </button>
          </div>

          {friendStatusMsg && (
            <div className="text-[11px] text-emerald-400">{friendStatusMsg}</div>
          )}

          {incomingRequests.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] text-amber-400">INCOMING FRIEND REQUESTS</div>
              {incomingRequests.map((req) => (
                <div
                  key={req.playerId}
                  className="flex items-center justify-between gap-2 p-1.5 bg-slate-950 border border-slate-800 rounded min-w-0"
                >
                  <span className="truncate min-w-0 flex-1">
                    {req.displayName} (@{req.username})
                  </span>
                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await multiplayerClient.respondFriendRequest(req.playerId, true);
                        refreshFriends();
                      }}
                      className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] cursor-pointer"
                    >
                      ACCEPT
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await multiplayerClient.respondFriendRequest(req.playerId, false);
                        refreshFriends();
                      }}
                      className="px-2 py-0.5 bg-slate-800 text-slate-300 rounded text-[10px] cursor-pointer"
                    >
                      DECLINE
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {searchResults.length > 0 && (
            <div className="space-y-1 max-h-[100px] overflow-y-auto">
              <div className="text-[10px] text-slate-400">SEARCH RESULTS</div>
              {searchResults.map((p) => (
                <div
                  key={p.playerId}
                  className="flex items-center justify-between gap-2 p-1.5 bg-slate-950 border border-slate-800 rounded min-w-0"
                >
                  <span className="truncate min-w-0 flex-1">
                    {p.displayName} (@{p.username})
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await multiplayerClient.sendFriendRequest(p.username);
                      setFriendStatusMsg(`Sent friend request to @${p.username}`);
                    }}
                    className="px-2 py-0.5 bg-sky-600 text-white rounded text-[10px] shrink-0 cursor-pointer"
                  >
                    + ADD FRIEND
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1 max-h-[110px] overflow-y-auto">
            <div className="text-[10px] text-slate-400">
              FRIENDS ({friendsList.length})
            </div>
            {friendsList.length === 0 ? (
              <div className="text-[11px] text-slate-500">
                No friends added yet. Search by @username or share a 6-character room code directly!
              </div>
            ) : (
              friendsList.map((f) => (
                <div
                  key={f.playerId}
                  className="flex items-center justify-between gap-2 p-1.5 bg-slate-950 border border-slate-800 rounded min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        f.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                    />
                    <span className="truncate min-w-0">
                      {f.displayName} (@{f.username})
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {f.isOnline ? 'ONLINE' : 'OFFLINE'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* THREE PRIMARY MULTIPLAYER ACTIONS: CREATE ROOM, JOIN ROOM, QUICK MATCH */
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* 1. CREATE ROOM */}
            <button
              type="button"
              disabled={busyAction}
              data-testid="mp-create-room-btn"
              onClick={() => {
                soundEngine.playUiClick(820);
                handleCreateRoom();
              }}
              className="p-3 bg-red-600/95 hover:bg-red-500 border border-red-400 rounded text-left transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold text-amber-200 uppercase">
                PRIVATE SESSION
              </div>
              <div className="text-sm font-pixel text-white mt-0.5">CREATE ROOM</div>
              <div className="text-[11px] text-red-100 mt-1 leading-snug">
                Generate a 6-character code & host friends on any circuit.
              </div>
            </button>

            {/* 2. JOIN ROOM */}
            <div className="p-3 bg-slate-900 border border-slate-700 rounded flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold text-sky-400 uppercase">
                  HAVE AN INVITE CODE?
                </div>
                <div className="text-sm font-pixel text-white mt-0.5">JOIN ROOM</div>
              </div>
              <div className="mt-2 flex gap-1.5">
                <input
                  type="text"
                  value={joinCodeInput}
                  maxLength={6}
                  onChange={(e) =>
                    setJoinCodeInput(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                    )
                  }
                  placeholder="AX7K9P"
                  aria-label="6-character invitation code"
                  data-testid="mp-join-code-input"
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-amber-400 font-pixel text-sm tracking-widest uppercase focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busyAction}
                  data-testid="mp-join-room-btn"
                  onClick={() => {
                    soundEngine.playUiClick(780);
                    handleJoinByCode();
                  }}
                  className="px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-pixel text-xs rounded shrink-0 cursor-pointer"
                >
                  JOIN
                </button>
              </div>
            </div>

            {/* 3. QUICK MATCH */}
            <button
              type="button"
              disabled={busyAction}
              data-testid="mp-quick-match-btn"
              onClick={() => {
                soundEngine.playUiClick(800);
                handleQuickMatch();
              }}
              className="p-3 bg-slate-900 hover:bg-slate-800 border border-emerald-500/70 rounded text-left transition-colors cursor-pointer"
            >
              <div className="text-[10px] font-bold text-emerald-400 uppercase">
                INSTANT MATCHMAKING
              </div>
              <div className="text-sm font-pixel text-white mt-0.5">QUICK MATCH</div>
              <div className="text-[11px] text-slate-300 mt-1 leading-snug">
                Jump directly into an open online lobby or host a public grid.
              </div>
            </button>
          </div>

          {statusError && (
            <div
              data-testid="mp-error-banner"
              className="p-2.5 bg-red-950/90 border border-red-500 rounded text-red-200 text-xs"
            >
              {statusError}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
