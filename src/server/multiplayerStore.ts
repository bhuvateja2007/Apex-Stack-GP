import fs from 'node:fs';
import path from 'node:path';
import type {
  RoomPlayerRealtimeState,
  ServerPlayerRecord,
  ServerRoom,
} from './multiplayerBackend';

export type StorageBackendKind = 'upstash-redis' | 'local-dev' | 'unconfigured';

export interface StorageStatus {
  backend: StorageBackendKind;
  shared: boolean;
  ready: boolean;
  reason?: string;
}

export interface StoreConflictError extends Error {
  code: 'CONFLICT' | 'STORAGE_UNCONFIGURED' | 'STORAGE_ERROR' | 'RATE_LIMITED';
  retryAfterSeconds?: number;
}

export function createStoreError(
  message: string,
  code: StoreConflictError['code'],
  retryAfterSeconds?: number
): StoreConflictError {
  const err = new Error(message) as StoreConflictError;
  err.code = code;
  if (typeof retryAfterSeconds === 'number') {
    err.retryAfterSeconds = retryAfterSeconds;
  }
  return err;
}

export interface MultiplayerStore {
  getStatus(): StorageStatus;

  // Player persistence & atomic username reservation
  getPlayer(playerId: string): Promise<ServerPlayerRecord | null>;
  getPlayerByUsername(username: string): Promise<ServerPlayerRecord | null>;
  createPlayerAtomic(player: ServerPlayerRecord): Promise<{ ok: true } | { ok: false; reason: 'USERNAME_TAKEN' }>;
  updatePlayerAtomic<TResult = void>(
    playerId: string,
    mutator: (player: ServerPlayerRecord) => {
      save: boolean;
      newUsername?: string;
      result: TResult;
    }
  ): Promise<{ player: ServerPlayerRecord | null; result?: TResult; conflictUsername?: boolean }>;
  searchPlayers(query: string, excludePlayerId: string, limit: number): Promise<ServerPlayerRecord[]>;
  countPlayers(): Promise<number>;

  // Room persistence with atomic CAS & TTL expiration
  createRoomAtomic(room: ServerRoom, ttlSeconds: number): Promise<boolean>;
  getRoom(code: string): Promise<ServerRoom | null>;
  updateRoomAtomic<TResult = void>(
    code: string,
    mutator: (room: ServerRoom) => {
      save: boolean;
      deleteRoom?: boolean;
      result: TResult;
    },
    ttlSeconds: number
  ): Promise<{ room: ServerRoom | null; result?: TResult }>;
  deleteRoom(code: string): Promise<void>;
  listActiveRoomCodes(): Promise<string[]>;
  countActiveRooms(): Promise<number>;

  // High-frequency per-member telemetry (contention-free per playerId)
  updateMemberTelemetryAtomic(
    code: string,
    playerId: string,
    telemetry: RoomPlayerRealtimeState,
    ttlSeconds: number
  ): Promise<{ updated: boolean; telemetryByPlayer: Record<string, RoomPlayerRealtimeState> }>;
  getRoomTelemetry(code: string): Promise<Record<string, RoomPlayerRealtimeState>>;
  clearRoomTelemetry(code: string): Promise<void>;

  // Strictly-once race reward claim guard
  claimRaceRewardOnce(claimKey: string, ttlSeconds: number): Promise<boolean>;
}

const KEY_PREFIX = 'apexstackgp:mp:v1';

const keys = {
  player: (playerId: string) => `${KEY_PREFIX}:player:${playerId}`,
  username: (username: string) => `${KEY_PREFIX}:username:${username.toLowerCase()}`,
  playerIds: () => `${KEY_PREFIX}:players:ids`,
  room: (code: string) => `${KEY_PREFIX}:room:${code.toUpperCase()}`,
  roomTelemetry: (code: string) => `${KEY_PREFIX}:room:${code.toUpperCase()}:telemetry`,
  activeRooms: () => `${KEY_PREFIX}:rooms:active`,
  rewardClaim: (claimKey: string) => `${KEY_PREFIX}:claim:${claimKey}`,
};

