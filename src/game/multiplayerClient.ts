import { AiDifficulty, GameMode, VehicleCustomization } from './types';

export interface PublicPlayerProfile {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  isGuest: boolean;
  createdAt: number;
  lastSeenAt: number;
  isOnline: boolean;
  stats: {
    totalRaces: number;
    wins: number;
    podiums: number;
    multiplayerRaces: number;
    multiplayerWins: number;
    totalDistanceMeters: number;
    xp: number;
    credits: number;
    bestLapTimes: Record<string, number>;
    bestDriftScores: Record<string, number>;
  };
}

export interface MultiplayerRoomSettings {
  trackId: string;
  gameMode: GameMode;
  laps: number;
  maxPlayers: number;
  aiCount: number;
  collisionsEnabled: boolean;
  aiDifficulty: AiDifficulty;
  isPublicQuickMatch: boolean;
}

export interface RemoteRacerTelemetry {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  speed: number;
  steerAngle: number;
  isDrifting: boolean;
  driftAngle: number;
  driftScore: number;
  lap: number;
  checkpointIndex: number;
  totalProgress: number;
  finished: boolean;
  finishTime: number | null;
  eliminated: boolean;
  sequence: number;
  updatedAt: number;
}

export interface MultiplayerRoomMember {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  vehicleId: string;
  customization: VehicleCustomization;
  ready: boolean;
  isHost: boolean;
  gridSlot: number;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
  joinedAt: number;
  lastHeartbeatAt: number;
  telemetry: RemoteRacerTelemetry | null;
  rewardClaimed: boolean;
}

export interface MultiplayerLeaderboardRow {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  vehicleId: string;
  position: number;
  finishTime: number | null;
  bestLapTime: number | null;
  totalLaps: number;
  driftScore: number;
  earnedCredits: number;
  earnedXp: number;
}

export interface MultiplayerRoomState {
  roomId: string;
  code: string;
  hostId: string;
  status: 'lobby' | 'countdown' | 'racing' | 'finished' | 'expired';
  settings: MultiplayerRoomSettings;
  members: MultiplayerRoomMember[];
  createdAt: number;
  updatedAt: number;
  serverNow: number;
  raceStartTimestamp: number | null;
  raceFinishedTimestamp: number | null;
  finalLeaderboard: MultiplayerLeaderboardRow[];
}

export interface RemoteRacerPacket {
  playerId: string;
  displayName: string;
  vehicleId: string;
  customization: VehicleCustomization;
  gridSlot: number;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
  telemetry: RemoteRacerTelemetry | null;
}

export type ConnectionState = 'connected' | 'connecting' | 'reconnecting' | 'disconnected';

export interface MultiplayerApiError extends Error {
  code?: string;
  status?: number;
  retryAfterMs?: number;
}

/**
 * Parses an HTTP `Retry-After` header (either integer seconds or HTTP-date)
 * into a bounded millisecond delay `[250ms .. 60,000ms]`.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.max(250, Math.round(seconds * 1000)));
  }

  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - nowMs;
    if (delta <= 0) return 250;
    return Math.min(60_000, Math.max(250, delta));
  }

  return null;
}

/**
 * Computes bounded exponential backoff with jitter so retryable requests never
 * synchronize into retry storms.
 */
export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs = 450,
  maxDelayMs = 8000,
  jitterFactor: number = Math.random()
): number {
  const clampedAttempt = Math.max(0, Math.min(6, attempt));
  const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** clampedAttempt);
  const clampedJitter = Math.max(0, Math.min(1, jitterFactor));
  const multiplier = 0.75 + clampedJitter * 0.5; // [0.75 .. 1.25]
  return Math.min(maxDelayMs, Math.max(150, Math.round(expDelay * multiplier)));
}

/**
 * Determines whether an HTTP status code is safe to retry.
 * Authentication (401/403), validation (400/422), not-found (404), conflict (409),
 * and expired room (410) responses are strictly non-retryable.
 */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

const MAX_RETRY_ATTEMPTS = 2;
const MIN_TELEMETRY_SYNC_INTERVAL_MS = 90;

