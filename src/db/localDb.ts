import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { Game, Player, MatchRecord, PlayerAchievement, ScoreCategory } from '../types';
import { RemigioSession } from '../remigio/types';
import { isDuelPadGame, normalizeDuelGame } from '../utils/duelPad';

const DB_NAME = 'ludotic-db';
const DB_VERSION = 4;

interface LudoticDB extends DBSchema {
  games: {
    key: string;
    value: Game;
  };
  players: {
    key: string;
    value: Player;
  };
  matches: {
    key: string;
    value: MatchRecord;
  };
  achievements: {
    key: [string, string];
    value: PlayerAchievement;
  };
  remigioSessions: {
    key: string;
    value: RemigioSession;
  };
  syncQueue: {
    key: string;
    value: {
      id: string;
      type: 'match' | 'player' | 'game' | 'achievement';
      updatedAt: string;
      /**
       * Snapshot del recurso en el momento de encolar. La sincronización
       * sube SIEMPRE este snapshot (no la versión actual del estado) para
       * que un merge remoto posterior no pise ediciones locales pendientes.
       */
      payload?: unknown;
    };
  };
  meta: {
    key: string;
    value: string | number | boolean;
  };
}

let dbPromise: Promise<IDBPDatabase<LudoticDB>> | null = null;

export function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<LudoticDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('players')) db.createObjectStore('players', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('matches')) db.createObjectStore('matches', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('achievements')) db.createObjectStore('achievements', { keyPath: ['achievementId', 'playerId'] });
          if (!db.objectStoreNames.contains('syncQueue')) db.createObjectStore('syncQueue', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        }
        if (oldVersion < 2) {
          // Versión 1 usaba keyPath 'id' para achievements, que no existe en PlayerAchievement.
          // Recreamos el store con la clave compuesta correcta.
          if (db.objectStoreNames.contains('achievements')) {
            db.deleteObjectStore('achievements');
          }
          db.createObjectStore('achievements', { keyPath: ['achievementId', 'playerId'] });
        }
        if (oldVersion < 3) {
          // Partidas de Remigio (integración de brisca-app).
          if (!db.objectStoreNames.contains('remigioSessions')) {
            db.createObjectStore('remigioSessions', { keyPath: 'id' });
          }
        }
      },
    });
  }
  return dbPromise;
}

export async function loadLocalState(): Promise<{
  games: Game[];
  players: Player[];
  matches: MatchRecord[];
  playerAchievements: PlayerAchievement[];
  initialized: boolean;
}> {
  try {
    const db = await getDb();
    const [games, players, matches, achievements, initialized] = await Promise.all([
      db.getAll('games'),
      db.getAll('players'),
      db.getAll('matches'),
      db.getAll('achievements'),
      db.get('meta', 'initialized'),
    ]);
    return {
      games,
      players,
      matches,
      playerAchievements: achievements,
      initialized: initialized === true,
    };
  } catch (e) {
    console.error('Error loading local state:', e);
    return { games: [], players: [], matches: [], playerAchievements: [], initialized: false };
  }
}

export async function saveGame(game: Game, skipSync = false) {
  const db = await getDb();
  await db.put('games', game);
  if (!skipSync) {
    await db.put('syncQueue', { id: `game:${game.id}`, type: 'game', updatedAt: new Date().toISOString(), payload: game });
  }
}

export async function deleteGame(id: string) {
  const db = await getDb();
  await db.delete('games', id);
  await db.put('syncQueue', { id: `game-del:${id}`, type: 'game', updatedAt: new Date().toISOString() });
}

export async function savePlayer(player: Player, skipSync = false) {
  const db = await getDb();
  await db.put('players', player);
  if (!skipSync) {
    await db.put('syncQueue', { id: `player:${player.id}`, type: 'player', updatedAt: new Date().toISOString(), payload: player });
  }
}

export async function deletePlayer(id: string) {
  const db = await getDb();
  await db.delete('players', id);
  await db.put('syncQueue', { id: `player-del:${id}`, type: 'player', updatedAt: new Date().toISOString() });
}