/**
 * Atomic compare-and-swap Lua script operating on a Redis Hash storing:
 *   v -> monotonically increasing integer version string
 *   d -> serialized JSON payload
 *
 * Returns:
 *   [1, nextVersion] on success
 *   [0, currentVersion, currentData] on version mismatch (caller retries with fresh state)
 */
const LUA_CAS_HSET = `
local curVer = redis.call('HGET', KEYS[1], 'v')
local expected = ARGV[1]
if (not curVer and expected ~= '0') or (curVer and curVer ~= expected) then
  return {0, curVer or '0', redis.call('HGET', KEYS[1], 'd') or ''}
end
local nextVer = tostring((tonumber(curVer or '0') or 0) + 1)
redis.call('HSET', KEYS[1], 'v', nextVer, 'd', ARGV[2])
local ttl = tonumber(ARGV[3])
if ttl and ttl > 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
return {1, nextVer}
`;

/**
 * Atomic create-only Lua script for versioned Hash keys (succeeds iff key does not exist).
 */
const LUA_CREATE_ROOM_IF_ABSENT = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return 0
end
redis.call('HSET', KEYS[1], 'v', '1', 'd', ARGV[1])
local ttl = tonumber(ARGV[2])
if ttl and ttl > 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
redis.call('SADD', KEYS[2], ARGV[3])
return 1
`;

/**
 * Atomic per-member telemetry update with monotonic sequence check + TTL refresh + snapshot read.
 * Each racer writes exclusively to their own hash field (playerId), so concurrent racers never conflict.
 */
const LUA_UPDATE_TELEMETRY = `
local existing = redis.call('HGET', KEYS[1], ARGV[1])
local newSeq = tonumber(ARGV[2]) or 0
local updated = 0
if existing then
  local sep = string.find(existing, '|', 1, true)
  local curSeq = sep and tonumber(string.sub(existing, 1, sep - 1)) or -1
  if newSeq >= curSeq then
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[2] .. '|' .. ARGV[3])
    updated = 1
  end
else
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2] .. '|' .. ARGV[3])
  updated = 1
end
local ttl = tonumber(ARGV[4])
if ttl and ttl > 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
  if KEYS[2] and KEYS[2] ~= '' and redis.call('EXISTS', KEYS[2]) == 1 then
    redis.call('EXPIRE', KEYS[2], ttl)
  end