export class MultiplayerSessionManager {
  private readonly apiBaseUrl: string = (
    (import.meta.env?.VITE_MULTIPLAYER_API_URL as string | undefined) || ''
  ).replace(/\/+$/, '');
  private authToken: string | null = null;
  private activeRoomCode: string | null = null;
  private eventSource: EventSource | null = null;
  private pollTimerId: number | null = null;
  private sequenceCounter = 1;
  private clockOffsetMs = 0; // serverNow - Date.now()

  private rateLimitCooldownUntilMs = 0;
  private lastStreamEventAt = 0;
  private roomPollInFlight = false;
  private telemetrySyncInFlight = false;
  private lastTelemetrySyncAt = 0;
  private consecutivePollFailures = 0;
  private searchAbortController: AbortController | null = null;
  private inFlightGetRequests: Map<string, Promise<unknown>> = new Map();
  private inFlightMutations: Map<string, Promise<unknown>> = new Map();

  public connectionState: ConnectionState = 'disconnected';
  public currentRoom: MultiplayerRoomState | null = null;
  public remoteRacers: Map<string, RemoteRacerPacket> = new Map();

  private onRoomUpdateCallbacks: Set<(room: MultiplayerRoomState | null) => void> = new Set();
  private onTelemetryCallbacks: Set<(racers: RemoteRacerPacket[]) => void> = new Set();
  private onConnectionCallbacks: Set<(state: ConnectionState) => void> = new Set();