export async function saveMatch(match: MatchRecord, skipSync = false) {
  const db = await getDb();
  await db.put('matches', match);
  if (!skipSync) {
    await db.put('syncQueue', { id: `match:${match.id}`, type: 'match', updatedAt: new Date().toISOString(), payload: match });
  }
}

export async function deleteMatch(id: string) {
  const db = await getDb();
  await db.delete('matches', id);
  await db.put('syncQueue', { id: `match-del:${id}`, type: 'match', updatedAt: new Date().toISOString() });
}

export async function saveAchievement(achievement: PlayerAchievement, skipSync = false) {
  const db = await getDb();
  await db.put('achievements', achievement);
  if (!skipSync) {
    await db.put('syncQueue', {
      id: `ach:${achievement.achievementId}:${achievement.playerId}`,
      type: 'achievement',
      updatedAt: new Date().toISOString(),
      payload: achievement,
    });
  }
}

export async function deleteAchievement(achievementId: string, playerId: string) {
  const db = await getDb();
  await db.delete('achievements', [achievementId, playerId]);
  await db.put('syncQueue', {
    id: `ach-del:${achievementId}:${playerId}`,
    type: 'achievement',
    updatedAt: new Date().toISOString(),
  });
}

export type SyncQueueItem = {
  id: string;
  type: 'match' | 'player' | 'game' | 'achievement';
  updatedAt: string;
  payload?: unknown;
};

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await getDb();
  return db.getAll('syncQueue');
}

export async function clearSyncItem(id: string) {
  const db = await getDb();
  await db.delete('syncQueue', id);
}

/**
 * Quita un elemento de la cola solo si no se ha vuelto a encolar mientras se
 * subía. Devuelve false si hay una versión más nueva pendiente (se conserva).
 */
export async function clearSyncItemIfUnchanged(item: SyncQueueItem): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction('syncQueue', 'readwrite');
  const current = await tx.store.get(item.id);
  const unchanged = !current || current.updatedAt === item.updatedAt;
  if (current && unchanged) await tx.store.delete(item.id);
  await tx.done;
  return unchanged;
}

/** Marca una partida como sincronizada sin tocar el resto del registro. */
export async function markMatchSynced(id: string) {
  const db = await getDb();
  const tx = db.transaction('matches', 'readwrite');
  const match = await tx.store.get(id);
  if (match) await tx.store.put({ ...match, synced: true });
  await tx.done;
}

