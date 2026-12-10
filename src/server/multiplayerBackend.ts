import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { OFFICIAL_PRODUCTION_ORIGIN } from '../game/routeSystem.ts';
import {
  createMultiplayerStore,
  type MultiplayerStore,
  type StorageStatus,
  type StoreConflictError,
} from './multiplayerStore.ts';

/**
 * Unambiguous 6-character invitation code alphabet (excludes O/0 and I/1).
 */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const DEFAULT_ROOM_IDLE_TTL_MS = 25 * 60 * 1000; // 25 minutes
const ROOM_FINISHED_TTL_SECONDS = 15 * 60; // 15 minutes post-race
const REWARD_CLAIM_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const MIN_PRODUCTION_AUTH_SECRET_LENGTH = 32;

const VALID_TRACK_IDS = new Set([
  'neon_metropolis',
  'alpine_pass',
  'coastline_drive',
  'desert_run',
  'industrial_district',
  'forest_circuit',
  'grand_prix_circuit',
  'night_drift_docks',
]);

const VALID_GAME_MODES = new Set([
  'circuit_race',
  'time_trial',
  'drift_challenge',
  'sprint_race',
  'checkpoint_challenge',
  'elimination_race',
  'championship',
  'free_drive',
]);

const VALID_VEHICLES = new Set([
  'apex_86',
  'kyoto_rx',
  'baja_raider',
  'monza_gt',
  'nebula_cyber',
  'valkyrie_gp',
]);

export interface ServerPlayerRecord {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  isGuest: boolean;
  passwordHash: string | null;
  passwordSalt: string | null;
  createdAt: number;
  lastSeenAt: number;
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
  friends: string[]; // array of friend playerIds
  incomingFriendRequests: string[]; // playerIds
  outgoingFriendRequests: string[]; // playerIds
  roomInvites: {
    roomCode: string;
    fromPlayerId: string;
    fromDisplayName: string;
    trackId: string;
    sentAt: number;
  }[];
}

export interface RoomSettings {
  trackId: string;
  gameMode: string;
  laps: number;
  maxPlayers: number;
  aiCount: number;
  collisionsEnabled: boolean;
  aiDifficulty: 'rookie' | 'pro' | 'elite';
  isPublicQuickMatch: boolean;
}

export interface RoomPlayerRealtimeState {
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

export interface RoomMember {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  vehicleId: string;
  customization: Record<string, unknown>;
  ready: boolean;
  isHost: boolean;
  gridSlot: number;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
  joinedAt: number;
  lastHeartbeatAt: number;
  telemetry: RoomPlayerRealtimeState | null;
  bestLapTime?: number | null;
  rewardClaimed: boolean;
}

export interface RoomFinalResultEntry {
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
  isAi?: boolean;
}

export interface ServerRoom {
  roomId: string;
  code: string;
  hostId: string;
  status: 'lobby' | 'countdown' | 'racing' | 'finished' | 'expired';
  settings: RoomSettings;
  members: Record<string, RoomMember>;
  createdAt: number;
  updatedAt: number;
  raceStartTimestamp: number | null;
  raceFinishedTimestamp: number | null;
  finalLeaderboard: RoomFinalResultEntry[];
}

export interface MultiplayerServerOptions {
  store?: MultiplayerStore;
  roomIdleTtlMs?: number;
}

export class AuthoritativeMultiplayerServer {
  private readonly store: MultiplayerStore;
  private readonly tokenSecret: string | null;
  private readonly authConfigured: boolean;
  private readonly isServerlessRuntime: boolean;
  private readonly roomIdleTtlMs: number;
  private readonly roomIdleTtlSeconds: number;
  private sseClientsByRoom: Map<string, Set<ServerResponse>> = new Map();

  constructor(rootDir: string, options: MultiplayerServerOptions = {}) {
    this.isServerlessRuntime = process.env.VERCEL === '1';
    this.roomIdleTtlMs = Math.max(1000, options.roomIdleTtlMs ?? DEFAULT_ROOM_IDLE_TTL_MS);
    this.roomIdleTtlSeconds = Math.max(2, Math.ceil(this.roomIdleTtlMs / 1000));

    const envSecret = (process.env.MP_AUTH_SECRET || '').trim();
    if (envSecret.length >= MIN_PRODUCTION_AUTH_SECRET_LENGTH) {
      this.tokenSecret = envSecret;
      this.authConfigured = true;
    } else if (!this.isServerlessRuntime) {
      // Local dev / single-node convenience fallback; never used in Vercel serverless production
      this.tokenSecret = envSecret || crypto.randomBytes(32).toString('hex');
      this.authConfigured = true;
    } else {
      // Fail-closed in Vercel serverless when MP_AUTH_SECRET is missing or weak
      this.tokenSecret = null;
      this.authConfigured = false;
    }

    this.store = options.store ?? createMultiplayerStore(rootDir);
  }

  public getStorageStatus(): StorageStatus {
    return this.store.getStatus();
  }

  private hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
    const salt = saltHex || crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return { hash: derived, salt };
  }

  private verifyPassword(password: string, hashHex: string, saltHex: string): boolean {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  private requireAuthSecret(): string {
    if (!this.tokenSecret) {
      const err = new Error(
        'Server authentication secret is not configured. Set MP_AUTH_SECRET (minimum 32 characters) in Vercel Environment Variables.'
      ) as Error & { code: string; status: number };
      err.code = 'AUTH_SECRET_UNCONFIGURED';
      err.status = 503;
      throw err;
    }
    return this.tokenSecret;
  }

  private issueSessionToken(player: ServerPlayerRecord): string {
    const secret = this.requireAuthSecret();
    const payload = {
      p: player.playerId,
      d: player.displayName,
      u: player.username,
      a: player.avatarId,
      g: player.isGuest ? 1 : 0,
      n: crypto.randomBytes(6).toString('hex'),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
    return `${payloadB64}.${sig}`;
  }

  private async verifySignedToken(token: string): Promise<ServerPlayerRecord | null> {
    const secret = this.requireAuthSecret();
    const dotIndex = token.indexOf('.');
    if (dotIndex <= 0) return null;
    const payloadB64 = token.slice(0, dotIndex);
    const sigB64 = token.slice(dotIndex + 1);
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest('base64url');
    const aBuf = Buffer.from(sigB64, 'utf8');
    const bBuf = Buffer.from(expectedSig, 'utf8');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
      return null;
    }

    try {
      const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
        p?: string;
        d?: string;
        u?: string;
        a?: string;
        g?: number;
      };
      if (!decoded.p || !decoded.d || !decoded.u) return null;

      let existing = await this.store.getPlayer(decoded.p);
      if (!existing) {
        const now = Date.now();
        existing = {
          playerId: decoded.p,
          displayName: decoded.d,
          username: decoded.u,
          avatarId: decoded.a || 'helmet_red',
          isGuest: Boolean(decoded.g),
          passwordHash: null,
          passwordSalt: null,
          createdAt: now,
          lastSeenAt: now,
          stats: {
            totalRaces: 0,
            wins: 0,
            podiums: 0,
            multiplayerRaces: 0,
            multiplayerWins: 0,
            totalDistanceMeters: 0,
            xp: 0,
            credits: 1500,
            bestLapTimes: {},
            bestDriftScores: {},
          },
          friends: [],
          incomingFriendRequests: [],
          outgoingFriendRequests: [],
          roomInvites: [],
        };
        await this.store.createPlayerAtomic(existing).catch(() => {});
      }
      return existing;
    } catch {
      return null;
    }
  }

  private generateCandidateRoomCode(): string {
    let code = '';
    for (let i = 0; i < 6; i++) {
      const idx = crypto.randomInt(0, ROOM_CODE_ALPHABET.length);
      code += ROOM_CODE_ALPHABET[idx];
    }
    return code;
  }

