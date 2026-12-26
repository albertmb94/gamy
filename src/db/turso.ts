import { createClient, Client, type InValue } from '@libsql/client/web';
import { DbStatus, Game, GameType, Player, MatchRecord, PlayerAchievement } from '../types';
import { RemigioSession } from '../remigio/types';

/** Convierte valores unknown a InValue para los args de libsql. */
const inArgs = (...vals: unknown[]): InValue[] => vals as InValue[];

/**
 * Ludotic Database Connection Layer
 *
 * La aplicación utiliza IndexedDB como almacenamiento principal (offline-first).
 * Opcionalmente, puede sincronizar directamente con Turso usando @libsql/client/web.
 *
 * Para conectar directamente con Turso desde el cliente:
 * 1. Crea la base de datos: turso db create ludotic-db
 * 2. Obtén URL y token: turso db show ludotic-db --url && turso db tokens create ludotic-db
 * 3. Configura Vite con variables que empiecen por VITE_ para que lleguen al navegador:
 *    VITE_TURSO_DATABASE_URL=libsql://tu-db.turso.io
 *    VITE_TURSO_AUTH_TOKEN=tu-token
 *
 * Nota de seguridad: exponer TURSO_AUTH_TOKEN en el cliente implica que cualquier
 * usuario con acceso a la app pueda leerlo. Para producción pública se recomienda
 * usar un backend intermedio. Como alternativa segura puedes configurar:
 *    VITE_SYNC_API_URL=https://tu-api.example.com
 *    VITE_SYNC_API_KEY=tu-api-key (opcional)
 */

const TURSO_URL = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_TURSO_DATABASE_URL : undefined) as string | undefined;
const TURSO_TOKEN = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_TURSO_AUTH_TOKEN : undefined) as string | undefined;
const SYNC_API_URL = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_SYNC_API_URL : undefined) as string | undefined;
const SYNC_API_KEY = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_SYNC_API_KEY : undefined) as string | undefined;

let tursoClient: Client | null = null;

function getTursoClient(): Client | null {
  if (!TURSO_URL || !TURSO_TOKEN) return null;
  if (!tursoClient) {
    tursoClient = createClient({ url: TURSO_URL, authToken: TURSO_TOKEN });
  }
  return tursoClient;
}

/** ¿Hay un remoto del que se pueda DESCARGAR estado? (solo Turso directo). */
export function canPullRemote(): boolean {
  return getTursoClient() !== null;
}

/**
 * Asegura el esquema remoto una sola vez por sesión. El resultado (éxito o
 * fracaso) se cachea: en éxito se evita repetir el batch DDL en cada
 * operación; en fracaso se resetea para permitir reintento.
 */
let schemaPromise: Promise<boolean> | null = null;

export async function ensureSchema(): Promise<boolean> {
  if (schemaPromise) return schemaPromise;
  schemaPromise = doEnsureSchema().catch((e) => {
    console.error('Error ensuring Turso schema:', e);
    schemaPromise = null;
    return false;
  });
  return schemaPromise;
}

async function doEnsureSchema(): Promise<boolean> {
  const client = getTursoClient();
  if (!client) return false;
  await client.batch([
      `CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        image_url TEXT,
        types TEXT,
        is_expansion BOOLEAN DEFAULT FALSE,
        base_game_id TEXT,
        expansion_ids TEXT,
        scoring_template TEXT,
        allow_special_victory BOOLEAN DEFAULT FALSE,
        special_victory_types TEXT,
        difficulty INTEGER,
        duration INTEGER,
        is_favorite INTEGER DEFAULT 0,
        created_at TEXT,
        updated_at TEXT
      );`,
      `CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        avatar TEXT,
        created_at TEXT,
        updated_at TEXT
      );`,
      `CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        game_id TEXT,
        date TEXT NOT NULL,
        player_ids TEXT,
        active_expansion_ids TEXT,
        player_scores TEXT,
        winner_id TEXT,
        first_player_id TEXT,
        synced BOOLEAN DEFAULT FALSE,
        created_at TEXT,
        updated_at TEXT
      );`,
      `CREATE TABLE IF NOT EXISTS player_achievements (
        achievement_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        unlocked_at TEXT NOT NULL,
        match_id TEXT,
        PRIMARY KEY (achievement_id, player_id)
      );`,
      `CREATE TABLE IF NOT EXISTS remigio_sessions (
        id TEXT PRIMARY KEY,
        name TEXT,
        status TEXT,
        data TEXT NOT NULL,
        created_at TEXT,
        updated_at TEXT,
        ended_at TEXT,
        winner_id TEXT
      );`,
      // Lápidas: sin ellas un borrado hecho en un dispositivo no llega a los
      // demás, que conservan su copia y pueden volver a subirla.
      `CREATE TABLE IF NOT EXISTS deleted_items (
        type TEXT NOT NULL,
        id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        PRIMARY KEY (type, id)
      );`,
  ], 'write');
  // Migraciones aditivas para tablas creadas por versiones anteriores.
  const addColumn = async (table: string, definition: string) => {
    try {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
    } catch (e) {
      if (!/duplicate column/i.test(String(e))) throw e;
    }
  };
  await addColumn('games', 'is_favorite INTEGER DEFAULT 0');
  await Promise.all(['games', 'players', 'matches'].map((t) => addColumn(t, 'updated_at TEXT')));
  return true;
}