/** Borra registros solo en local, sin encolar el borrado hacia el remoto. */
export async function removeLocalOnly(store: 'games' | 'players' | 'matches', ids: string[]) {
  if (ids.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(store, 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

export async function removeLocalAchievements(items: PlayerAchievement[]) {
  if (items.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('achievements', 'readwrite');
  await Promise.all([...items.map((a) => tx.store.delete([a.achievementId, a.playerId])), tx.done]);
}

// ----- Remigio -----

export async function loadRemigioSessions(): Promise<RemigioSession[]> {
  try {
    const db = await getDb();
    return await db.getAll('remigioSessions');
  } catch (e) {
    console.error('Error loading remigio sessions:', e);
    return [];
  }
}

export async function saveRemigioSession(session: RemigioSession) {
  const db = await getDb();
  await db.put('remigioSessions', session);
}

export async function deleteRemigioSession(id: string) {
  const db = await getDb();
  await db.delete('remigioSessions', id);
}

// Tombstones de partidas de Remigio borradas que aún no se han propagado a
// Turso (p. ej. borradas sin conexión). Se reintenta su borrado al sincronizar.
export async function getRemigioTombstones(): Promise<string[]> {
  const db = await getDb();
  try {
    const raw = await db.get('meta', 'remigioDeleted');
    if (typeof raw !== 'string' || !raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch (e) {
    console.error('Error reading remigio tombstones:', e);
    return [];
  }
}

/** Añade y/o quita lápidas en una sola transacción (sin pisar altas nuevas). */
export async function updateRemigioTombstones({ add = [], remove = [] }: { add?: string[]; remove?: string[] }) {
  const db = await getDb();
  const tx = db.transaction('meta', 'readwrite');
  const raw = await tx.store.get('remigioDeleted');
  let current: string[] = [];
  try {
    const parsed: unknown = typeof raw === 'string' && raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) current = parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    // Valor corrupto: se empieza de cero.
  }
  const next = new Set([...current, ...add]);
  remove.forEach((id) => next.delete(id));
  await tx.store.put(JSON.stringify([...next]), 'remigioDeleted');
  await tx.done;
}

export async function isRemigioSeedImported(): Promise<boolean> {
  const db = await getDb();
  return (await db.get('meta', 'remigioImported')) === true;
}

export async function markRemigioSeedImported() {
  const db = await getDb();
  await db.put('meta', true, 'remigioImported');
}

/**
 * Importa una sola vez las partidas históricas de brisca-app a IndexedDB.
 * Idempotente: usa una bandera en `meta` y no sobrescribe partidas existentes,
 * de modo que no duplica ni reintroduce partidas que el usuario haya borrado.
 */
export async function importRemigioSeedOnce(seed: RemigioSession[]): Promise<void> {
  const db = await getDb();
  const alreadyImported = await db.get('meta', 'remigioImported');
  if (alreadyImported === true) return;

  const tx = db.transaction(['remigioSessions', 'meta'], 'readwrite');
  const store = tx.objectStore('remigioSessions');
  for (const session of seed) {
    const existing = await store.get(session.id);
    if (!existing) await store.put(session);
  }
  await tx.objectStore('meta').put(true, 'remigioImported');
  await tx.done;
}

/**
 * Importa una sola vez los juegos predefinidos (p. ej. 7 Wonders Duel) en
 * IndexedDB. Idempotente: no sobrescribe juegos existentes por nombre, de
 * forma que si el usuario ya tenía un 7 Wonders Duel creado (por ejemplo
 * desde la plantilla), no se duplica ni se le pisa su configuración.
 */
export async function importGamesSeedOnce(seed: Game[]): Promise<void> {
  const db = await getDb();
  const alreadyImported = await db.get('meta', 'gamesImported');
  if (alreadyImported === true) return;

  const tx = db.transaction(['games', 'meta'], 'readwrite');
  const store = tx.objectStore('games');
  for (const game of seed) {
    // Solo insertamos si NO existe ya un juego con el mismo nombre (case-insensitive).
    const all = await store.getAll();
    const lower = game.name.trim().toLowerCase();
    const exists = all.some((g: Game) => g.name.trim().toLowerCase() === lower);
    if (!exists) await store.put(game);
  }
  await tx.objectStore('meta').put(true, 'gamesImported');
  await tx.done;
}

/** Metadatos que ya no deben existir como filas del scorepad Duel. */
const OBSOLETE_DUEL_PAD_METADATA = new Set([
  'wonder_derrota',
  'wonder_supremacia_militar',
  'wonder_supremacia_cientifica',
  'wonder_supremacia_civil',
]);

/**
 * Limpia categorías obsoletas del scorepad de 7 Wonders Duel en registros
 * ya guardados localmente. Se ejecuta en cada carga porque es idempotente:
 * si no hay nada que limpiar, no toca nada. Marca la migración como
 * aplicada para no recorrer todas las partidas en cada inicio.
 */
export async function migrateDuelPadObsoleteCategories(): Promise<void> {
  const db = await getDb();
  const done = await db.get('meta', 'duelPadMigratedV1');
  if (done === true) return;

  const tx = db.transaction(['games', 'meta'], 'readwrite');
  const store = tx.objectStore('games');
  const all = (await store.getAll()) as Game[];
  let changed = false;
  for (const g of all) {
    if (!isDuelPadGame(g)) continue;
    const filtered = g.scoringTemplate.categories.filter(c => {
      const meta = c.metadata as string | undefined;
      return !meta || !OBSOLETE_DUEL_PAD_METADATA.has(meta);
    });
    if (filtered.length !== g.scoringTemplate.categories.length) {
      await store.put({ ...g, scoringTemplate: { ...g.scoringTemplate, categories: filtered } });
      changed = true;
    }
  }
  await tx.objectStore('meta').put(true, 'duelPadMigratedV1');
  await tx.done;
  if (changed) {
    console.log('[migrateDuelPadObsoleteCategories] limpieza aplicada');
  }
}

/**
 * Añade la fila "Militar" (wonder_militar) a la plantilla de cualquier juego
 * 7 Wonders Duel que no la tenga. Se ejecuta una sola vez (marcada con una
 * bandera en meta). Inserta la categoría entre las monedas y el progreso,
 * siguiendo el orden canónico de la imagen de referencia. Si el juego ya
 * tiene la fila, no la duplica: la migración es idempotente.
 */
export async function migrateDuelPadMilitar(): Promise<void> {
  const db = await getDb();
  const done = await db.get('meta', 'duelPadMigratedMilitar');
  if (done === true) return;

  const tx = db.transaction(['games', 'meta'], 'readwrite');
  const store = tx.objectStore('games');
  const all = (await store.getAll()) as Game[];
  let changed = false;
  for (const g of all) {
    if (!isDuelPadGame(g)) continue;

    const cats = g.scoringTemplate.categories;
    const alreadyHasMilitar = cats.some(c => c.metadata === 'wonder_militar');
    if (alreadyHasMilitar) continue;

    // Posición: justo después de la categoría "moneda" (la última de tipo
    // moneda) y antes de "wonder_progreso" si existe. Si no, al final antes
    // del total.
    const insertAfterIdx = (() => {
      const lastMoneda = cats.reduce(
        (acc, c, i) => (c.metadata === 'moneda' || c.metadata === 'wonder_moneda' ? i : acc),
        -1,
      );
      if (lastMoneda >= 0) return lastMoneda + 1;
      const lastTotal = cats.findIndex(c => c.metadata === 'wonder_total');
      return lastTotal >= 0 ? lastTotal : cats.length;
    })();

    const militarCat: ScoreCategory = {
      id: 'militar',
      name: 'Militar',
      metadata: 'wonder_militar',
    };
    const next = [
      ...cats.slice(0, insertAfterIdx),
      militarCat,
      ...cats.slice(insertAfterIdx),
    ];
    await store.put({ ...g, scoringTemplate: { ...g.scoringTemplate, categories: next } });
    changed = true;
  }
  await tx.objectStore('meta').put(true, 'duelPadMigratedMilitar');
  await tx.done;
  if (changed) {
    console.log('[migrateDuelPadMilitar] fila Militar añadida');
  }
}

/**
 * Normaliza la plantilla de cualquier juego 7 Wonders Duel al set canónico
 * acordado, en este orden: Azules, Verdes, Amarillas, Moradas, Dioses,
 * Maravillas, Fichas Progreso, Monedas, Militar, Senado y Total (siempre
 * abajo). Conserva los ids existentes siempre que sea posible para no
 * perder las puntuaciones de partidas históricas. Idempotente (bandera en
 * meta).
 */
export async function migrateDuelPadCategoriesV4(): Promise<void> {
  const db = await getDb();
  const done = await db.get('meta', 'duelPadMigratedV4');
  if (done === true) return;

  const tx = db.transaction(['games', 'meta'], 'readwrite');
  const store = tx.objectStore('games');
  const all = (await store.getAll()) as Game[];
  let changed = false;
  for (const g of all) {
    if (!isDuelPadGame(g)) continue;

    await store.put(normalizeDuelGame(g));
    changed = true;
  }
  await tx.objectStore('meta').put(true, 'duelPadMigratedV4');
  await tx.done;
  if (changed) {
    console.log('[migrateDuelPadCategoriesV4] plantillas Duel normalizadas');
  }
}