  private sanitizePublicPlayer(p: ServerPlayerRecord) {
    return {
      playerId: p.playerId,
      displayName: p.displayName,
      username: p.username,
      avatarId: p.avatarId,
      isGuest: p.isGuest,
      createdAt: p.createdAt,
      lastSeenAt: p.lastSeenAt,
      isOnline: Date.now() - p.lastSeenAt < 25000,
      stats: p.stats,
    };
  }

  private normalizeRoomLifecycle(room: ServerRoom, now: number): { changed: boolean; expired: boolean } {
    let changed = false;

    if (room.status === 'expired' || now - room.updatedAt > this.roomIdleTtlMs) {
      if (room.status !== 'expired') {
        room.status = 'expired';
        changed = true;
      }
      return { changed, expired: true };
    }

    if (
      room.status === 'countdown' &&
      room.raceStartTimestamp !== null &&
      now >= room.raceStartTimestamp
    ) {
      room.status = 'racing';
      room.updatedAt = now;
      changed = true;
    }

    for (const member of Object.values(room.members)) {
      const elapsed = now - member.lastHeartbeatAt;
      const nextStatus: RoomMember['connectionStatus'] =
        elapsed > 15000 ? 'disconnected' : elapsed > 5500 ? 'reconnecting' : 'connected';
      if (member.connectionStatus !== nextStatus) {
        member.connectionStatus = nextStatus;
        changed = true;
      }
    }

    // If host disconnected, promote the first connected member
    const hostMember = room.members[room.hostId];
    if (hostMember && hostMember.connectionStatus === 'disconnected') {
      const replacement = Object.values(room.members).find(
        (m) => m.connectionStatus === 'connected' && m.playerId !== room.hostId
      );
      if (replacement) {
        hostMember.isHost = false;
        replacement.isHost = true;
        room.hostId = replacement.playerId;
        changed = true;
      }
    }

    return { changed, expired: false };
  }

  private sanitizeRoom(room: ServerRoom) {
    const now = Date.now();
    this.normalizeRoomLifecycle(room, now);
    const membersList = Object.values(room.members).sort((a, b) => a.gridSlot - b.gridSlot);
    return {
      roomId: room.roomId,
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      settings: room.settings,
      members: membersList,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      serverNow: now,
      raceStartTimestamp: room.raceStartTimestamp,
      raceFinishedTimestamp: room.raceFinishedTimestamp,
      finalLeaderboard: room.finalLeaderboard,
    };
  }