export async function checkRemoteConnection(): Promise<DbStatus> {
  // 1. Intentar conexión directa a Turso
  const client = getTursoClient();
  if (client) {
    try {
      if (!(await ensureSchema())) return 'disconnected';
      await client.execute('SELECT 1');
      return 'connected';
    } catch (e) {
      console.error('Turso connection error:', e);
      return 'disconnected';
    }
  }

  // 2. Fallback a backend intermedio
  if (!SYNC_API_URL) return 'local';
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${SYNC_API_URL}/health`, {
      method: 'GET',
      headers: SYNC_API_KEY ? { 'x-api-key': SYNC_API_KEY } : {},
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return res.ok ? 'connected' : 'disconnected';
  } catch {
    return 'disconnected';
  }
}

export function startDbMonitor(cb: (status: DbStatus) => void) {
  const update = async () => {
    const status = await checkRemoteConnection();
    cb(status);
  };

  update();
  const interval = setInterval(update, 30000);
  return () => clearInterval(interval);
}

/**
 * Valida que el payload tenga la forma mínima esperada antes de escribirlo
 * en el remoto. Evita insertar filas corruptas (p. ej. desde snapshots
 * parciales o colas heredadas).
 */
export function isValidRemotePayload(type: string, p: Record<string, unknown>): boolean {
  // Los logros no tienen `id`: su clave es (achievementId, playerId).
  if (type === 'achievement') return typeof p.achievementId === 'string' && typeof p.playerId === 'string';
  if (typeof p.id !== 'string' || !p.id) return false;
  if (type === 'game') return typeof p.name === 'string' && !!p.name;
  if (type === 'player') return typeof p.name === 'string' && !!p.name && typeof p.color === 'string';
  if (type === 'match') return typeof p.gameId === 'string' && typeof p.date === 'string' && Array.isArray(p.playerIds);
  if (type === 'remigio') return true;
  return false;
}

export async function syncItemToRemote(
  type: 'game' | 'player' | 'match' | 'achievement' | 'remigio',
  payload: unknown,
  isDelete = false
): Promise<boolean> {
  const p = (payload ?? {}) as Record<string, unknown>;

  // Un delete solo necesita el id; un upsert debe pasar la validación de forma.
  if (!isDelete && !isValidRemotePayload(type, p)) {
    console.error('[Turso sync] payload inválido, se descarta:', { type, payload });
    // Devolvemos true para limpiar la cola: un payload inválido nunca será
    // válido por más reintentos.
    return true;
  }

  // 1. Intentar sincronización directa con Turso
  const client = getTursoClient();
  if (client) {
    try {
      if (!(await ensureSchema())) return false;

      if (isDelete) {
        if (type === 'achievement') {
          await client.execute({
            sql: 'DELETE FROM player_achievements WHERE achievement_id = ? AND player_id = ?',
            args: inArgs(p.achievementId, p.playerId),
          });
          return true;
        }
        const table = { game: 'games', player: 'players', match: 'matches', remigio: 'remigio_sessions' }[type];
        await client.batch([
          { sql: `DELETE FROM ${table} WHERE id = ?`, args: inArgs(p.id) },
          {
            sql: 'INSERT OR REPLACE INTO deleted_items (type, id, deleted_at) VALUES (?, ?, ?)',
            args: inArgs(type, p.id, new Date().toISOString()),
          },
        ], 'write');
        return true;
      }

      if (type === 'game') {
        const game = p as any;
        await client.execute({
          sql: `INSERT OR REPLACE INTO games
            (id, name, image_url, types, is_expansion, base_game_id, expansion_ids, scoring_template, allow_special_victory, special_victory_types, difficulty, duration, is_favorite, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            game.id,
            game.name,
            game.imageUrl ?? null,
            JSON.stringify(game.types ?? []),
            game.isExpansion ? 1 : 0,
            game.baseGameId ?? null,
            JSON.stringify(game.expansionIds ?? []),
            JSON.stringify(game.scoringTemplate),
            game.allowSpecialVictory ? 1 : 0,
            JSON.stringify(game.specialVictoryTypes ?? []),
            game.difficulty ?? null,
            game.duration ?? null,
            game.isFavorite ? 1 : 0,
            game.createdAt,
            game.updatedAt ?? game.createdAt,
          ],
        });
      } else if (type === 'player') {
        const player = p as any;
        await client.execute({
          sql: `INSERT OR REPLACE INTO players (id, name, color, avatar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
          args: [player.id, player.name, player.color, player.avatar ?? null, player.createdAt, player.updatedAt ?? player.createdAt],
        });
      } else if (type === 'match') {
        const match = p as any;
        await client.execute({
          sql: `INSERT OR REPLACE INTO matches
            (id, game_id, date, player_ids, active_expansion_ids, player_scores, winner_id, first_player_id, synced, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            match.id,
            match.gameId,
            match.date,
            JSON.stringify(match.playerIds ?? []),
            JSON.stringify(match.activeExpansionIds ?? []),
            JSON.stringify(match.playerScores ?? []),
            match.winnerId ?? null,
            match.firstPlayerId ?? null,
            1,
            match.createdAt,
            match.updatedAt ?? match.createdAt,
          ],
        });
      } else if (type === 'achievement') {
        const ach = p as any;
        await client.execute({
          sql: `INSERT OR REPLACE INTO player_achievements (achievement_id, player_id, unlocked_at, match_id) VALUES (?, ?, ?, ?)`,
          args: [ach.achievementId, ach.playerId, ach.unlockedAt, ach.matchId ?? null],
        });
      } else if (type === 'remigio') {
        const s = p as any;
        await client.execute({
          sql: `INSERT OR REPLACE INTO remigio_sessions (id, name, status, data, created_at, updated_at, ended_at, winner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [s.id, s.name, s.status, JSON.stringify(s), s.created_at, s.updated_at ?? s.created_at, s.ended_at ?? null, s.winner_id ?? null],
        });
      }
      return true;
    } catch (e) {
      console.error('[Turso sync error]', { type, isDelete }, e);
      return false;
    }
  }

  // 2. Fallback a backend intermedio.
  // Upserts: POST /sync/:type con el recurso en el cuerpo.
  // Deletes: DELETE /sync/:type/:id (logros: /sync/achievement/:achievementId/:playerId).
  if (!SYNC_API_URL) return false;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(SYNC_API_KEY ? { 'x-api-key': SYNC_API_KEY } : {}),
    };

    if (isDelete) {
      let url = `${SYNC_API_URL}/sync/${type}`;
      if (type === 'achievement') {
        url += `/${encodeURIComponent(String(p.achievementId))}/${encodeURIComponent(String(p.playerId))}`;
      } else {
        url += `/${encodeURIComponent(String(p.id))}`;
      }
      const res = await fetch(url, { method: 'DELETE', headers });
      return res.ok;
    }

    const res = await fetch(`${SYNC_API_URL}/sync/${type}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export interface RemoteState {
  games: Game[];
  players: Player[];
  matches: MatchRecord[];
  playerAchievements: PlayerAchievement[];
  /** Ids borrados en cualquier dispositivo, por tipo. */
  deleted: Record<'game' | 'player' | 'match', Set<string>>;
}

/**
 * Descarga el estado completo del remoto. Devuelve `null` si la descarga
 * FALLA (red, credenciales, esquema) — nunca confundir un error con un
 * remoto vacío para no disparar subidas masivas por un fallo transitorio.
 */
export async function fetchRemoteState(): Promise<RemoteState | null> {
  const client = getTursoClient();
  if (!client) return null; // ver canPullRemote()

  try {
    if (!(await ensureSchema())) return null;
    const [gamesRes, playersRes, matchesRes, achievementsRes, deletedRes] = await Promise.all([
      client.execute('SELECT * FROM games'),
      client.execute('SELECT * FROM players'),
      client.execute('SELECT * FROM matches'),
      client.execute('SELECT * FROM player_achievements'),
      client.execute("SELECT type, id FROM deleted_items WHERE type <> 'remigio'"),
    ]);

    const games: Game[] = (gamesRes.rows as any[]).map(row => ({
      id: row.id,
      name: row.name,
      imageUrl: row.image_url ?? undefined,
      types: safeJson(row.types, [] as GameType[]),
      isExpansion: Boolean(row.is_expansion),
      baseGameId: row.base_game_id ?? undefined,
      expansionIds: safeJson<string[]>(row.expansion_ids, []),
      scoringTemplate: safeJson(row.scoring_template, { type: 'simple', categories: [{ id: 'total', name: 'Total' }] }),
      allowSpecialVictory: Boolean(row.allow_special_victory),
      specialVictoryTypes: safeJson<string[]>(row.special_victory_types, []),
      difficulty: row.difficulty ?? undefined,
      duration: row.duration ?? undefined,
      isFavorite: Boolean(row.is_favorite),
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? undefined,
    }));

    const players: Player[] = (playersRes.rows as any[]).map(row => ({
      id: row.id,
      name: row.name,
      color: row.color,
      avatar: row.avatar ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? undefined,
    }));

    const matches: MatchRecord[] = (matchesRes.rows as any[]).map(row => ({
      id: row.id,
      gameId: row.game_id,
      date: row.date,
      playerIds: safeJson<string[]>(row.player_ids, []),
      activeExpansionIds: safeJson<string[]>(row.active_expansion_ids, []),
      playerScores: safeJson(row.player_scores, []),
      winnerId: row.winner_id ?? undefined,
      firstPlayerId: row.first_player_id ?? undefined,
      synced: true,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? undefined,
    }));

    const playerAchievements: PlayerAchievement[] = (achievementsRes.rows as any[]).map(row => ({
      achievementId: row.achievement_id,
      playerId: row.player_id,
      unlockedAt: row.unlocked_at,
      matchId: row.match_id ?? undefined,
    }));

    const deleted: RemoteState['deleted'] = { game: new Set(), player: new Set(), match: new Set() };
    for (const row of deletedRes.rows as any[]) {
      deleted[row.type as keyof typeof deleted]?.add(String(row.id));
    }

    return { games, players, matches, playerAchievements, deleted };
  } catch (e) {
    console.error('Error fetching remote state:', e);
    return null;
  }
}

/** Descarga las partidas de Remigio y las borradas. `null` si falla. */
export async function fetchRemoteRemigio(): Promise<{ sessions: RemigioSession[]; deleted: Set<string> } | null> {
  const client = getTursoClient();
  if (!client) return null; // ver canPullRemote()
  try {
    if (!(await ensureSchema())) return null;
    const [res, deletedRes] = await Promise.all([
      client.execute('SELECT data FROM remigio_sessions'),
      client.execute("SELECT id FROM deleted_items WHERE type = 'remigio'"),
    ]);
    const sessions = (res.rows as any[])
      .map((row) => safeJson<RemigioSession | null>(row.data, null))
      .filter((s): s is RemigioSession => !!s && typeof s.id === 'string')
      .map((s) => ({ ...s, synced: true }));
    // Normaliza fechas no ISO heredadas del seed de brisca-app (p. ej.
    // "2026-05-24 14:24:59" sin zona) para que el LWW compare tiempos
    // equivalentes.
    return {
      sessions: sessions.map(normalizeSessionDates),
      deleted: new Set((deletedRes.rows as any[]).map((row) => String(row.id))),
    };
  } catch (e) {
    console.error('Error fetching remote remigio sessions:', e);
    return null;
  }
}

/**
 * Convierte fechas "YYYY-MM-DD HH:MM:SS" (sin zona) a ISO UTC asumiendo que
 * fueron guardadas en hora local del dispositivo original. Idempotente.
 */
export function normalizeSessionDates(s: RemigioSession): RemigioSession {
  const fix = (v?: string | null): string | undefined => {
    if (typeof v !== 'string' || !v) return v ?? undefined;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) {
      const d = new Date(v.replace(' ', 'T'));
      return isNaN(d.getTime()) ? v : d.toISOString();
    }
    return v;
  };
  return {
    ...s,
    created_at: fix(s.created_at) ?? s.created_at,
    updated_at: fix(s.updated_at),
    ended_at: fix(s.ended_at),
    rounds: s.rounds?.map((r) => ({ ...r, completed_at: fix(r.completed_at) ?? r.completed_at })),
    transactions: s.transactions?.map((t) => ({
      ...t,
      created_at: fix(t.created_at) ?? t.created_at,
    })),
  };
}
