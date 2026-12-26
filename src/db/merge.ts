import type { Game, MatchRecord, PlayerAchievement } from '../types';

/**
 * Reglas puras de fusión local/remoto. Sin IndexedDB ni red, para poder
 * probarlas de forma aislada (merge.test.ts).
 */

export interface Versioned {
  id: string;
  createdAt: string;
  updatedAt?: string;
}

const versionOf = (x: Versioned): number => new Date(x.updatedAt ?? x.createdAt).getTime() || 0;

/** JSON con claves ordenadas y sin `undefined`, para comparar contenido. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const src = v as Record<string, unknown>;
      return Object.keys(src)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = src[k];
          return acc;
        }, {});
    }
    return v;
  });
}

export interface MergeResult<T> {
  merged: T[];
  /** Registros locales más nuevos que el remoto que no estaban en cola. */
  toPush: T[];
  /** Ids con cambio local en cola que pierde frente a uno remoto posterior. */
  superseded: string[];
  /** Ids locales eliminados porque se borraron en otro dispositivo. */
  removed: string[];
}

/**
 * Fusiona una colección por id.
 *
 * - `deleted` (borrados pendientes de subir + lápidas remotas) nunca vuelve.
 * - Sin cambios locales pendientes manda el remoto: el local ya se subió.
 * - Con cambios pendientes gana la última modificación; en empate, el local.
 * - Lo que solo existe en local se conserva: la ausencia en el remoto NO se
 *   interpreta como borrado.
 */
export function mergeCollection<T extends Versioned>(
  local: T[],
  remote: T[],
  { pending, deleted }: { pending: ReadonlySet<string>; deleted: ReadonlySet<string> },
): MergeResult<T> {
  const map = new Map<string, T>();
  const toPush: T[] = [];
  const superseded: string[] = [];
  const removed: string[] = [];

  for (const item of local) {
    if (deleted.has(item.id)) removed.push(item.id);
    else map.set(item.id, item);
  }

  for (const item of remote) {
    if (deleted.has(item.id)) continue;
    const mine = map.get(item.id);
    if (!mine) {
      map.set(item.id, item);
      continue;
    }
    if (stableJson(mine) === stableJson(item)) continue; // conserva la referencia

    if (pending.has(item.id)) {
      if (item.updatedAt && versionOf(item) > versionOf(mine)) {
        map.set(item.id, item);
        superseded.push(item.id);
      }
      continue;
    }

    // Filas sin updated_at (anteriores a la columna): su contenido es lo
    // último que alguien subió, así que mandan sobre un local ya sincronizado.
    if (item.updatedAt && versionOf(mine) > versionOf(item)) {
      toPush.push(mine);
    } else {
      map.set(item.id, item);
    }
  }

  return { merged: Array.from(map.values()), toPush, superseded, removed };
}