  public resolveApiUrl(path: string): string {
    if (!this.apiBaseUrl) return path;
    return `${this.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  public setAuthToken(token: string | null): void {
    this.authToken = token;
  }

  public getAuthToken(): string | null {
    return this.authToken;
  }

  public getSynchronizedServerNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  public onRoomUpdate(cb: (room: MultiplayerRoomState | null) => void): () => void {
    this.onRoomUpdateCallbacks.add(cb);
    return () => this.onRoomUpdateCallbacks.delete(cb);
  }

  public onTelemetry(cb: (racers: RemoteRacerPacket[]) => void): () => void {
    this.onTelemetryCallbacks.add(cb);
    return () => this.onTelemetryCallbacks.delete(cb);
  }

  public onConnectionState(cb: (state: ConnectionState) => void): () => void {
    this.onConnectionCallbacks.add(cb);
    return () => this.onConnectionCallbacks.delete(cb);
  }

  private setConnectionState(state: ConnectionState): void {
    if (this.connectionState === state) return;
    this.connectionState = state;
    for (const cb of this.onConnectionCallbacks) cb(state);
  }

  private emitRoomState(room: MultiplayerRoomState | null): void {
    this.currentRoom = room;
    if (room && typeof room.serverNow === 'number') {
      this.clockOffsetMs = room.serverNow - Date.now();
    }
    if (room) {
      for (const m of room.members) {
        this.remoteRacers.set(m.playerId, {
          playerId: m.playerId,
          displayName: m.displayName,
          vehicleId: m.vehicleId,
          customization: m.customization,
          gridSlot: m.gridSlot,
          connectionStatus: m.connectionStatus,
          telemetry: m.telemetry,
        });
      }
    }
    for (const cb of this.onRoomUpdateCallbacks) cb(room);
  }

  public getRateLimitCooldownRemainingMs(): number {
    return Math.max(0, this.rateLimitCooldownUntilMs - Date.now());
  }

  private async runDeduplicatedMutation<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlightMutations.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = fn().finally(() => {
      this.inFlightMutations.delete(key);
    });
    this.inFlightMutations.set(key, promise);
    return promise;
  }

  private async requestJson<T>(
    path: string,
    options: RequestInit = {},
    requestMeta: { isBackground?: boolean; maxRetries?: number } = {}
  ): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();
    const dedupKey = method === 'GET' ? `${method}:${path}:${this.authToken || ''}` : null;

    if (dedupKey) {
      const existing = this.inFlightGetRequests.get(dedupKey) as Promise<T> | undefined;
      if (existing) return existing;
    }

    const executeRequest = async (): Promise<T> => {
      const maxRetries = requestMeta.maxRetries ?? ( requestMeta.isBackground ? 0 : MAX_RETRY_ATTEMPTS );

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const cooldownRemaining = this.getRateLimitCooldownRemainingMs();
        if (cooldownRemaining > 0) {
          if (requestMeta.isBackground) {
            const bgErr = new Error('Skipped background request during rate-limit cooldown.') as MultiplayerApiError;
            bgErr.code = 'RATE_LIMITED';
            bgErr.status = 429;
            bgErr.retryAfterMs = cooldownRemaining;
            throw bgErr;
          }
          if (cooldownRemaining <= 2000 && attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, cooldownRemaining));
          } else {
            const waitSec = Math.max(1, Math.ceil(cooldownRemaining / 1000));
            const rlErr = new Error(
              `Multiplayer service rate limit active. Please wait ${waitSec}s before trying again.`
            ) as MultiplayerApiError;
            rlErr.code = 'RATE_LIMITED';
            rlErr.status = 429;
            rlErr.retryAfterMs = cooldownRemaining;
            throw rlErr;
          }
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(options.headers as Record<string, string>),
        };
        if (this.authToken) {
          headers['Authorization'] = `Bearer ${this.authToken}`;
        }

        let res: Response;
        try {
          res = await fetch(this.resolveApiUrl(path), {
            ...options,
            headers,
          });
        } catch (networkErr) {
          if (
            (networkErr as { name?: string })?.name === 'AbortError' ||
            attempt >= maxRetries ||
            requestMeta.isBackground
          ) {
            throw networkErr;
          }
          const delayMs = computeBackoffDelayMs(attempt);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }

        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          return data as T;
        }

        const headerRetryMs = parseRetryAfterMs(res.headers.get('Retry-After'));
        const bodyRetryMs =
          typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
            ? Math.min(60_000, Math.round(data.retryAfterSeconds * 1000))
            : null;
        const retryAfterMs = headerRetryMs ?? bodyRetryMs;

        if (res.status === 429) {
          const cooldownMs = retryAfterMs ?? computeBackoffDelayMs(attempt, 1000, 12_000);
          this.rateLimitCooldownUntilMs = Math.max(
            this.rateLimitCooldownUntilMs,
            Date.now() + cooldownMs
          );
        }

        if (isRetryableStatus(res.status) && attempt < maxRetries && !requestMeta.isBackground) {
          const waitMs = retryAfterMs ?? computeBackoffDelayMs(attempt);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }

        const defaultMsg =
          res.status === 429
            ? 'Server rate limit reached. Please wait a few seconds and try again.'
            : `Request failed (${res.status})`;
        const err = new Error(data.error || defaultMsg) as MultiplayerApiError;
        err.code = data.code || (res.status === 429 ? 'RATE_LIMITED' : undefined);
        err.status = res.status;
        if (retryAfterMs !== null) {
          err.retryAfterMs = retryAfterMs;
        }
        throw err;
      }

      throw new Error('Request retry limit exceeded.');
    };

    const promise = executeRequest().finally(() => {
      if (dedupKey) {
        this.inFlightGetRequests.delete(dedupKey);
      }
    });

    if (dedupKey) {
      this.inFlightGetRequests.set(dedupKey, promise);
    }

    return promise;
  }

  // --- PLAYER IDENTITY & AUTH ---
  public async registerIdentity(params: {
    displayName: string;
    username: string;
    avatarId: string;
    password?: string;
    isGuest?: boolean;
  }): Promise<{ token: string; player: PublicPlayerProfile }> {
    const res = await this.requestJson<{ token: string; player: PublicPlayerProfile }>(
      '/api/mp/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
    this.authToken = res.token;
    return res;
  }

  public async loginIdentity(params: {
    username: string;
    password?: string;
  }): Promise<{ token: string; player: PublicPlayerProfile }> {
    const res = await this.requestJson<{ token: string; player: PublicPlayerProfile }>(
      '/api/mp/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
    this.authToken = res.token;
    return res;
  }

  public async fetchMe(): Promise<PublicPlayerProfile | null> {
    if (!this.authToken) return null;
    try {
      const res = await this.requestJson<{ player: PublicPlayerProfile }>('/api/mp/auth/me');
      return res.player;
    } catch {
      return null;
    }
  }

  public async updateProfile(params: {
    displayName?: string;
    username?: string;
    avatarId?: string;
  }): Promise<PublicPlayerProfile> {
    const res = await this.requestJson<{ player: PublicPlayerProfile }>(
      '/api/mp/auth/profile',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
    return res.player;
  }

  // --- FRIENDS & INVITATIONS ---
  public async fetchFriendsData(): Promise<{
    friends: PublicPlayerProfile[];
    incoming: PublicPlayerProfile[];
    invites: {
      roomCode: string;
      fromPlayerId: string;
      fromDisplayName: string;
      trackId: string;
      sentAt: number;
    }[];
  }> {
    return this.requestJson('/api/mp/friends');
  }

  public async searchPlayers(query: string): Promise<PublicPlayerProfile[]> {
    const clean = query.trim();
    if (clean.length < 2) {
      return [];
    }
    if (this.searchAbortController) {
      this.searchAbortController.abort();
    }
    const controller = new AbortController();
    this.searchAbortController = controller;
    try {
      const res = await this.requestJson<{ results: PublicPlayerProfile[] }>(
        `/api/mp/friends/search?q=${encodeURIComponent(clean)}`,
        { signal: controller.signal },
        { maxRetries: 0 }
      );
      return res.results;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return [];
      }
      throw err;
    } finally {
      if (this.searchAbortController === controller) {
        this.searchAbortController = null;
      }
    }
  }

  public async sendFriendRequest(username: string): Promise<void> {
    await this.requestJson('/api/mp/friends/request', {
      method: 'POST',
      body: JSON.stringify({ username }),
    });
  }

  public async respondFriendRequest(fromPlayerId: string, accept: boolean): Promise<void> {
    await this.requestJson('/api/mp/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ fromPlayerId, accept }),
    });
  }

  public async inviteFriendToRoom(targetPlayerId: string, roomCode: string): Promise<void> {
    await this.requestJson('/api/mp/friends/invite', {
      method: 'POST',
      body: JSON.stringify({ targetPlayerId, roomCode }),
    });
  }

  // --- PRIVATE ROOMS & LOBBIES ---
  public async createRoom(params: {
    trackId: string;
    gameMode: GameMode;
    laps: number;
    maxPlayers: number;
    aiCount: number;
    collisionsEnabled: boolean;
    aiDifficulty: AiDifficulty;
    vehicleId: string;
    customization: VehicleCustomization;
  }): Promise<MultiplayerRoomState> {
    return this.runDeduplicatedMutation('createRoom', async () => {
      this.setConnectionState('connecting');
      const res = await this.requestJson<{ room: MultiplayerRoomState }>(
        '/api/mp/rooms/create',
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      );
      this.connectToRoomStream(res.room.code);
      this.emitRoomState(res.room);
      return res.room;
    });
  }

  public async joinRoom(params: {
    code: string;
    vehicleId: string;
    customization: VehicleCustomization;
  }): Promise<MultiplayerRoomState> {
    const cleanCode = params.code.trim().toUpperCase();
    return this.runDeduplicatedMutation(`joinRoom:${cleanCode}`, async () => {
      this.setConnectionState('connecting');
      const res = await this.requestJson<{ room: MultiplayerRoomState }>(
        '/api/mp/rooms/join',
        {
          method: 'POST',
          body: JSON.stringify({
            ...params,
            code: cleanCode,
          }),
        }
      );
      this.connectToRoomStream(res.room.code);
      this.emitRoomState(res.room);
      return res.room;
    });
  }

  public async quickMatch(params: {
    vehicleId: string;
    customization: VehicleCustomization;
  }): Promise<MultiplayerRoomState> {
    return this.runDeduplicatedMutation('quickMatch', async () => {
      this.setConnectionState('connecting');
      const res = await this.requestJson<{ room: MultiplayerRoomState }>(
        '/api/mp/rooms/quick-match',
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      );
      this.connectToRoomStream(res.room.code);
      this.emitRoomState(res.room);
      return res.room;
    });
  }

  public async updateMember(params: {
    ready?: boolean;
    vehicleId?: string;
    customization?: VehicleCustomization;
  }): Promise<MultiplayerRoomState | null> {
    if (!this.activeRoomCode) return null;
    const res = await this.requestJson<{ room: MultiplayerRoomState }>(
      `/api/mp/rooms/${this.activeRoomCode}/member`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
    this.emitRoomState(res.room);
    return res.room;
  }

  public async updateRoomSettings(
    partial: Partial<MultiplayerRoomSettings>
  ): Promise<MultiplayerRoomState | null> {
    if (!this.activeRoomCode) return null;
    const res = await this.requestJson<{ room: MultiplayerRoomState }>(
      `/api/mp/rooms/${this.activeRoomCode}/settings`,
      {
        method: 'POST',
        body: JSON.stringify(partial),
      }
    );
    this.emitRoomState(res.room);
    return res.room;
  }

  public async startRace(): Promise<MultiplayerRoomState | null> {
    if (!this.activeRoomCode) return null;
    const res = await this.requestJson<{ room: MultiplayerRoomState }>(
      `/api/mp/rooms/${this.activeRoomCode}/start`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    this.emitRoomState(res.room);
    return res.room;
  }

  public async resetRoomToLobby(): Promise<MultiplayerRoomState | null> {
    if (!this.activeRoomCode) return null;
    const res = await this.requestJson<{ room: MultiplayerRoomState }>(
      `/api/mp/rooms/${this.activeRoomCode}/reset-lobby`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    this.emitRoomState(res.room);
    return res.room;
  }

  public async sendRaceTelemetry(state: Omit<RemoteRacerTelemetry, 'sequence' | 'updatedAt'>): Promise<void> {
    if (!this.activeRoomCode || !this.authToken) return;
    if (this.telemetrySyncInFlight) return;
    if (this.getRateLimitCooldownRemainingMs() > 0) return;

    const now = Date.now();
    if (now - this.lastTelemetrySyncAt < MIN_TELEMETRY_SYNC_INTERVAL_MS) return;

    this.telemetrySyncInFlight = true;
    this.lastTelemetrySyncAt = now;
    const sequence = this.sequenceCounter++;
    try {
      const res = await this.requestJson<{
        status: MultiplayerRoomState['status'];
        serverNow: number;
        raceStartTimestamp: number | null;
        racers: RemoteRacerPacket[];
        finalLeaderboard: MultiplayerLeaderboardRow[];
      }>(
        `/api/mp/rooms/${this.activeRoomCode}/sync`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...state,
            sequence,
          }),
        },
        { isBackground: true, maxRetries: 0 }
      );

      this.setConnectionState('connected');
      this.clockOffsetMs = res.serverNow - Date.now();
      for (const r of res.racers) {
        this.remoteRacers.set(r.playerId, r);
      }
      for (const cb of this.onTelemetryCallbacks) {
        cb(res.racers);
      }

      if (this.currentRoom) {
        const statusChanged = this.currentRoom.status !== res.status;
        this.currentRoom.status = res.status;
        if (res.finalLeaderboard && res.finalLeaderboard.length > 0) {
          this.currentRoom.finalLeaderboard = res.finalLeaderboard;
        }
        if (statusChanged) {
          for (const cb of this.onRoomUpdateCallbacks) cb({ ...this.currentRoom });
        }
      }
    } catch (err) {
      const status = (err as MultiplayerApiError)?.status;
      if (status === 404 || status === 410) {
        this.disconnectStream();
      } else {
        this.setConnectionState('reconnecting');
      }
    } finally {
      this.telemetrySyncInFlight = false;
    }
  }

  public async reportRaceFinish(params: {
    finishTime: number;
    bestLapTime: number | null;
    driftScore: number;
    distanceMeters: number;
  }): Promise<{
    room: MultiplayerRoomState;
    playerResult: MultiplayerLeaderboardRow;
    player: PublicPlayerProfile;
  } | null> {
    if (!this.activeRoomCode) return null;
    const code = this.activeRoomCode;
    return this.runDeduplicatedMutation(`finish:${code}`, async () => {
      const res = await this.requestJson<{
        room: MultiplayerRoomState;
        playerResult: MultiplayerLeaderboardRow;
        player: PublicPlayerProfile;
      }>(`/api/mp/rooms/${code}/finish`, {
        method: 'POST',
        body: JSON.stringify(params),
      });
      this.emitRoomState(res.room);
      return res;
    });
  }

  public async leaveRoom(): Promise<void> {
    const code = this.activeRoomCode;
    this.disconnectStream();
    this.activeRoomCode = null;
    this.remoteRacers.clear();
    this.emitRoomState(null);
    if (code && this.authToken) {
      await this.requestJson(
        `/api/mp/rooms/${code}/leave`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
        { maxRetries: 1 }
      ).catch(() => {});
    }
  }

  private connectToRoomStream(code: string): void {
    this.disconnectStream();
    this.activeRoomCode = code;
    this.consecutivePollFailures = 0;
    const isAutomated = typeof navigator !== 'undefined' && navigator.webdriver === true;

    if (
      typeof window !== 'undefined' &&
      'EventSource' in window &&
      this.authToken &&
      !isAutomated
    ) {
      const es = new EventSource(
        this.resolveApiUrl(
          `/api/mp/rooms/${code}/stream?token=${encodeURIComponent(this.authToken)}`
        )
      );
      this.eventSource = es;

      es.onopen = () => {
        this.lastStreamEventAt = Date.now();
        this.setConnectionState('connected');
      };

      es.addEventListener('room:state', (e: MessageEvent) => {
        try {
          const room = JSON.parse(e.data) as MultiplayerRoomState;
          this.lastStreamEventAt = Date.now();
          this.setConnectionState('connected');
          this.emitRoomState(room);
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener('room:telemetry', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data) as {
            code: string;
            status: MultiplayerRoomState['status'];
            serverNow: number;
            racers: RemoteRacerPacket[];
          };
          this.lastStreamEventAt = Date.now();
          this.clockOffsetMs = payload.serverNow - Date.now();
          for (const r of payload.racers) {
            this.remoteRacers.set(r.playerId, r);
          }
          for (const cb of this.onTelemetryCallbacks) {
            cb(payload.racers);
          }
        } catch {
          // Ignore malformed event
        }
      });

      es.onerror = () => {
        if (this.activeRoomCode) {
          this.setConnectionState('reconnecting');
        }
      };
    } else if (isAutomated) {
      this.setConnectionState('connected');
    }

    // Resilient fallback state sync poll with in-flight guard, SSE-active suppression, and backoff
    const basePollIntervalMs = isAutomated ? 450 : 2000;
    this.pollTimerId = window.setInterval(async () => {
      if (!this.activeRoomCode || !this.authToken) return;
      if (this.roomPollInFlight) return;
      if (this.getRateLimitCooldownRemainingMs() > 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;

      // Skip redundant HTTP polling while SSE EventSource is open and recently active
      const sseHealthy =
        this.eventSource !== null &&
        this.eventSource.readyState === 1 &&
        Date.now() - this.lastStreamEventAt < 5000;
      if (sseHealthy) return;

      // Apply exponential backoff spacing if recent polls failed
      if (this.consecutivePollFailures > 0) {
        const backoffSkipTicks = Math.min(8, 2 ** this.consecutivePollFailures - 1);
        this.consecutivePollFailures = Math.max(0, this.consecutivePollFailures - 1);
        if (backoffSkipTicks > 1) return;
      }

      this.roomPollInFlight = true;
      try {
        const res = await this.requestJson<{ room: MultiplayerRoomState }>(
          `/api/mp/rooms/${this.activeRoomCode}`,
          {},
          { isBackground: true, maxRetries: 0 }
        );
        this.consecutivePollFailures = 0;
        this.setConnectionState('connected');
        this.emitRoomState(res.room);
      } catch (err) {
        const status = (err as MultiplayerApiError)?.status;
        if (status === 404 || status === 410 || status === 401) {
          // Room no longer exists or session unauthorized — stop polling immediately
          this.disconnectStream();
          this.activeRoomCode = null;
          this.emitRoomState(null);
          return;
        }
        this.consecutivePollFailures = Math.min(5, this.consecutivePollFailures + 1);
        this.setConnectionState('reconnecting');
      } finally {
        this.roomPollInFlight = false;
      }
    }, basePollIntervalMs);
  }

  private disconnectStream(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.pollTimerId !== null) {
      clearInterval(this.pollTimerId);
      this.pollTimerId = null;
    }
    this.roomPollInFlight = false;
    this.telemetrySyncInFlight = false;
    this.setConnectionState('disconnected');
  }
}

export const multiplayerClient = new MultiplayerSessionManager();