  private broadcastLocalSseEvent(code: string, eventType: string, payload: unknown): void {
    const clients = this.sseClientsByRoom.get(code);
    if (!clients || clients.size === 0) return;
    const message = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(message);
      } catch {
        clients.delete(res);
      }
    }
  }

  private async authenticateRequest(req: IncomingMessage): Promise<ServerPlayerRecord | null> {
    const authHeader = req.headers['authorization'];
    let token = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.url) {
      const urlObj = new URL(req.url, 'http://localhost:3000');
      token = urlObj.searchParams.get('token') || '';
    }
    if (!token) return null;

    const player = await this.verifySignedToken(token);
    if (player) {
      player.lastSeenAt = Date.now();
    }
    return player;
  }

  private async readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const preParsed = (req as IncomingMessage & { body?: unknown }).body;
    if (preParsed !== undefined && preParsed !== null) {
      if (typeof preParsed === 'object' && !Buffer.isBuffer(preParsed)) {
        return preParsed as Record<string, unknown>;
      }
      if (typeof preParsed === 'string') {
        return preParsed ? (JSON.parse(preParsed) as Record<string, unknown>) : {};
      }
      if (Buffer.isBuffer(preParsed)) {
        const str = preParsed.toString('utf8');
        return str ? (JSON.parse(str) as Record<string, unknown>) : {};
      }
    }

    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 256 * 1024) {
          reject(new Error('Payload too large'));
        }
      });
      req.on('end', () => {
        if (!body) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });
  }

  private applyCorsHeaders(req: IncomingMessage, res: ServerResponse): boolean {
    const originHeader = req.headers.origin;
    if (typeof originHeader !== 'string' || !originHeader) {
      return false;
    }

    const normalizedOrigin = originHeader.trim().replace(/\/+$/, '');
    const allowedList = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);

    if (!allowedList.includes(OFFICIAL_PRODUCTION_ORIGIN)) {
      allowedList.push(OFFICIAL_PRODUCTION_ORIGIN);
    }
    if (process.env.APP_URL) {
      const normalizedAppUrl = process.env.APP_URL.trim().replace(/\/+$/, '');
      if (normalizedAppUrl && !allowedList.includes(normalizedAppUrl)) {
        allowedList.push(normalizedAppUrl);
      }
    }
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      allowedList.push(
        `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
      );
    }
    if (process.env.VERCEL_URL) {
      allowedList.push(
        `https://${process.env.VERCEL_URL.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
      );
    }

    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || '';
    let isAllowed = allowedList.includes(normalizedOrigin);
    if (!isAllowed && typeof hostHeader === 'string' && hostHeader) {
      try {
        const parsedOrigin = new URL(normalizedOrigin);
        if (parsedOrigin.host === hostHeader) {
          isAllowed = true;
        }
      } catch {
        // Ignore malformed origin header
      }
    }

    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      return true;
    }
    return false;
  }

  private sendJson(res: ServerResponse, status: number, data: unknown): void {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  }

  private async allocateAndCreateRoom(
    buildRoom: (code: string) => ServerRoom
  ): Promise<ServerRoom> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const code = this.generateCandidateRoomCode();
      const candidate = buildRoom(code);
      const created = await this.store.createRoomAtomic(candidate, this.roomIdleTtlSeconds);
      if (created) {
        return candidate;
      }
    }
    throw new Error('Unable to allocate a unique room code. Please try again.');
  }

  private buildDefaultCustomization(input: unknown): Record<string, unknown> {
    if (input && typeof input === 'object' && !Array.isArray(input)) {
      return input as Record<string, unknown>;
    }
    return {
      bodyPrimary: '#ef4444',
      bodySecondary: '#0f172a',
      spoiler: '#dc2626',
      wheelRim: '#e2e8f0',
      livery: 'none',
    };
  }

  public async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ): Promise<void> {
    if (!req.url || !req.url.startsWith('/api/mp')) {
      next();
      return;
    }

    this.applyCorsHeaders(req, res);

    const urlObj = new URL(req.url, 'http://localhost:3000');
    const pathname = urlObj.pathname;
    const method = req.method || 'GET';

    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    try {
      // 0. GET /api/mp/health (Deployment, Auth & Shared Storage Readiness Check)
      if (method === 'GET' && (pathname === '/api/mp/health' || pathname === '/api/mp')) {
        const storageStatus = this.store.getStatus();
        let activeRooms = 0;
        let registeredPlayers = 0;
        let storageReachable = storageStatus.ready;
        let storageError: string | undefined = storageStatus.reason;

        if (storageStatus.ready) {
          try {
            [activeRooms, registeredPlayers] = await Promise.all([
              this.store.countActiveRooms(),
              this.store.countPlayers(),
            ]);
          } catch (err) {
            storageReachable = false;
            storageError = err instanceof Error ? err.message : 'Storage health check failed.';
          }
        }

        const isReady = storageReachable && this.authConfigured;
        this.sendJson(res, isReady ? 200 : 503, {
          ok: isReady,
          service: 'apex-stack-gp-multiplayer',
          runtime: this.isServerlessRuntime ? 'vercel-serverless' : 'node-persistent',
          storage: {
            backend: storageStatus.backend,
            shared: storageStatus.shared,
            ready: storageReachable,
            ...(storageError ? { reason: storageError } : {}),
          },
          auth: {
            configured: this.authConfigured,
          },
          activeRooms,
          registeredPlayers,
          serverNow: Date.now(),
        });
        return;
      }

      // Guard: fail closed in serverless production when shared storage or MP_AUTH_SECRET is missing
      const storageStatus = this.store.getStatus();
      if (!storageStatus.ready) {
        this.sendJson(res, 503, {
          code: 'SHARED_STORAGE_UNCONFIGURED',
          error:
            storageStatus.reason ||
            'Shared Redis multiplayer storage is not configured for serverless production.',
        });
        return;
      }
      if (!this.authConfigured) {
        this.sendJson(res, 503, {
          code: 'AUTH_SECRET_UNCONFIGURED',
          error:
            'Server authentication secret is not configured. Set MP_AUTH_SECRET (minimum 32 characters) in Vercel Environment Variables.',
        });
        return;
      }

      // 1. POST /api/mp/auth/register
      if (method === 'POST' && pathname === '/api/mp/auth/register') {
        const body = await this.readJsonBody(req);
        const rawDisplayName = String(body.displayName || '').trim().slice(0, 24);
        const rawUsername = String(body.username || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '')
          .slice(0, 20);
        const avatarId = String(body.avatarId || 'helmet_red').slice(0, 24);
        const isGuest = Boolean(body.isGuest);
        const password = typeof body.password === 'string' ? body.password : '';

        if (!rawDisplayName || rawDisplayName.length < 2) {
          this.sendJson(res, 400, { error: 'Display name must be at least 2 characters.' });
          return;
        }
        if (!rawUsername || rawUsername.length < 3) {
          this.sendJson(res, 400, {
            error: 'Username must be at least 3 alphanumeric characters.',
          });
          return;
        }

        const existingByUsername = await this.store.getPlayerByUsername(rawUsername);
        if (existingByUsername) {
          if (
            password &&
            existingByUsername.passwordHash &&
            existingByUsername.passwordSalt &&
            this.verifyPassword(
              password,
              existingByUsername.passwordHash,
              existingByUsername.passwordSalt
            )
          ) {
            const updated = await this.store.updatePlayerAtomic(existingByUsername.playerId, (p) => {
              p.lastSeenAt = Date.now();
              return { save: true, result: undefined };
            });
            const rec = updated.player || existingByUsername;
            const token = this.issueSessionToken(rec);
            this.sendJson(res, 200, {
              token,
              player: this.sanitizePublicPlayer(rec),
            });
            return;
          }
          this.sendJson(res, 409, {
            error: `Username "@${rawUsername}" is already registered. Choose another username or sign in.`,
          });
          return;
        }

        const playerId = `plr_${crypto.randomBytes(8).toString('hex')}`;
        const pwData = password ? this.hashPassword(password) : null;
        const now = Date.now();

        const newPlayer: ServerPlayerRecord = {
          playerId,
          displayName: rawDisplayName,
          username: rawUsername,
          avatarId,
          isGuest,
          passwordHash: pwData ? pwData.hash : null,
          passwordSalt: pwData ? pwData.salt : null,
          createdAt: now,
          lastSeenAt: now,
          stats: {
            totalRaces: 0,
            wins: 0,
            podiums: 0,
            multiplayerRaces: 0,
            multiplayerWins: 0,
            totalDistanceMeters: 0,
            xp: 0,
            credits: 1500,
            bestLapTimes: {},
            bestDriftScores: {},
          },
          friends: [],
          incomingFriendRequests: [],
          outgoingFriendRequests: [],
          roomInvites: [],
        };

        const createOutcome = await this.store.createPlayerAtomic(newPlayer);
        if (!createOutcome.ok) {
          this.sendJson(res, 409, {
            error: `Username "@${rawUsername}" is already registered. Choose another username or sign in.`,
          });
          return;
        }

        const token = this.issueSessionToken(newPlayer);
        this.sendJson(res, 201, {
          token,
          player: this.sanitizePublicPlayer(newPlayer),
        });
        return;
      }

      // 2. POST /api/mp/auth/login
      if (method === 'POST' && pathname === '/api/mp/auth/login') {
        const body = await this.readJsonBody(req);
        const rawUsername = String(body.username || '')
          .trim()
          .toLowerCase();
        const password = typeof body.password === 'string' ? body.password : '';

        const found = await this.store.getPlayerByUsername(rawUsername);
        if (!found) {
          this.sendJson(res, 404, { error: 'Account not found for that username.' });
          return;
        }

        if (found.passwordHash && found.passwordSalt) {
          if (!password || !this.verifyPassword(password, found.passwordHash, found.passwordSalt)) {
            this.sendJson(res, 401, { error: 'Invalid credentials for this username.' });
            return;
          }
        }

        const updated = await this.store.updatePlayerAtomic(found.playerId, (p) => {
          p.lastSeenAt = Date.now();
          return { save: true, result: undefined };
        });
        const rec = updated.player || found;
        const token = this.issueSessionToken(rec);

        this.sendJson(res, 200, {
          token,
          player: this.sanitizePublicPlayer(rec),
        });
        return;
      }

      // 3. GET /api/mp/auth/me
      if (method === 'GET' && pathname === '/api/mp/auth/me') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        this.sendJson(res, 200, { player: this.sanitizePublicPlayer(player) });
        return;
      }

      // 4. POST /api/mp/auth/profile
      if (method === 'POST' && pathname === '/api/mp/auth/profile') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const body = await this.readJsonBody(req);
        const nextDisplayName =
          typeof body.displayName === 'string' && body.displayName.trim().length >= 2
            ? body.displayName.trim().slice(0, 24)
            : undefined;
        const nextAvatarId =
          typeof body.avatarId === 'string' && body.avatarId.trim()
            ? body.avatarId.trim().slice(0, 24)
            : undefined;
        let requestedUsername: string | undefined;
        if (typeof body.username === 'string') {
          const clean = body.username
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '')
            .slice(0, 20);
          if (clean.length >= 3 && clean !== player.username) {
            requestedUsername = clean;
          }
        }

        const updatedRes = await this.store.updatePlayerAtomic(player.playerId, (p) => {
          if (nextDisplayName) p.displayName = nextDisplayName;
          if (nextAvatarId) p.avatarId = nextAvatarId;
          p.lastSeenAt = Date.now();
          return { save: true, newUsername: requestedUsername, result: undefined };
        });

        if (updatedRes.conflictUsername && requestedUsername) {
          this.sendJson(res, 409, { error: `Username "@${requestedUsername}" is already taken.` });
          return;
        }

        const updatedPlayer = updatedRes.player || player;

        // Propagate updated display name/avatar to any active rooms containing this player
        const activeCodes = await this.store.listActiveRoomCodes();
        for (const code of activeCodes) {
          const roomRes = await this.store.updateRoomAtomic(
            code,
            (room) => {
              if (!room.members[updatedPlayer.playerId]) {
                return { save: false, result: false };
              }
              room.members[updatedPlayer.playerId].displayName = updatedPlayer.displayName;
              room.members[updatedPlayer.playerId].username = updatedPlayer.username;
              room.members[updatedPlayer.playerId].avatarId = updatedPlayer.avatarId;
              room.updatedAt = Date.now();
              return { save: true, result: true };
            },
            this.roomIdleTtlSeconds
          );
          if (roomRes.room && roomRes.result) {
            this.broadcastLocalSseEvent(code, 'room:state', this.sanitizeRoom(roomRes.room));
          }
        }

        this.sendJson(res, 200, { player: this.sanitizePublicPlayer(updatedPlayer) });
        return;
      }

      // 5. FRIENDS & INVITATIONS ENDPOINTS
      if (method === 'GET' && pathname === '/api/mp/friends') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const friendRecords = await Promise.all(
          player.friends.map((fid) => this.store.getPlayer(fid))
        );
        const friends = friendRecords
          .filter((p): p is ServerPlayerRecord => Boolean(p))
          .map((p) => this.sanitizePublicPlayer(p));

        const incomingRecords = await Promise.all(
          player.incomingFriendRequests.map((fid) => this.store.getPlayer(fid))
        );
        const incoming = incomingRecords
          .filter((p): p is ServerPlayerRecord => Boolean(p))
          .map((p) => this.sanitizePublicPlayer(p));

        const inviteChecks = await Promise.all(
          player.roomInvites.map(async (inv) => {
            const room = await this.store.getRoom(inv.roomCode);
            if (!room) return null;
            const { expired } = this.normalizeRoomLifecycle(room, Date.now());
            return !expired && room.status === 'lobby' ? inv : null;
          })
        );
        const invites = inviteChecks.filter(
          (i): i is ServerPlayerRecord['roomInvites'][number] => Boolean(i)
        );

        this.sendJson(res, 200, { friends, incoming, invites });
        return;
      }

      if (method === 'GET' && pathname === '/api/mp/friends/search') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
        const matches = (await this.store.searchPlayers(q, player.playerId, 12)).map((p) =>
          this.sanitizePublicPlayer(p)
        );
        this.sendJson(res, 200, { results: matches });
        return;
      }

      if (method === 'POST' && pathname === '/api/mp/friends/request') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const body = await this.readJsonBody(req);
        const targetUsername = String(body.username || '')
          .trim()
          .toLowerCase();
        const targetPlayerId = typeof body.targetPlayerId === 'string' ? body.targetPlayerId : '';

        const target = targetUsername
          ? await this.store.getPlayerByUsername(targetUsername)
          : targetPlayerId
            ? await this.store.getPlayer(targetPlayerId)
            : null;

        if (!target || target.playerId === player.playerId) {
          this.sendJson(res, 404, { error: 'Player not found.' });
          return;
        }

        if (!player.friends.includes(target.playerId)) {
          await this.store.updatePlayerAtomic(target.playerId, (t) => {
            if (!t.incomingFriendRequests.includes(player.playerId)) {
              t.incomingFriendRequests.push(player.playerId);
              return { save: true, result: undefined };
            }
            return { save: false, result: undefined };
          });
          await this.store.updatePlayerAtomic(player.playerId, (p) => {
            if (!p.outgoingFriendRequests.includes(target.playerId)) {
              p.outgoingFriendRequests.push(target.playerId);
              return { save: true, result: undefined };
            }
            return { save: false, result: undefined };
          });
        }

        this.sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/mp/friends/respond') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const body = await this.readJsonBody(req);
        const fromId = String(body.fromPlayerId || '');
        const accept = Boolean(body.accept);

        await this.store.updatePlayerAtomic(player.playerId, (p) => {
          p.incomingFriendRequests = p.incomingFriendRequests.filter((id) => id !== fromId);
          if (accept && fromId && !p.friends.includes(fromId)) {
            p.friends.push(fromId);
          }
          return { save: true, result: undefined };
        });

        if (fromId) {
          await this.store.updatePlayerAtomic(fromId, (sender) => {
            sender.outgoingFriendRequests = sender.outgoingFriendRequests.filter(
              (id) => id !== player.playerId
            );
            if (accept && !sender.friends.includes(player.playerId)) {
              sender.friends.push(player.playerId);
            }
            return { save: true, result: undefined };
          });
        }

        this.sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/mp/friends/invite') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const body = await this.readJsonBody(req);
        const targetId = String(body.targetPlayerId || '');
        const roomCode = String(body.roomCode || '')
          .trim()
          .toUpperCase();
        const [room, target] = await Promise.all([
          this.store.getRoom(roomCode),
          this.store.getPlayer(targetId),
        ]);

        if (!room || !target) {
          this.sendJson(res, 404, { error: 'Room or friend not found.' });
          return;
        }
        if (!room.members[player.playerId]) {
          this.sendJson(res, 403, { error: 'You must be in the room to send an invite.' });
          return;
        }

        await this.store.updatePlayerAtomic(target.playerId, (t) => {
          t.roomInvites = [
            {
              roomCode: room.code,
              fromPlayerId: player.playerId,
              fromDisplayName: player.displayName,
              trackId: room.settings.trackId,
              sentAt: Date.now(),
            },
            ...t.roomInvites.filter((i) => i.roomCode !== room.code).slice(0, 5),
          ];
          return { save: true, result: undefined };
        });

        this.sendJson(res, 200, { ok: true });
        return;
      }

      // 6. ROOM CREATION, JOINING & LOBBY MANAGEMENT
      if (method === 'POST' && pathname === '/api/mp/rooms/create') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Sign in or create a player profile first.' });
          return;
        }
        const body = await this.readJsonBody(req);
        const now = Date.now();

        const trackId = VALID_TRACK_IDS.has(String(body.trackId))
          ? String(body.trackId)
          : 'neon_metropolis';
        const gameMode = VALID_GAME_MODES.has(String(body.gameMode))
          ? String(body.gameMode)
          : 'circuit_race';
        const vehicleId = VALID_VEHICLES.has(String(body.vehicleId))
          ? String(body.vehicleId)
          : 'apex_86';

        const room = await this.allocateAndCreateRoom((code) => ({
          roomId: `room_${crypto.randomBytes(6).toString('hex')}`,
          code,
          hostId: player.playerId,
          status: 'lobby',
          settings: {
            trackId,
            gameMode,
            laps: Math.max(1, Math.min(8, Number(body.laps) || 3)),
            maxPlayers: Math.max(2, Math.min(6, Number(body.maxPlayers) || 4)),
            aiCount: Math.max(0, Math.min(3, Number(body.aiCount ?? 2))),
            collisionsEnabled: body.collisionsEnabled !== false,
            aiDifficulty:
              body.aiDifficulty === 'rookie' || body.aiDifficulty === 'elite'
                ? body.aiDifficulty
                : 'pro',
            isPublicQuickMatch: Boolean(body.isPublicQuickMatch),
          },
          members: {
            [player.playerId]: {
              playerId: player.playerId,
              displayName: player.displayName,
              username: player.username,
              avatarId: player.avatarId,
              vehicleId,
              customization: this.buildDefaultCustomization(body.customization),
              ready: true,
              isHost: true,
              gridSlot: 0,
              connectionStatus: 'connected',
              joinedAt: now,
              lastHeartbeatAt: now,
              telemetry: null,
              bestLapTime: null,
              rewardClaimed: false,
            },
          },
          createdAt: now,
          updatedAt: now,
          raceStartTimestamp: null,
          raceFinishedTimestamp: null,
          finalLeaderboard: [],
        }));

        this.sendJson(res, 201, { room: this.sanitizeRoom(room) });
        return;
      }

      if (method === 'POST' && pathname === '/api/mp/rooms/join') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Sign in or create a player profile first.' });
          return;
        }
        const body = await this.readJsonBody(req);
        const rawCode = String(body.code || '')
          .trim()
          .toUpperCase();

        if (!rawCode || rawCode.length !== 6) {
          this.sendJson(res, 400, {
            code: 'INVALID_CODE',
            error: 'Invalid invitation code. Enter a 6-character room code (e.g. AX7K9P).',
          });
          return;
        }

        const vehicleId = VALID_VEHICLES.has(String(body.vehicleId))
          ? String(body.vehicleId)
          : 'apex_86';

        type JoinError = { status: number; code: string; error: string } | null;

        const joinOutcome = await this.store.updateRoomAtomic<JoinError>(
          rawCode,
          (room) => {
            const now = Date.now();
            const { expired } = this.normalizeRoomLifecycle(room, now);
            if (expired) {
              return {
                save: false,
                deleteRoom: true,
                result: {
                  status: 410,
                  code: 'ROOM_EXPIRED',
                  error: 'This room has expired due to inactivity.',
                },
              };
            }

            const existingMember = room.members[player.playerId];
            if (!existingMember) {
              if (room.status === 'racing' || room.status === 'countdown') {
                return {
                  save: false,
                  result: {
                    status: 409,
                    code: 'RACE_ALREADY_STARTED',
                    error: 'Cannot join: the race in this room has already started.',
                  },
                };
              }

              const currentCount = Object.keys(room.members).length;
              if (currentCount >= room.settings.maxPlayers) {
                return {
                  save: false,
                  result: {
                    status: 409,
                    code: 'ROOM_FULL',
                    error: `Room "${rawCode}" is full (${currentCount}/${room.settings.maxPlayers} players).`,
                  },
                };
              }

              const hostMember = room.members[room.hostId];
              if (hostMember && hostMember.connectionStatus === 'disconnected') {
                return {
                  save: false,
                  result: {
                    status: 410,
                    code: 'ROOM_DISCONNECTED',
                    error: 'The host of this room has disconnected.',
                  },
                };
              }

              const usedSlots = new Set(Object.values(room.members).map((m) => m.gridSlot));
              let nextSlot = 0;
              while (usedSlots.has(nextSlot)) nextSlot++;

              room.members[player.playerId] = {
                playerId: player.playerId,
                displayName: player.displayName,
                username: player.username,
                avatarId: player.avatarId,
                vehicleId,
                customization: this.buildDefaultCustomization(body.customization),
                ready: false,
                isHost: false,
                gridSlot: nextSlot,
                connectionStatus: 'connected',
                joinedAt: now,
                lastHeartbeatAt: now,
                telemetry: null,
                bestLapTime: null,
                rewardClaimed: false,
              };
            } else {
              existingMember.connectionStatus = 'connected';
              existingMember.lastHeartbeatAt = now;
              existingMember.displayName = player.displayName;
              existingMember.avatarId = player.avatarId;
            }

            room.updatedAt = now;
            return { save: true, result: null };
          },
          this.roomIdleTtlSeconds
        );

        if (joinOutcome.result) {
          this.sendJson(res, joinOutcome.result.status, {
            code: joinOutcome.result.code,
            error: joinOutcome.result.error,
          });
          return;
        }

        if (!joinOutcome.room) {
          this.sendJson(res, 404, {
            code: 'INVALID_CODE',
            error: `Room "${rawCode}" was not found. Check the invitation code and try again.`,
          });
          return;
        }

        const sanitized = this.sanitizeRoom(joinOutcome.room);
        this.broadcastLocalSseEvent(joinOutcome.room.code, 'room:state', sanitized);
        this.sendJson(res, 200, { room: sanitized });
        return;
      }

      if (method === 'POST' && pathname === '/api/mp/rooms/quick-match') {
        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 401, { error: 'Not authenticated' });
          return;
        }
        const body = await this.readJsonBody(req);
        const vehicleId = VALID_VEHICLES.has(String(body.vehicleId))
          ? String(body.vehicleId)
          : 'apex_86';

        const activeCodes = await this.store.listActiveRoomCodes();
        for (const candidateCode of activeCodes) {
          const attemptJoin = await this.store.updateRoomAtomic<boolean>(
            candidateCode,
            (room) => {
              const now = Date.now();
              const { expired } = this.normalizeRoomLifecycle(room, now);
              if (expired) {
                return { save: false, deleteRoom: true, result: false };
              }
              if (room.status !== 'lobby') {
                return { save: false, result: false };
              }
              const hostMember = room.members[room.hostId];
              if (hostMember && hostMember.connectionStatus === 'disconnected') {
                return { save: false, result: false };
              }
              const alreadyIn = Boolean(room.members[player.playerId]);
              if (!alreadyIn && Object.keys(room.members).length >= room.settings.maxPlayers) {
                return { save: false, result: false };
              }

              if (!alreadyIn) {
                const usedSlots = new Set(Object.values(room.members).map((m) => m.gridSlot));
                let nextSlot = 0;
                while (usedSlots.has(nextSlot)) nextSlot++;
                room.members[player.playerId] = {
                  playerId: player.playerId,
                  displayName: player.displayName,
                  username: player.username,
                  avatarId: player.avatarId,
                  vehicleId,
                  customization: this.buildDefaultCustomization(body.customization),
                  ready: true,
                  isHost: false,
                  gridSlot: nextSlot,
                  connectionStatus: 'connected',
                  joinedAt: now,
                  lastHeartbeatAt: now,
                  telemetry: null,
                  bestLapTime: null,
                  rewardClaimed: false,
                };
              } else {
                room.members[player.playerId].connectionStatus = 'connected';
                room.members[player.playerId].lastHeartbeatAt = now;
              }
              room.updatedAt = now;
              return { save: true, result: true };
            },
            this.roomIdleTtlSeconds
          );

          if (attemptJoin.room && attemptJoin.result) {
            const sanitized = this.sanitizeRoom(attemptJoin.room);
            this.broadcastLocalSseEvent(attemptJoin.room.code, 'room:state', sanitized);
            this.sendJson(res, 200, { room: sanitized });
            return;
          }
        }

        // No open lobby available — create a new public quick-match room
        const now = Date.now();
        const newRoom = await this.allocateAndCreateRoom((code) => ({
          roomId: `room_${crypto.randomBytes(6).toString('hex')}`,
          code,
          hostId: player.playerId,
          status: 'lobby',
          settings: {
            trackId: 'neon_metropolis',
            gameMode: 'circuit_race',
            laps: 3,
            maxPlayers: 4,
            aiCount: 2,
            collisionsEnabled: true,
            aiDifficulty: 'pro',
            isPublicQuickMatch: true,
          },
          members: {
            [player.playerId]: {
              playerId: player.playerId,
              displayName: player.displayName,
              username: player.username,
              avatarId: player.avatarId,
              vehicleId,
              customization: this.buildDefaultCustomization(body.customization),
              ready: true,
              isHost: true,
              gridSlot: 0,
              connectionStatus: 'connected',
              joinedAt: now,
              lastHeartbeatAt: now,
              telemetry: null,
              bestLapTime: null,
              rewardClaimed: false,
            },
          },
          createdAt: now,
          updatedAt: now,
          raceStartTimestamp: null,
          raceFinishedTimestamp: null,
          finalLeaderboard: [],
        }));

        this.sendJson(res, 201, { room: this.sanitizeRoom(newRoom) });
        return;
      }

      // 7. ROOM-SPECIFIC ROUTES: /api/mp/rooms/:code/...
      const roomMatch = pathname.match(/^\/api\/mp\/rooms\/([A-Z0-9]{6})(?:\/([a-z-]+))?$/i);
      if (roomMatch) {
        const code = roomMatch[1].toUpperCase();
        const subAction = roomMatch[2] || '';

        const player = await this.authenticateRequest(req);
        if (!player) {
          this.sendJson(res, 403, {
            error: 'Not authorized: sign in to access this multiplayer room.',
          });
          return;
        }

        const existingRoom = await this.store.getRoom(code);
        if (!existingRoom) {
          this.sendJson(res, 404, { code: 'INVALID_CODE', error: 'Room not found.' });
          return;
        }

        const lifecycle = this.normalizeRoomLifecycle(existingRoom, Date.now());
        if (lifecycle.expired) {
          await this.store.deleteRoom(code);
          this.sendJson(res, 410, {
            code: 'ROOM_EXPIRED',
            error: 'This room has expired due to inactivity.',
          });
          return;
        }

        if (!existingRoom.members[player.playerId]) {
          this.sendJson(res, 403, {
            error: 'Not authorized: you are not a member of this multiplayer room.',
          });
          return;
        }

        // GET /api/mp/rooms/:code (fetch authoritative room state + heartbeat update)
        if (method === 'GET' && !subAction) {
          const heartbeatRes = await this.store.updateRoomAtomic(
            code,
            (room) => {
              const now = Date.now();
              const check = this.normalizeRoomLifecycle(room, now);
              if (check.expired) return { save: false, deleteRoom: true, result: undefined };
              const m = room.members[player.playerId];
              if (m) {
                const shouldPersistHeartbeat =
                  m.connectionStatus !== 'connected' || now - m.lastHeartbeatAt > 2500;
                m.lastHeartbeatAt = now;
                m.connectionStatus = 'connected';
                if (shouldPersistHeartbeat || check.changed) {
                  return { save: true, result: undefined };
                }
              }
              return { save: check.changed, result: undefined };
            },
            this.roomIdleTtlSeconds
          );
          if (!heartbeatRes.room) {
            this.sendJson(res, 410, {
              code: 'ROOM_EXPIRED',
              error: 'This room has expired due to inactivity.',
            });
            return;
          }
          this.sendJson(res, 200, { room: this.sanitizeRoom(heartbeatRes.room) });
          return;
        }

        // GET /api/mp/rooms/:code/stream (Server-Sent Events real-time stream)
        if (method === 'GET' && subAction === 'stream') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          res.write('retry: 1200\n');
          const initialSanitized = this.sanitizeRoom(existingRoom);
          res.write(`event: room:state\ndata: ${JSON.stringify(initialSanitized)}\n\n`);

          if (this.isServerlessRuntime) {
            // Serverless-safe short-lived SSE burst reading cross-instance updates from shared Redis
            // Ends cleanly well under Vercel's function execution timeout.
            let closed = false;
            req.on('close', () => {
              closed = true;
            });
            let lastUpdatedAt = existingRoom.updatedAt;
            let lastMemberCount = Object.keys(existingRoom.members).length;
            const startedAt = Date.now();
            while (!closed && Date.now() - startedAt < 7500) {
              await new Promise((resolve) => setTimeout(resolve, 650));
              if (closed) break;
              const latest = await this.store.getRoom(code);
              if (!latest) {
                res.write(
                  `event: room:state\ndata: ${JSON.stringify({
                    ...initialSanitized,
                    status: 'expired',
                  })}\n\n`
                );
                break;
              }
              const latestCount = Object.keys(latest.members).length;
              if (latest.updatedAt !== lastUpdatedAt || latestCount !== lastMemberCount) {
                lastUpdatedAt = latest.updatedAt;
                lastMemberCount = latestCount;
                res.write(`event: room:state\ndata: ${JSON.stringify(this.sanitizeRoom(latest))}\n\n`);
              } else {
                res.write(': keepalive\n\n');
              }
            }
            if (!closed) {
              res.end();
            }
            return;
          }

          let set = this.sseClientsByRoom.get(code);
          if (!set) {
            set = new Set();
            this.sseClientsByRoom.set(code, set);
          }
          set.add(res);

          req.on('close', () => {
            set?.delete(res);
          });
          return;
        }

        // POST /api/mp/rooms/:code/member (update ready status, vehicle, customization)
        if (method === 'POST' && subAction === 'member') {
          const body = await this.readJsonBody(req);
          const updated = await this.store.updateRoomAtomic(
            code,
            (room) => {
              const now = Date.now();
              const check = this.normalizeRoomLifecycle(room, now);
              if (check.expired) return { save: false, deleteRoom: true, result: undefined };
              const m = room.members[player.playerId];
              if (!m) return { save: false, result: undefined };

              if (typeof body.ready === 'boolean') {
                m.ready = body.ready;
              }
              if (typeof body.vehicleId === 'string' && VALID_VEHICLES.has(body.vehicleId)) {
                m.vehicleId = body.vehicleId;
              }
              if (body.customization && typeof body.customization === 'object') {
                m.customization = body.customization as Record<string, unknown>;
              }
              m.lastHeartbeatAt = now;
              m.connectionStatus = 'connected';
              room.updatedAt = now;
              return { save: true, result: undefined };
            },
            this.roomIdleTtlSeconds
          );

          if (!updated.room) {
            this.sendJson(res, 404, { code: 'INVALID_CODE', error: 'Room not found.' });
            return;
          }

          const sanitized = this.sanitizeRoom(updated.room);
          this.broadcastLocalSseEvent(code, 'room:state', sanitized);
          this.sendJson(res, 200, { room: sanitized });
          return;
        }

        // POST /api/mp/rooms/:code/settings (Host-only room configuration)
        if (method === 'POST' && subAction === 'settings') {
          const body = await this.readJsonBody(req);
          const updated = await this.store.updateRoomAtomic<string | null>(
            code,
            (room) => {
              const now = Date.now();
              const check = this.normalizeRoomLifecycle(room, now);
              if (check.expired) return { save: false, deleteRoom: true, result: 'EXPIRED' };
              if (room.hostId !== player.playerId) {
                return { save: false, result: 'FORBIDDEN' };
              }

              if (typeof body.trackId === 'string' && VALID_TRACK_IDS.has(body.trackId)) {
                room.settings.trackId = body.trackId;
              }
              if (typeof body.gameMode === 'string' && VALID_GAME_MODES.has(body.gameMode)) {
                room.settings.gameMode = body.gameMode;
              }
              if (body.laps !== undefined) {
                room.settings.laps = Math.max(1, Math.min(8, Number(body.laps) || 3));
              }
              if (body.maxPlayers !== undefined) {
                room.settings.maxPlayers = Math.max(2, Math.min(6, Number(body.maxPlayers) || 4));
              }
              if (body.aiCount !== undefined) {
                room.settings.aiCount = Math.max(0, Math.min(3, Number(body.aiCount)));
              }
              if (typeof body.collisionsEnabled === 'boolean') {
                room.settings.collisionsEnabled = body.collisionsEnabled;
              }
              if (
                body.aiDifficulty === 'rookie' ||
                body.aiDifficulty === 'pro' ||
                body.aiDifficulty === 'elite'
              ) {
                room.settings.aiDifficulty = body.aiDifficulty;
              }

              const m = room.members[player.playerId];
              if (m) {
                m.lastHeartbeatAt = now;
                m.connectionStatus = 'connected';
              }
              room.updatedAt = now;
              return { save: true, result: null };
            },
            this.roomIdleTtlSeconds
          );

          if (updated.result === 'FORBIDDEN') {
            this.sendJson(res, 403, { error: 'Only the room host can modify race settings.' });
            return;
          }
          if (!updated.room || updated.result === 'EXPIRED') {
            this.sendJson(res, 410, { code: 'ROOM_EXPIRED', error: 'Room has expired.' });
            return;
          }

          const sanitized = this.sanitizeRoom(updated.room);
          this.broadcastLocalSseEvent(code, 'room:state', sanitized);
          this.sendJson(res, 200, { room: sanitized });
          return;
        }

        // POST /api/mp/rooms/:code/start (Host starts synchronized countdown)
        if (method === 'POST' && subAction === 'start') {
          type StartError = { status: number; error: string } | null;
          const started = await this.store.updateRoomAtomic<StartError>(
            code,
            (room) => {
              const now = Date.now();
              const check = this.normalizeRoomLifecycle(room, now);
              if (check.expired) {
                return {
                  save: false,
                  deleteRoom: true,
                  result: { status: 410, error: 'Room has expired.' },
                };
              }
              if (room.hostId !== player.playerId) {
                return {
                  save: false,
                  result: { status: 403, error: 'Only the room host can start the race.' },
                };
              }
              const connectedMembers = Object.values(room.members).filter(
                (m) => m.connectionStatus !== 'disconnected'
              );
              const unready = connectedMembers.find((m) => !m.ready && m.playerId !== room.hostId);
              if (unready) {
                return {
                  save: false,
                  result: {
                    status: 400,
                    error: `Waiting for ${unready.displayName} to mark Ready before starting.`,
                  },
                };
              }
              if (connectedMembers.length < 2 && room.settings.aiCount === 0) {
                return {
                  save: false,
                  result: {
                    status: 400,
                    error: 'At least 2 racers (or AI opponents enabled) are required to start.',
                  },
                };
              }

              room.status = 'countdown';
              room.raceStartTimestamp = now + 3200;
              room.raceFinishedTimestamp = null;
              room.finalLeaderboard = [];
              for (const m of Object.values(room.members)) {
                m.telemetry = null;
                m.bestLapTime = null;
                m.rewardClaimed = false;
              }
              room.updatedAt = now;
              return { save: true, result: null };
            },
            this.roomIdleTtlSeconds
          );

          if (started.result) {
            this.sendJson(res, started.result.status, { error: started.result.error });
            return;
          }
          if (!started.room) {
            this.sendJson(res, 404, { code: 'INVALID_CODE', error: 'Room not found.' });
            return;
          }

          await this.store.clearRoomTelemetry(code);
          const sanitized = this.sanitizeRoom(started.room);
          this.broadcastLocalSseEvent(code, 'room:state', sanitized);
          this.sendJson(res, 200, { room: sanitized });
          return;
        }

        // POST /api/mp/rooms/:code/reset-lobby (Host returns room from finished -> lobby)
        if (method === 'POST' && subAction === 'reset-lobby') {
          const reset = await this.store.updateRoomAtomic<boolean>(
            code,
            (room) => {
              if (room.hostId !== player.playerId) {
                return { save: false, result: false };
              }
              const now = Date.now();
              room.status = 'lobby';
              room.raceStartTimestamp = null;
              room.raceFinishedTimestamp = null;
              room.finalLeaderboard = [];
              for (const m of Object.values(room.members)) {
                m.telemetry = null;
                m.bestLapTime = null;
                m.rewardClaimed = false;
              }
              room.updatedAt = now;
              return { save: true, result: true };
            },
            this.roomIdleTtlSeconds
          );

          if (!reset.room) {
            this.sendJson(res, 404, { code: 'INVALID_CODE', error: 'Room not found.' });
            return;
          }
          if (!reset.result) {
            this.sendJson(res, 403, { error: 'Only the room host can return the room to lobby.' });
            return;
          }

          await this.store.clearRoomTelemetry(code);
          const sanitized = this.sanitizeRoom(reset.room);
          this.broadcastLocalSseEvent(code, 'room:state', sanitized);
          this.sendJson(res, 200, { room: sanitized });
          return;
        }

        // POST /api/mp/rooms/:code/sync (Contention-free per-racer telemetry update)
        if (method === 'POST' && subAction === 'sync') {
          const body = await this.readJsonBody(req);
          const seq = Number(body.sequence) || 0;
          const now = Date.now();

          const telemetryPacket: RoomPlayerRealtimeState = {
            x: Number(body.x) || 0,
            y: Number(body.y) || 0,
            heading: Number(body.heading) || 0,
            vx: Number(body.vx) || 0,
            vy: Number(body.vy) || 0,
            speed: Number(body.speed) || 0,
            steerAngle: Number(body.steerAngle) || 0,
            isDrifting: Boolean(body.isDrifting),
            driftAngle: Number(body.driftAngle) || 0,
            driftScore: Math.max(0, Number(body.driftScore) || 0),
            lap: Math.max(1, Number(body.lap) || 1),
            checkpointIndex: Math.max(0, Number(body.checkpointIndex) || 0),
            totalProgress: Number(body.totalProgress) || 0,
            finished: Boolean(body.finished),
            finishTime:
              body.finishTime !== null && body.finishTime !== undefined
                ? Number(body.finishTime)
                : null,
            eliminated: Boolean(body.eliminated),
            sequence: seq,
            updatedAt: now,
          };

          const { telemetryByPlayer } = await this.store.updateMemberTelemetryAtomic(
            code,
            player.playerId,
            telemetryPacket,
            this.roomIdleTtlSeconds
          );

          let activeRoom = existingRoom;
          if (
            activeRoom.status === 'countdown' &&
            activeRoom.raceStartTimestamp !== null &&
            now >= activeRoom.raceStartTimestamp
          ) {
            const transitioned = await this.store.updateRoomAtomic(
              code,
              (room) => {
                if (
                  room.status === 'countdown' &&
                  room.raceStartTimestamp !== null &&
                  Date.now() >= room.raceStartTimestamp
                ) {
                  room.status = 'racing';
                  room.updatedAt = Date.now();
                  return { save: true, result: undefined };
                }
                return { save: false, result: undefined };
              },
              this.roomIdleTtlSeconds
            );
            if (transitioned.room) {
              activeRoom = transitioned.room;
            }
          }

          const remoteSnapshots = Object.values(activeRoom.members).map((m) => {
            const latestTelemetry = telemetryByPlayer[m.playerId] ?? m.telemetry;
            const lastSeen = Math.max(m.lastHeartbeatAt, latestTelemetry?.updatedAt ?? 0);
            const elapsed = now - lastSeen;
            const connStatus: RoomMember['connectionStatus'] =
              elapsed > 15000 ? 'disconnected' : elapsed > 5500 ? 'reconnecting' : 'connected';
            return {
              playerId: m.playerId,
              displayName: m.displayName,
              vehicleId: m.vehicleId,
              customization: m.customization,
              gridSlot: m.gridSlot,
              connectionStatus: connStatus,
              telemetry: latestTelemetry,
            };
          });

          this.broadcastLocalSseEvent(code, 'room:telemetry', {
            code: activeRoom.code,
            status: activeRoom.status,
            serverNow: now,
            racers: remoteSnapshots,
          });

          this.sendJson(res, 200, {
            status: activeRoom.status,
            serverNow: now,
            raceStartTimestamp: activeRoom.raceStartTimestamp,
            racers: remoteSnapshots,
            finalLeaderboard: activeRoom.finalLeaderboard,
          });
          return;
        }

        // POST /api/mp/rooms/:code/finish (Atomic leaderboard update & strictly-once reward claim)
        if (method === 'POST' && subAction === 'finish') {
          const body = await this.readJsonBody(req);
          const finishTime = Math.max(5, Number(body.finishTime) || 45);
          const bestLapTime =
            body.bestLapTime !== null && body.bestLapTime !== undefined
              ? Math.max(3, Number(body.bestLapTime))
              : null;
          const driftScore = Math.max(0, Math.min(250000, Math.round(Number(body.driftScore) || 0)));
          const distanceDriven = Math.max(
            200,
            Math.min(100000, Math.round(Number(body.distanceMeters) || 3800))
          );

          // Persist finished state into per-member telemetry hash first
          const now = Date.now();
          const currentTelemetry = existingRoom.members[player.playerId]?.telemetry;
          await this.store.updateMemberTelemetryAtomic(
            code,
            player.playerId,
            {
              x: currentTelemetry?.x ?? 0,
              y: currentTelemetry?.y ?? 0,
              heading: currentTelemetry?.heading ?? 0,
              vx: 0,
              vy: 0,
              speed: 0,
              steerAngle: 0,
              isDrifting: false,
              driftAngle: 0,
              driftScore,
              lap: existingRoom.settings.laps,
              checkpointIndex: 0,
              totalProgress: existingRoom.settings.laps + 0.99,
              finished: true,
              finishTime,
              eliminated: false,
              sequence: Math.max((currentTelemetry?.sequence ?? 0) + 1, 999999),
              updatedAt: now,
            },
            this.roomIdleTtlSeconds
          );

          type FinishOutcome =
            | { ok: false; status: number; error: string }
            | { ok: true; playerResult: RoomFinalResultEntry; claimKey: string };

          const finishRes = await this.store.updateRoomAtomic<FinishOutcome>(
            code,
            (room) => {
              const stepNow = Date.now();
              this.normalizeRoomLifecycle(room, stepNow);
              if (
                room.status !== 'racing' &&
                room.status !== 'finished' &&
                room.status !== 'countdown'
              ) {
                return {
                  save: false,
                  result: { ok: false, status: 400, error: 'Race is not active.' },
                };
              }

              const m = room.members[player.playerId];
              if (!m) {
                return {
                  save: false,
                  result: { ok: false, status: 403, error: 'Not a member of this room.' },
                };
              }

              m.lastHeartbeatAt = stepNow;
              m.connectionStatus = 'connected';
              if (bestLapTime !== null) {
                m.bestLapTime = bestLapTime;
              }
              if (m.telemetry) {
                m.telemetry.finished = true;
                m.telemetry.finishTime = finishTime;
                m.telemetry.driftScore = driftScore;
              } else {
                m.telemetry = {
                  x: 0,
                  y: 0,
                  heading: 0,
                  vx: 0,
                  vy: 0,
                  speed: 0,
                  steerAngle: 0,
                  isDrifting: false,
                  driftAngle: 0,
                  driftScore,
                  lap: room.settings.laps,
                  checkpointIndex: 0,
                  totalProgress: room.settings.laps + 0.99,
                  finished: true,
                  finishTime,
                  eliminated: false,
                  sequence: 999999,
                  updatedAt: stepNow,
                };
              }

              // Recompute authoritative room leaderboard across all human members
              const humanEntries = Object.values(room.members)
                .map((memberEntry) => ({
                  member: memberEntry,
                  finished: Boolean(memberEntry.telemetry?.finished),
                  finishTime: memberEntry.telemetry?.finishTime ?? null,
                  progress: memberEntry.telemetry?.totalProgress ?? 0,
                  driftScore: memberEntry.telemetry?.driftScore ?? 0,
                }))
                .sort((a, b) => {
                  if (room.settings.gameMode === 'drift_challenge') {
                    return b.driftScore - a.driftScore;
                  }
                  if (a.finished && b.finished) {
                    return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
                  }
                  if (a.finished) return -1;
                  if (b.finished) return 1;
                  return b.progress - a.progress;
                });

              const rewardTable = [1200, 900, 700, 500, 400, 350];
              const xpTable = [600, 450, 350, 250, 200, 150];

              room.finalLeaderboard = humanEntries.map((entry, idx) => {
                const position = idx + 1;
                const earnedCredits =
                  rewardTable[Math.min(idx, rewardTable.length - 1)] +
                  Math.round(entry.driftScore * 0.05);
                const earnedXp = xpTable[Math.min(idx, xpTable.length - 1)];
                return {
                  playerId: entry.member.playerId,
                  displayName: entry.member.displayName,
                  username: entry.member.username,
                  avatarId: entry.member.avatarId,
                  vehicleId: entry.member.vehicleId,
                  position,
                  finishTime: entry.finishTime,
                  bestLapTime: entry.member.bestLapTime ?? entry.finishTime,
                  totalLaps: room.settings.laps,
                  driftScore: entry.driftScore,
                  earnedCredits,
                  earnedXp,
                };
              });

              const playerResult =
                room.finalLeaderboard.find((r) => r.playerId === player.playerId) ||
                room.finalLeaderboard[0];

              m.rewardClaimed = true;

              const allConnectedFinished = Object.values(room.members)
                .filter((mem) => mem.connectionStatus === 'connected')
                .every((mem) => mem.telemetry?.finished);
              if (allConnectedFinished) {
                room.status = 'finished';
                room.raceFinishedTimestamp = stepNow;
              }

              room.updatedAt = stepNow;
              const claimKey = `${room.roomId}:${room.raceStartTimestamp ?? 0}:${player.playerId}`;
              return { save: true, result: { ok: true, playerResult, claimKey } };
            },
            ROOM_FINISHED_TTL_SECONDS
          );

          if (!finishRes.room || !finishRes.result) {
            this.sendJson(res, 404, { code: 'INVALID_CODE', error: 'Room not found.' });
            return;
          }
          if (!finishRes.result.ok) {
            this.sendJson(res, finishRes.result.status, { error: finishRes.result.error });
            return;
          }

          const { playerResult, claimKey } = finishRes.result;

          // Atomic strictly-once reward claim across all serverless instances (SET NX EX)
          const claimedNow = await this.store.claimRaceRewardOnce(
            claimKey,
            REWARD_CLAIM_TTL_SECONDS
          );

          let latestPlayer: ServerPlayerRecord = player;
          if (claimedNow && playerResult) {
            const updatedPlayerRes = await this.store.updatePlayerAtomic(player.playerId, (p) => {
              p.stats.totalRaces += 1;
              p.stats.multiplayerRaces += 1;
              if (playerResult.position === 1) {
                p.stats.wins += 1;
                p.stats.multiplayerWins += 1;
              }
              if (playerResult.position <= 3) {
                p.stats.podiums += 1;
              }
              p.stats.totalDistanceMeters += distanceDriven;
              p.stats.credits += playerResult.earnedCredits;
              p.stats.xp += playerResult.earnedXp;

              const tid = finishRes.room!.settings.trackId;
              if (
                bestLapTime !== null &&
                (!p.stats.bestLapTimes[tid] || bestLapTime < p.stats.bestLapTimes[tid])
              ) {
                p.stats.bestLapTimes[tid] = bestLapTime;
              }
              if (
                !p.stats.bestDriftScores[tid] ||
                driftScore > p.stats.bestDriftScores[tid]
              ) {
                p.stats.bestDriftScores[tid] = driftScore;
              }
              p.lastSeenAt = Date.now();
              return { save: true, result: undefined };
            });
            if (updatedPlayerRes.player) {
              latestPlayer = updatedPlayerRes.player;
            }
          } else {
            const refreshed = await this.store.getPlayer(player.playerId);
            if (refreshed) latestPlayer = refreshed;
          }

          const sanitized = this.sanitizeRoom(finishRes.room);
          this.broadcastLocalSseEvent(code, 'room:state', sanitized);
          this.sendJson(res, 200, {
            room: sanitized,
            playerResult,
            player: this.sanitizePublicPlayer(latestPlayer),
          });
          return;
        }

        // POST /api/mp/rooms/:code/leave
        if (method === 'POST' && subAction === 'leave') {
          const leftRes = await this.store.updateRoomAtomic(
            code,
            (room) => {
              delete room.members[player.playerId];
              const remaining = Object.values(room.members);
              if (remaining.length === 0) {
                return { save: false, deleteRoom: true, result: undefined };
              }
              if (room.hostId === player.playerId) {
                remaining[0].isHost = true;
                room.hostId = remaining[0].playerId;
              }
              room.updatedAt = Date.now();
              return { save: true, result: undefined };
            },
            this.roomIdleTtlSeconds
          );

          if (!leftRes.room) {
            this.sseClientsByRoom.delete(code);
          } else {
            this.broadcastLocalSseEvent(code, 'room:state', this.sanitizeRoom(leftRes.room));
          }
          this.sendJson(res, 200, { ok: true });
          return;
        }
      }

      this.sendJson(res, 404, {
        code: 'ENDPOINT_NOT_FOUND',
        status: 404,
        error: 'Multiplayer endpoint not found.',
      });
    } catch (err) {
      const storeErr = err as StoreConflictError & { status?: number };
      if (storeErr?.code === 'RATE_LIMITED') {
        const retrySec = storeErr.retryAfterSeconds ?? 3;
        res.setHeader('Retry-After', String(retrySec));
        this.sendJson(res, 429, {
          code: 'RATE_LIMITED',
          status: 429,
          retryAfterSeconds: retrySec,
          error: storeErr.message,
        });
        return;
      }
      if (storeErr?.code === 'STORAGE_UNCONFIGURED') {
        this.sendJson(res, 503, {
          code: 'SHARED_STORAGE_UNCONFIGURED',
          error: storeErr.message,
        });
        return;
      }
      if (storeErr?.code === 'CONFLICT') {
        this.sendJson(res, 409, {
          code: 'CONFLICT',
          error: 'Room state changed concurrently. Please retry.',
        });
        return;
      }
      if (typeof storeErr?.status === 'number') {
        this.sendJson(res, storeErr.status, {
          code: storeErr.code,
          error: storeErr.message,
        });
        return;
      }
      this.sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Internal server error',
      });
    }
  }
}