/** Normaliza un nombre para deduplicar: trim + lowercase + colapsa espacios. */
export function normName(s: string): string {
  return (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface DedupResult<T> {
  kept: T[];
  /** Mapa id eliminado → id conservado, para reasignar referencias. */
  reassignments: Map<string, string>;
}

/**
 * Deduplica por nombre quedándose con el `createdAt` más reciente. Las
 * reasignaciones apuntan siempre al superviviente final, también con tres o
 * más duplicados.
 */
export function deduplicateByName<T extends { id: string; name: string; createdAt: string }>(
  items: T[],
): DedupResult<T> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = normName(item.name) || `__noname_${item.id}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const kept: T[] = [];
  const reassignments = new Map<string, string>();
  for (const group of groups.values()) {
    const winner = group.reduce((best, x) =>
      new Date(x.createdAt).getTime() > new Date(best.createdAt).getTime() ? x : best,
    );
    kept.push(winner);
    for (const x of group) if (x.id !== winner.id) reassignments.set(x.id, winner.id);
  }
  return { kept, reassignments };
}

/**
 * Reasigna TODAS las referencias a duplicados eliminados: jugadores,
 * puntuaciones, ganador, primer turno, juego y expansiones. Los elementos sin
 * cambios conservan su referencia.
 */
export function remapMatches(
  matches: MatchRecord[],
  gameRemaps: ReadonlyMap<string, string>,
  playerRemaps: ReadonlyMap<string, string>,
): MatchRecord[] {
  const game = (id: string) => gameRemaps.get(id) ?? id;
  const player = (id: string) => playerRemaps.get(id) ?? id;
  const uniq = (ids: string[]) => Array.from(new Set(ids));

  return matches.map((m) => {
    const touchesGame = gameRemaps.has(m.gameId) || m.activeExpansionIds.some((id) => gameRemaps.has(id));
    const touchesPlayer =
      m.playerIds.some((id) => playerRemaps.has(id)) ||
      m.playerScores.some((ps) => playerRemaps.has(ps.playerId)) ||
      (!!m.winnerId && playerRemaps.has(m.winnerId)) ||
      (!!m.firstPlayerId && playerRemaps.has(m.firstPlayerId));
    if (!touchesGame && !touchesPlayer) return m;

    const seen = new Set<string>();
    const playerScores = m.playerScores
      .map((ps) => ({ ...ps, playerId: player(ps.playerId) }))
      .filter((ps) => (seen.has(ps.playerId) ? false : (seen.add(ps.playerId), true)));

    return {
      ...m,
      gameId: game(m.gameId),
      activeExpansionIds: uniq(m.activeExpansionIds.map(game)),
      playerIds: uniq(m.playerIds.map(player)),
      playerScores,
      winnerId: m.winnerId ? player(m.winnerId) : m.winnerId,
      firstPlayerId: m.firstPlayerId ? player(m.firstPlayerId) : m.firstPlayerId,
    };
  });
}

/** Reasigna el juego base (y la lista de expansiones) tras deduplicar. */
export function remapGames(games: Game[], gameRemaps: ReadonlyMap<string, string>): Game[] {
  if (gameRemaps.size === 0) return games;
  return games.map((g) => {
    const baseChanged = !!g.baseGameId && gameRemaps.has(g.baseGameId);
    const expChanged = g.expansionIds.some((id) => gameRemaps.has(id));
    if (!baseChanged && !expChanged) return g;
    return {
      ...g,
      baseGameId: g.baseGameId ? gameRemaps.get(g.baseGameId) ?? g.baseGameId : g.baseGameId,
      expansionIds: Array.from(new Set(g.expansionIds.map((id) => gameRemaps.get(id) ?? id))),
    };
  });
}

export const achievementKey = (a: Pick<PlayerAchievement, 'achievementId' | 'playerId'>) =>
  `${a.achievementId}:${a.playerId}`;

/** Une logros por clave compuesta conservando el desbloqueo más antiguo. */
export function mergeAchievements(...groups: PlayerAchievement[][]): PlayerAchievement[] {
  const map = new Map<string, PlayerAchievement>();
  for (const a of groups.flat()) {
    const existing = map.get(achievementKey(a));
    if (!existing || new Date(a.unlockedAt).getTime() < new Date(existing.unlockedAt).getTime()) {
      map.set(achievementKey(a), a);
    }
  }
  return Array.from(map.values());
}

export interface RemigioLike {
  id: string;
  created_at: string;
  updated_at?: string;
}

/** Fusión de partidas de Remigio: LWW por `updated_at`, respetando borrados. */
export function mergeRemigio<T extends RemigioLike>(
  local: T[],
  remote: T[],
  deleted: ReadonlySet<string>,
): { merged: T[]; removed: string[] } {
  const ts = (s: T) => new Date(s.updated_at ?? s.created_at).getTime() || 0;
  const map = new Map<string, T>();
  const removed: string[] = [];
  for (const s of local) {
    if (deleted.has(s.id)) removed.push(s.id);
    else map.set(s.id, s);
  }
  for (const r of remote) {
    if (deleted.has(r.id)) continue;
    const mine = map.get(r.id);
    if (!mine || ts(r) > ts(mine)) map.set(r.id, r);
  }
  return { merged: Array.from(map.values()), removed };
}