end
local all = redis.call('HGETALL', KEYS[1])
return {updated, all}
`;

function parseHashPairs(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      out[String(raw[i])] = String(raw[i + 1]);
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v !== null && v !== undefined) {
        out[k] = String(v);
      }
    }
  }
  return out;
}

function parseTelemetryMap(rawPairs: Record<string, string>): Record<string, RoomPlayerRealtimeState> {
  const result: Record<string, RoomPlayerRealtimeState> = {};
  for (const [playerId, encoded] of Object.entries(rawPairs)) {
    const sep = encoded.indexOf('|');
    const jsonStr = sep >= 0 ? encoded.slice(sep + 1) : encoded;
    try {
      result[playerId] = JSON.parse(jsonStr) as RoomPlayerRealtimeState;
    } catch {
      // Ignore malformed entry
    }
  }
  return result;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mergeRoomWithTelemetry(
  room: ServerRoom,
  telemetryByPlayer: Record<string, RoomPlayerRealtimeState>
): ServerRoom {
  for (const [pid, member] of Object.entries(room.members)) {
    const live = telemetryByPlayer[pid];
    if (live) {
      if (!member.telemetry || live.sequence >= member.telemetry.sequence) {
        member.telemetry = live;
      }
      if (live.updatedAt > member.lastHeartbeatAt) {
        member.lastHeartbeatAt = live.updatedAt;
      }
    }
  }
  return room;
}

export interface UpstashRedisConfig {
  url: string;
  token: string;
}

function normalizeRedisEnvValue(raw: string): string {
  let val = raw.trim();
  const prefixMatch = val.match(
    /^(?:UPSTASH_REDIS_REST_URL|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_URL|KV_REST_API_TOKEN)\s*=\s*(.*)$/i
  );
  if (prefixMatch) {
    val = prefixMatch[1].trim();
  }
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function resolveUpstashRedisConfig(): UpstashRedisConfig | null {
  const url = normalizeRedisEnvValue(
    process.env.UPSTASH_REDIS_REST_URL ||
      process.env.KV_REST_API_URL ||
      ''
  ).replace(/\/+$/, '');
  const token = normalizeRedisEnvValue(
    process.env.UPSTASH_REDIS_REST_TOKEN ||
      process.env.KV_REST_API_TOKEN ||
      ''
  );
  if (!url || !token) return null;
  return { url, token };
}

/**
 * Shared persistent Redis-compatible store speaking the Upstash Redis / Vercel KV REST API.
 * Safe across concurrent Vercel Serverless Function instances and cold starts.
 */
export class UpstashRedisMultiplayerStore implements MultiplayerStore {
  private readonly url: string;
  private readonly token: string;

  constructor(config: UpstashRedisConfig) {
    this.url = config.url.replace(/\/+$/, '');
    this.token = config.token;
  }

  public getStatus(): StorageStatus {
    return {
      backend: 'upstash-redis',
      shared: true,
      ready: true,
    };
  }

  private async command<T = unknown>(args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args.map((a) => String(a))),
      signal: AbortSignal.timeout(6000),
    });

    const data = (await res.json().catch(() => null)) as
      | { result?: T; error?: string }
      | null;

    if (!res.ok || !data || data.error) {
      const errText = data?.error || `Shared Redis request failed (${res.status})`;
      const isRateLimited =
        res.status === 429 || /rate\s*limit|max\s+daily\s+request\s+limit/i.test(errText);
      if (isRateLimited) {
        const retryHeader = Number(res.headers.get('Retry-After'));
        const retrySec =
          Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(60, Math.round(retryHeader)) : 3;
        throw createStoreError(
          'Multiplayer storage rate limit reached. Please wait a few seconds and try again.',
          'RATE_LIMITED',
          retrySec
        );
      }
      throw createStoreError(errText, 'STORAGE_ERROR');
    }
    return data.result as T;
  }

  private async readVersioned<T>(key: string): Promise<{ version: string; data: T } | null> {
    const raw = await this.command<unknown>(['HGETALL', key]);
    const pairs = parseHashPairs(raw);
    if (!pairs.v || !pairs.d) return null;
    try {
      return { version: pairs.v, data: JSON.parse(pairs.d) as T };
    } catch {
      return null;
    }
  }

  public async getPlayer(playerId: string): Promise<ServerPlayerRecord | null> {
    const record = await this.readVersioned<ServerPlayerRecord>(keys.player(playerId));
    return record ? record.data : null;
  }

  public async getPlayerByUsername(username: string): Promise<ServerPlayerRecord | null> {
    const normalized = username.trim().toLowerCase();
    if (!normalized) return null;
    const playerId = await this.command<string | null>(['GET', keys.username(normalized)]);
    if (!playerId) return null;
    return this.getPlayer(playerId);
  }

  public async createPlayerAtomic(
    player: ServerPlayerRecord
  ): Promise<{ ok: true } | { ok: false; reason: 'USERNAME_TAKEN' }> {
    const unameKey = keys.username(player.username);
    const reserved = await this.command<string | null>([
      'SET',
      unameKey,
      player.playerId,
      'NX',
    ]);
    if (reserved !== 'OK') {
      return { ok: false, reason: 'USERNAME_TAKEN' };
    }

    try {
      const casRes = await this.command<[number, string]>([
        'EVAL',
        LUA_CAS_HSET,
        1,
        keys.player(player.playerId),
        '0',
        JSON.stringify(player),
        '0',
      ]);
      if (!Array.isArray(casRes) || Number(casRes[0]) !== 1) {
        await this.command(['DEL', unameKey]).catch(() => {});
        throw createStoreError('Failed to persist new player record.', 'STORAGE_ERROR');
      }
      await this.command(['SADD', keys.playerIds(), player.playerId]);
      return { ok: true };
    } catch (err) {
      await this.command(['DEL', unameKey]).catch(() => {});
      throw err;
    }
  }

  public async updatePlayerAtomic<TResult = void>(
    playerId: string,
    mutator: (player: ServerPlayerRecord) => {
      save: boolean;
      newUsername?: string;
      result: TResult;
    }
  ): Promise<{ player: ServerPlayerRecord | null; result?: TResult; conflictUsername?: boolean }> {
    const playerKey = keys.player(playerId);
    let current = await this.readVersioned<ServerPlayerRecord>(playerKey);

    for (let attempt = 0; attempt < 10; attempt++) {
      if (!current) {
        return { player: null };
      }

      const working = cloneJson(current.data);
      const oldUsername = working.username.toLowerCase();
      const outcome = mutator(working);

      if (!outcome.save) {
        return { player: working, result: outcome.result };
      }

      let reservedNewUsernameKey: string | null = null;
      const targetUsername = outcome.newUsername?.trim().toLowerCase();
      if (targetUsername && targetUsername !== oldUsername) {
        const nextUnameKey = keys.username(targetUsername);
        const reserved = await this.command<string | null>([
          'SET',
          nextUnameKey,
          playerId,
          'NX',
        ]);
        if (reserved !== 'OK') {
          return { player: current.data, conflictUsername: true };
        }
        reservedNewUsernameKey = nextUnameKey;
        working.username = targetUsername;
      }

      const casRes = await this.command<[number, string, string?]>([
        'EVAL',
        LUA_CAS_HSET,
        1,
        playerKey,
        current.version,
        JSON.stringify(working),
        '0',
      ]);

      if (Array.isArray(casRes) && Number(casRes[0]) === 1) {
        if (reservedNewUsernameKey) {
          await this.command(['DEL', keys.username(oldUsername)]).catch(() => {});
        }
        return { player: working, result: outcome.result };
      }

      // CAS conflict: release any newly reserved username before retrying
      if (reservedNewUsernameKey) {
        await this.command(['DEL', reservedNewUsernameKey]).catch(() => {});
      }

      const freshVer = Array.isArray(casRes) ? String(casRes[1] || '0') : '0';
      const freshJson = Array.isArray(casRes) ? String(casRes[2] || '') : '';
      if (!freshJson || freshVer === '0') {
        return { player: null };
      }
      current = { version: freshVer, data: JSON.parse(freshJson) as ServerPlayerRecord };
    }

    throw createStoreError('Concurrent player update contention limit exceeded.', 'CONFLICT');
  }

  public async searchPlayers(
    query: string,
    excludePlayerId: string,
    limit: number
  ): Promise<ServerPlayerRecord[]> {
    const q = query.trim().toLowerCase();
    const ids = (await this.command<string[]>(['SMEMBERS', keys.playerIds()])) || [];
    const results: ServerPlayerRecord[] = [];
    for (const pid of ids) {
      if (pid === excludePlayerId) continue;
      const rec = await this.getPlayer(pid);
      if (!rec) continue;
      if (
        q.length === 0 ||
        rec.username.toLowerCase().includes(q) ||
        rec.displayName.toLowerCase().includes(q)
      ) {
        results.push(rec);
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  public async countPlayers(): Promise<number> {
    const count = await this.command<number>(['SCARD', keys.playerIds()]);
    return Number(count) || 0;
  }

  public async createRoomAtomic(room: ServerRoom, ttlSeconds: number): Promise<boolean> {
    const created = await this.command<number>([
      'EVAL',
      LUA_CREATE_ROOM_IF_ABSENT,
      2,
      keys.room(room.code),
      keys.activeRooms(),
      JSON.stringify(room),
      String(Math.max(1, Math.round(ttlSeconds))),
      room.code.toUpperCase(),
    ]);
    return Number(created) === 1;
  }

  public async getRoom(code: string): Promise<ServerRoom | null> {
    const normalized = code.toUpperCase();
    const rec = await this.readVersioned<ServerRoom>(keys.room(normalized));
    if (!rec) return null;
    const telemetryByPlayer = await this.getRoomTelemetry(normalized);
    return mergeRoomWithTelemetry(rec.data, telemetryByPlayer);
  }

  public async updateRoomAtomic<TResult = void>(
    code: string,
    mutator: (room: ServerRoom) => {
      save: boolean;
      deleteRoom?: boolean;
      result: TResult;
    },
    ttlSeconds: number
  ): Promise<{ room: ServerRoom | null; result?: TResult }> {
    const normalized = code.toUpperCase();
    const roomKey = keys.room(normalized);
    let current = await this.readVersioned<ServerRoom>(roomKey);

    for (let attempt = 0; attempt < 12; attempt++) {
      if (!current) {
        return { room: null };
      }

      const telemetryByPlayer = await this.getRoomTelemetry(normalized);
      const working = mergeRoomWithTelemetry(cloneJson(current.data), telemetryByPlayer);
      const outcome = mutator(working);

      if (outcome.deleteRoom) {
        await this.deleteRoom(normalized);
        return { room: null, result: outcome.result };
      }

      if (!outcome.save) {
        return { room: working, result: outcome.result };
      }

      const casRes = await this.command<[number, string, string?]>([
        'EVAL',
        LUA_CAS_HSET,
        1,
        roomKey,
        current.version,
        JSON.stringify(working),
        String(Math.max(1, Math.round(ttlSeconds))),
      ]);

      if (Array.isArray(casRes) && Number(casRes[0]) === 1) {
        return { room: working, result: outcome.result };
      }

      const freshVer = Array.isArray(casRes) ? String(casRes[1] || '0') : '0';
      const freshJson = Array.isArray(casRes) ? String(casRes[2] || '') : '';
      if (!freshJson || freshVer === '0') {
        return { room: null };
      }
      current = { version: freshVer, data: JSON.parse(freshJson) as ServerRoom };
    }

    throw createStoreError('Concurrent room update contention limit exceeded.', 'CONFLICT');
  }

  public async deleteRoom(code: string): Promise<void> {
    const normalized = code.toUpperCase();
    await this.command(['DEL', keys.room(normalized), keys.roomTelemetry(normalized)]);
    await this.command(['SREM', keys.activeRooms(), normalized]);
  }

  public async listActiveRoomCodes(): Promise<string[]> {
    const members = (await this.command<string[]>(['SMEMBERS', keys.activeRooms()])) || [];
    return members.map((c) => String(c).toUpperCase());
  }

  public async countActiveRooms(): Promise<number> {
    const count = await this.command<number>(['SCARD', keys.activeRooms()]);
    return Number(count) || 0;
  }

  public async updateMemberTelemetryAtomic(
    code: string,
    playerId: string,
    telemetry: RoomPlayerRealtimeState,
    ttlSeconds: number
  ): Promise<{ updated: boolean; telemetryByPlayer: Record<string, RoomPlayerRealtimeState> }> {
    const normalized = code.toUpperCase();
    const res = await this.command<[number, unknown]>([
      'EVAL',
      LUA_UPDATE_TELEMETRY,
      2,
      keys.roomTelemetry(normalized),
      keys.room(normalized),
      playerId,
      String(telemetry.sequence),
      JSON.stringify(telemetry),
      String(Math.max(1, Math.round(ttlSeconds))),
    ]);
    const updated = Array.isArray(res) && Number(res[0]) === 1;
    const pairs = parseHashPairs(Array.isArray(res) ? res[1] : null);
    return {
      updated,
      telemetryByPlayer: parseTelemetryMap(pairs),
    };
  }

  public async getRoomTelemetry(code: string): Promise<Record<string, RoomPlayerRealtimeState>> {
    const raw = await this.command<unknown>(['HGETALL', keys.roomTelemetry(code.toUpperCase())]);
    return parseTelemetryMap(parseHashPairs(raw));
  }

  public async clearRoomTelemetry(code: string): Promise<void> {
    await this.command(['DEL', keys.roomTelemetry(code.toUpperCase())]);
  }

  public async claimRaceRewardOnce(claimKey: string, ttlSeconds: number): Promise<boolean> {
    const res = await this.command<string | null>([
      'SET',
      keys.rewardClaim(claimKey),
      '1',
      'NX',
      'EX',
      String(Math.max(60, Math.round(ttlSeconds))),
    ]);
    return res === 'OK';
  }
}

/**
 * Local development / single-node persistent server store implementing the exact same
 * atomic CAS, TTL expiration, and strictly-once reward claim semantics as UpstashRedisMultiplayerStore.
 * Never used on Vercel Serverless Functions (where shared Redis is enforced).
 */
export class LocalDevMultiplayerStore implements MultiplayerStore {
  private readonly storePath: string | null;
  private players: Map<string, ServerPlayerRecord> = new Map();
  private usernameToId: Map<string, string> = new Map();
  private rooms: Map<string, { room: ServerRoom; expiresAt: number }> = new Map();
  private roomTelemetry: Map<string, Map<string, RoomPlayerRealtimeState>> = new Map();
  private rewardClaims: Map<string, number> = new Map();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(rootDir?: string) {
    if (rootDir) {
      const dataDir = path.resolve(rootDir, 'data');
      let resolvedPath: string | null = null;
      try {
        if (!fs.existsSync(dataDir)) {
          fs.mkdirSync(dataDir, { recursive: true });
        }
        fs.accessSync(dataDir, fs.constants.W_OK);
        resolvedPath = path.join(dataDir, 'multiplayer-store.json');
      } catch {
        resolvedPath = null;
      }
      this.storePath = resolvedPath;
      this.loadPlayersFromDisk();
    } else {
      this.storePath = null;
    }
  }

  public getStatus(): StorageStatus {
    return {
      backend: 'local-dev',
      shared: false,
      ready: true,
    };
  }

  private loadPlayersFromDisk(): void {
    if (!this.storePath || !fs.existsSync(this.storePath)) return;
    try {
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as { players?: Record<string, ServerPlayerRecord> };
      if (parsed.players) {
        for (const [id, rec] of Object.entries(parsed.players)) {
          this.players.set(id, rec);
          this.usernameToId.set(rec.username.toLowerCase(), id);
        }
      }
    } catch {
      // Ignore unreadable local dev cache
    }
  }

  private scheduleDiskSave(): void {
    if (!this.storePath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.storePath) return;
      try {
        const data = {
          players: Object.fromEntries(this.players.entries()),
        };
        fs.writeFileSync(this.storePath, JSON.stringify(data, null, 2), 'utf8');
      } catch {
        // Ignore transient local disk write errors
      }
    }, 200);
    this.saveTimer.unref();
  }

  private pruneExpiredRooms(): void {
    const now = Date.now();
    for (const [code, entry] of this.rooms.entries()) {
      if (now >= entry.expiresAt) {
        this.rooms.delete(code);
        this.roomTelemetry.delete(code);
      }
    }
    for (const [claimKey, expiresAt] of this.rewardClaims.entries()) {
      if (now >= expiresAt) {
        this.rewardClaims.delete(claimKey);
      }
    }
  }

  public async getPlayer(playerId: string): Promise<ServerPlayerRecord | null> {
    const rec = this.players.get(playerId);
    return rec ? cloneJson(rec) : null;
  }

  public async getPlayerByUsername(username: string): Promise<ServerPlayerRecord | null> {
    const pid = this.usernameToId.get(username.trim().toLowerCase());
    if (!pid) return null;
    return this.getPlayer(pid);
  }

  public async createPlayerAtomic(
    player: ServerPlayerRecord
  ): Promise<{ ok: true } | { ok: false; reason: 'USERNAME_TAKEN' }> {
    const uname = player.username.toLowerCase();
    if (this.usernameToId.has(uname)) {
      return { ok: false, reason: 'USERNAME_TAKEN' };
    }
    this.usernameToId.set(uname, player.playerId);
    this.players.set(player.playerId, cloneJson(player));
    this.scheduleDiskSave();
    return { ok: true };
  }

  public async updatePlayerAtomic<TResult = void>(
    playerId: string,
    mutator: (player: ServerPlayerRecord) => {
      save: boolean;
      newUsername?: string;
      result: TResult;
    }
  ): Promise<{ player: ServerPlayerRecord | null; result?: TResult; conflictUsername?: boolean }> {
    const existing = this.players.get(playerId);
    if (!existing) return { player: null };
    const working = cloneJson(existing);
    const oldUname = working.username.toLowerCase();
    const outcome = mutator(working);

    if (!outcome.save) {
      return { player: working, result: outcome.result };
    }

    const nextUname = outcome.newUsername?.trim().toLowerCase();
    if (nextUname && nextUname !== oldUname) {
      if (this.usernameToId.has(nextUname)) {
        return { player: cloneJson(existing), conflictUsername: true };
      }
      this.usernameToId.delete(oldUname);
      this.usernameToId.set(nextUname, playerId);
      working.username = nextUname;
    }

    this.players.set(playerId, cloneJson(working));
    this.scheduleDiskSave();
    return { player: working, result: outcome.result };
  }

  public async searchPlayers(
    query: string,
    excludePlayerId: string,
    limit: number
  ): Promise<ServerPlayerRecord[]> {
    const q = query.trim().toLowerCase();
    return Array.from(this.players.values())
      .filter(
        (p) =>
          p.playerId !== excludePlayerId &&
          (q.length === 0 ||
            p.username.toLowerCase().includes(q) ||
            p.displayName.toLowerCase().includes(q))
      )
      .slice(0, limit)
      .map((p) => cloneJson(p));
  }

  public async countPlayers(): Promise<number> {
    return this.players.size;
  }

  public async createRoomAtomic(room: ServerRoom, ttlSeconds: number): Promise<boolean> {
    this.pruneExpiredRooms();
    const code = room.code.toUpperCase();
    if (this.rooms.has(code)) return false;
    this.rooms.set(code, {
      room: cloneJson(room),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    return true;
  }

  public async getRoom(code: string): Promise<ServerRoom | null> {
    this.pruneExpiredRooms();
    const normalized = code.toUpperCase();
    const entry = this.rooms.get(normalized);
    if (!entry) return null;
    const telemetryByPlayer = await this.getRoomTelemetry(normalized);
    return mergeRoomWithTelemetry(cloneJson(entry.room), telemetryByPlayer);
  }

  public async updateRoomAtomic<TResult = void>(
    code: string,
    mutator: (room: ServerRoom) => {
      save: boolean;
      deleteRoom?: boolean;
      result: TResult;
    },
    ttlSeconds: number
  ): Promise<{ room: ServerRoom | null; result?: TResult }> {
    this.pruneExpiredRooms();
    const normalized = code.toUpperCase();
    const entry = this.rooms.get(normalized);
    if (!entry) return { room: null };

    const telemetryByPlayer = await this.getRoomTelemetry(normalized);
    const working = mergeRoomWithTelemetry(cloneJson(entry.room), telemetryByPlayer);
    const outcome = mutator(working);

    if (outcome.deleteRoom) {
      await this.deleteRoom(normalized);
      return { room: null, result: outcome.result };
    }

    if (outcome.save) {
      this.rooms.set(normalized, {
        room: cloneJson(working),
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
    }
    return { room: working, result: outcome.result };
  }

  public async deleteRoom(code: string): Promise<void> {
    const normalized = code.toUpperCase();
    this.rooms.delete(normalized);
    this.roomTelemetry.delete(normalized);
  }

  public async listActiveRoomCodes(): Promise<string[]> {
    this.pruneExpiredRooms();
    return Array.from(this.rooms.keys());
  }

  public async countActiveRooms(): Promise<number> {
    this.pruneExpiredRooms();
    return this.rooms.size;
  }

  public async updateMemberTelemetryAtomic(
    code: string,
    playerId: string,
    telemetry: RoomPlayerRealtimeState,
    ttlSeconds: number
  ): Promise<{ updated: boolean; telemetryByPlayer: Record<string, RoomPlayerRealtimeState> }> {
    this.pruneExpiredRooms();
    const normalized = code.toUpperCase();
    let map = this.roomTelemetry.get(normalized);
    if (!map) {
      map = new Map();
      this.roomTelemetry.set(normalized, map);
    }
    const existing = map.get(playerId);
    let updated = false;
    if (!existing || telemetry.sequence >= existing.sequence) {
      map.set(playerId, cloneJson(telemetry));
      updated = true;
    }
    const roomEntry = this.rooms.get(normalized);
    if (roomEntry) {
      roomEntry.expiresAt = Date.now() + ttlSeconds * 1000;
    }
    return {
      updated,
      telemetryByPlayer: await this.getRoomTelemetry(normalized),
    };
  }

  public async getRoomTelemetry(code: string): Promise<Record<string, RoomPlayerRealtimeState>> {
    const map = this.roomTelemetry.get(code.toUpperCase());
    if (!map) return {};
    const out: Record<string, RoomPlayerRealtimeState> = {};
    for (const [pid, t] of map.entries()) {
      out[pid] = cloneJson(t);
    }
    return out;
  }

  public async clearRoomTelemetry(code: string): Promise<void> {
    this.roomTelemetry.delete(code.toUpperCase());
  }

  public async claimRaceRewardOnce(claimKey: string, ttlSeconds: number): Promise<boolean> {
    this.pruneExpiredRooms();
    if (this.rewardClaims.has(claimKey)) return false;
    this.rewardClaims.set(claimKey, Date.now() + ttlSeconds * 1000);
    return true;
  }
}

/**
 * Fail-closed placeholder used on Vercel Serverless when no shared Redis store is configured.
 * Prevents silent /tmp data loss and split-brain lobbies across serverless instances.
 */
export class UnconfiguredServerlessStore implements MultiplayerStore {
  private readonly reason =
    'Shared multiplayer Redis storage is not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN) in Vercel Environment Variables.';

  public getStatus(): StorageStatus {
    return {
      backend: 'unconfigured',
      shared: false,
      ready: false,
      reason: this.reason,
    };
  }

  private fail(): never {
    throw createStoreError(this.reason, 'STORAGE_UNCONFIGURED');
  }

  public async getPlayer(): Promise<ServerPlayerRecord | null> {
    this.fail();
  }
  public async getPlayerByUsername(): Promise<ServerPlayerRecord | null> {
    this.fail();
  }
  public async createPlayerAtomic(): Promise<{ ok: true } | { ok: false; reason: 'USERNAME_TAKEN' }> {
    this.fail();
  }
  public async updatePlayerAtomic<TResult = void>(): Promise<{
    player: ServerPlayerRecord | null;
    result?: TResult;
    conflictUsername?: boolean;
  }> {
    this.fail();
  }
  public async searchPlayers(): Promise<ServerPlayerRecord[]> {
    this.fail();
  }
  public async countPlayers(): Promise<number> {
    return 0;
  }
  public async createRoomAtomic(): Promise<boolean> {
    this.fail();
  }
  public async getRoom(): Promise<ServerRoom | null> {
    this.fail();
  }
  public async updateRoomAtomic<TResult = void>(): Promise<{
    room: ServerRoom | null;
    result?: TResult;
  }> {
    this.fail();
  }
  public async deleteRoom(): Promise<void> {
    this.fail();
  }
  public async listActiveRoomCodes(): Promise<string[]> {
    this.fail();
  }
  public async countActiveRooms(): Promise<number> {
    return 0;
  }
  public async updateMemberTelemetryAtomic(): Promise<{
    updated: boolean;
    telemetryByPlayer: Record<string, RoomPlayerRealtimeState>;
  }> {
    this.fail();
  }
  public async getRoomTelemetry(): Promise<Record<string, RoomPlayerRealtimeState>> {
    this.fail();
  }
  public async clearRoomTelemetry(): Promise<void> {
    this.fail();
  }
  public async claimRaceRewardOnce(): Promise<boolean> {
    this.fail();
  }
}

export function createMultiplayerStore(rootDir?: string): MultiplayerStore {
  const redisConfig = resolveUpstashRedisConfig();
  if (redisConfig) {
    return new UpstashRedisMultiplayerStore(redisConfig);
  }
  if (process.env.VERCEL === '1') {
    return new UnconfiguredServerlessStore();
  }
  return new LocalDevMultiplayerStore(rootDir);
}
