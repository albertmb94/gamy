import { create } from 'zustand';
import { Game, Player, MatchRecord, PlayerAchievement, DbStatus, ViewTab } from '../types';
import { v4 as uuid } from 'uuid';
import {
  loadLocalState,
  saveGame,
  savePlayer,
  saveMatch,
  saveAchievement,
  deleteGame as deleteGameDb,
  deletePlayer as deletePlayerDb,
  deleteMatch as deleteMatchDb,
  deleteAchievement as deleteAchievementDb,
  getSyncQueue,
  clearSyncItem,
  clearSyncItemIfUnchanged,
  markMatchSynced,
  removeLocalOnly,
  removeLocalAchievements,
  importGamesSeedOnce,
  migrateDuelPadObsoleteCategories,
  migrateDuelPadMilitar,
  migrateDuelPadCategoriesV4,
} from '../db/localDb';
import { syncItemToRemote, checkRemoteConnection, fetchRemoteState, canPullRemote } from '../db/turso';
import {
  achievementKey,
  deduplicateByName,
  mergeAchievements,
  mergeCollection,
  normName,
  remapGames,
  remapMatches,
} from '../db/merge';
import { gamesSeed } from '../utils/gamesSeed';
import { isDuelPadGame } from '../utils/duelPad';

interface AppState {
  // Data
  games: Game[];
  players: Player[];
  matches: MatchRecord[];
  playerAchievements: PlayerAchievement[];
  initialized: boolean;
  hydrated: boolean;

  // UI
  currentTab: ViewTab;
  dbStatus: DbStatus;
  selectedGameId: string | null;
  selectedMatchId: string | null;
  editingGameId: string | null;
  showGameForm: boolean;
  showPlaySetup: boolean;
  showMatchDetail: string | null;
  pendingSyncQueue: string[];

  // Actions
  setTab: (tab: ViewTab) => void;
  setDbStatus: (s: DbStatus) => void;

  // Games
  /** Devuelve null si ya existe un juego con ese nombre. */
  addGame: (game: Omit<Game, 'id' | 'createdAt' | 'expansionIds'> & { expansionIds?: string[] }) => string | null;
  /** Devuelve false si el rename colisiona con otro juego existente. */
  updateGame: (id: string, updates: Partial<Game>) => boolean;
  deleteGame: (id: string) => void;
  toggleFavorite: (id: string) => void;
  setSelectedGameId: (id: string | null) => void;
  setEditingGameId: (id: string | null) => void;
  setShowGameForm: (v: boolean) => void;

  // Players
  /** Devuelve null si el nombre está vacío o ya existe. */
  addPlayer: (name: string, color: string) => string | null;
  /** Devuelve false si el nombre queda vacío o colisiona con otro jugador. */
  updatePlayer: (id: string, updates: Partial<Player>) => boolean;
  deletePlayer: (id: string) => void;

  // Matches
  addMatch: (match: Omit<MatchRecord, 'id' | 'createdAt' | 'synced'>) => string;
  updateMatch: (id: string, updates: Partial<MatchRecord>) => void;
  deleteMatch: (id: string) => void;
  setShowPlaySetup: (v: boolean) => void;
  setShowMatchDetail: (id: string | null) => void;

  // Achievements
  addAchievement: (a: PlayerAchievement) => void;
  checkAchievements: (matchId: string) => void;

  // Init & sync
  loadFromLocalDb: () => Promise<void>;
  refreshPendingSync: () => Promise<void>;
  /** Tras un cambio local: actualiza el contador y programa la subida. */
  queueChanged: () => Promise<void>;
  syncPendingItems: () => Promise<void>;
  syncFromRemote: () => Promise<void>;
  checkConnection: () => Promise<void>;
}

const PLAYER_COLORS = [
  '#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6',
  '#EC4899', '#06B6D4', '#F97316', '#14B8A6', '#6366F1'
];

function remapAchievement(a: PlayerAchievement, playerRemaps: ReadonlyMap<string, string>): PlayerAchievement {
  const playerId = playerRemaps.get(a.playerId);
  return playerId ? { ...a, playerId } : a;
}

/** Marca el instante de la última modificación para la resolución LWW. */
function touch(): string {
  return new Date().toISOString();
}

// La subida se agrupa un instante para no lanzar una petición por tecla, y
// nunca hay dos en paralelo: podrían llegar al remoto en orden inverso.
const PUSH_DELAY_MS = 600;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let pushing: Promise<void> | null = null;
let pulling: Promise<void> | null = null;

/** Espera a que terminen las escrituras locales y avisa a la sincronización. */
function persist(writes: Promise<unknown>[], what: string) {
  Promise.all(writes)
    .catch(e => console.error(`Error persisting ${what}:`, e))
    .then(() => useStore.getState().queueChanged());
}

export const useStore = create<AppState>()((set, get) => ({
  games: [],
  players: [],
  matches: [],
  playerAchievements: [],
  initialized: false,
  hydrated: false,
  currentTab: 'library',
  dbStatus: 'local',
  selectedGameId: null,
  selectedMatchId: null,
  editingGameId: null,
  showGameForm: false,
  showPlaySetup: false,
  showMatchDetail: null,
  pendingSyncQueue: [],

  setTab: (tab) => set({ currentTab: tab }),
  setDbStatus: (s) => set({ dbStatus: s }),

  addGame: (gameData) => {
    const incomingName = normName(gameData.name);
    if (incomingName) {
      const existing = get().games.find(g => normName(g.name) === incomingName);
      if (existing) return null;
    }
    const id = uuid();
    const game: Game = {
      ...gameData,
      id,
      expansionIds: gameData.expansionIds || [],
      createdAt: new Date().toISOString(),
    };
    // El juego base guarda la lista de sus expansiones: hay que persistirlo.
    const base = game.isExpansion ? get().games.find(g => g.id === game.baseGameId) : undefined;
    const updatedBase = base && { ...base, expansionIds: [...base.expansionIds, id], updatedAt: touch() };
    set((s) => ({
      games: [...s.games.map(g => (updatedBase && g.id === updatedBase.id ? updatedBase : g)), game],
    }));
    persist([saveGame(game), ...(updatedBase ? [saveGame(updatedBase)] : [])], 'game');
    return id;
  },

  updateGame: (id, updates) => {
    // Validación: no permitir renombrar a un nombre ya ocupado por otro juego.
    if (typeof updates.name === 'string') {
      const incoming = normName(updates.name);
      const collides = incoming && get().games.some(g => g.id !== id && normName(g.name) === incoming);
      if (collides) return false;
    }
    set((s) => {
      const games = s.games.map(g => g.id === id ? { ...g, ...updates, updatedAt: touch() } : g);
      const updated = games.find(g => g.id === id);
      if (updated) persist([saveGame(updated)], 'game');
      return { games };
    });
    return true;
  },

  deleteGame: (id) => {
    set((s) => {
      const game = s.games.find(g => g.id === id);
      // Expansiones que cuelgan del juego base eliminado.
      const expansionIds = !game?.isExpansion
        ? s.games.filter(g => g.baseGameId === id).map(g => g.id)
        : [];
      const affectedGameIds = new Set([id, ...expansionIds]);

      // Cascada de partidas: se eliminan Y encolan para borrarlas también
      // del remoto (si no, syncFromRemote las resucitaría).
      const removedMatches = s.matches.filter(m => affectedGameIds.has(m.gameId));

      let games = s.games.filter(g => !affectedGameIds.has(g.id));
      // Si borrábamos una expansión, quitar su id de la lista del juego base
      // (única fila que cambia; no re-persistir todo el catálogo).
      let changedBase: Game | undefined;
      if (game?.isExpansion && game.baseGameId) {
        games = games.map(g => {
          if (g.id !== game.baseGameId) return g;
          changedBase = { ...g, expansionIds: g.expansionIds.filter(eid => eid !== id), updatedAt: touch() };
          return changedBase;
        });
      }

      // Persistencia + encolado de TODA la cascada.
      persist([
        ...[...affectedGameIds].map(gid => deleteGameDb(gid)),
        ...removedMatches.map(m => deleteMatchDb(m.id)),
        ...(changedBase ? [saveGame(changedBase)] : []),
      ], 'game deletion');
      return {
        games,
        matches: s.matches.filter(m => !affectedGameIds.has(m.gameId)),
      };
    });
  },

  setSelectedGameId: (id) => set({ selectedGameId: id }),
  setEditingGameId: (id) => set({ editingGameId: id }),
  setShowGameForm: (v) => set({ showGameForm: v, editingGameId: v ? get().editingGameId : null }),

  toggleFavorite: (id) => {
    set((s) => {
      const games = s.games.map(g => g.id === id ? { ...g, isFavorite: !g.isFavorite, updatedAt: touch() } : g);
      const updated = games.find(g => g.id === id);
      if (updated) persist([saveGame(updated)], 'game');
      return { games };
    });
  },

  addPlayer: (name, color) => {
    const incomingName = normName(name);
    if (!incomingName || get().players.some(p => normName(p.name) === incomingName)) return null;
    const id = uuid();
    const player: Player = {
      id,
      name: name.trim(),
      color: color || PLAYER_COLORS[get().players.length % PLAYER_COLORS.length],
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ players: [...s.players, player] }));
    persist([savePlayer(player)], 'player');
    return id;
  },

  updatePlayer: (id, updates) => {
    // Validación: no permitir renombrar a un nombre ya ocupado por otro jugador.
    if (typeof updates.name === 'string') {
      const incoming = normName(updates.name);
      if (!incoming || get().players.some(p => p.id !== id && normName(p.name) === incoming)) return false;
      updates = { ...updates, name: updates.name.trim() };
    }
    set((s) => {
      const players = s.players.map(p => p.id === id ? { ...p, ...updates, updatedAt: touch() } : p);
      const updated = players.find(p => p.id === id);
      if (updated) persist([savePlayer(updated)], 'player');
      return { players };
    });
    return true;
  },

  deletePlayer: (id) => {
    set((s) => {
      // Cascada: partidas del jugador y sus logros. Todo se encola para
      // propagar los borrados al remoto y evitar resurrecciones.
      const removedMatches = s.matches.filter(m => m.playerIds.includes(id));
      const removedAchievements = s.playerAchievements.filter(a => a.playerId === id);

      persist([
        deletePlayerDb(id),
        ...removedMatches.map(m => deleteMatchDb(m.id)),
        ...removedAchievements.map(a => deleteAchievementDb(a.achievementId, a.playerId)),
      ], 'player deletion');

      return {
        players: s.players.filter(p => p.id !== id),
        matches: s.matches.filter(m => !m.playerIds.includes(id)),
        playerAchievements: s.playerAchievements.filter(a => a.playerId !== id),
      };
    });
  },

  addMatch: (matchData) => {
    const id = uuid();
    const now = new Date().toISOString();
    const match: MatchRecord = {
      ...matchData,
      id,
      synced: false,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      matches: [...s.matches, match],
    }));
    persist([saveMatch(match)], 'match');
    get().checkAchievements(id);
    return id;
  },

  updateMatch: (id, updates) => {
    set((s) => {
      const matches = s.matches.map(m => m.id === id ? { ...m, ...updates, synced: false, updatedAt: touch() } : m);
      const updated = matches.find(m => m.id === id);
      if (updated) persist([saveMatch(updated)], 'match');
      return { matches };
    });
    get().checkAchievements(id);
  },

  deleteMatch: (id) => {
    set((s) => ({ matches: s.matches.filter(m => m.id !== id) }));
    persist([deleteMatchDb(id)], 'match deletion');
  },

  setShowPlaySetup: (v) => set({ showPlaySetup: v }),
  setShowMatchDetail: (id) => set({ showMatchDetail: id }),

  addAchievement: (a) => {
    set((s) => {
      const exists = s.playerAchievements.find(
        pa => pa.achievementId === a.achievementId && pa.playerId === a.playerId
      );
      if (exists) return {};
      const achievement: PlayerAchievement = { ...a, unlockedAt: a.unlockedAt || new Date().toISOString() };
      persist([saveAchievement(achievement)], 'achievement');
      return { playerAchievements: [...s.playerAchievements, achievement] };
    });
  },

  checkAchievements: (matchId) => {
    const state = get();
    const match = state.matches.find(m => m.id === matchId);
    if (!match) return;

    const game = state.games.find(g => g.id === match.gameId);
    if (!match.winnerId) return;

    match.playerIds.forEach(playerId => {
      const playerMatches = state.matches.filter(m => m.playerIds.includes(playerId));
      const isWinner = match.winnerId === playerId;

      if (isWinner) {
        const sortedMatches = [...playerMatches].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        let streak = 0;
        for (const m of sortedMatches) {
          if (m.winnerId === playerId) streak++;
          else break;
        }
        if (streak >= 3) {
          state.addAchievement({
            achievementId: 'racha_3',
            playerId,
            unlockedAt: new Date().toISOString(),
            matchId
          });
        }
      }

      const playerScore = match.playerScores.find(ps => ps.playerId === playerId);
      // club_100 solo tiene sentido en juegos de puntuación alta; en
      // 7 Wonders Duel (~60-80 puntos máx.) sería inalcanzable.
      if (playerScore && playerScore.total >= 100 && !(game && isDuelPadGame(game))) {
        state.addAchievement({
          achievementId: 'club_100',
          playerId,
          unlockedAt: new Date().toISOString(),
          matchId
        });
      }

      if (isWinner && game && (game.name.includes('7 Wonders'))) {
        const militaryCat = game.scoringTemplate.categories.find(c =>
          c.metadata === 'militar' || c.metadata === 'wonder_derrota' || c.metadata === 'wonder_militar'
        );
        if (militaryCat && playerScore) {
          // Solo si la categoría militar existe REALMENTE en las puntuaciones:
          // su ausencia (partidas antiguas/plantillas cambiadas) no es un 0.
          const milScore = playerScore.scores[militaryCat.id];
          if (typeof milScore === 'number' && milScore === 0) {
            state.addAchievement({
              achievementId: 'pacificador',
              playerId,
              unlockedAt: new Date().toISOString(),
              matchId
            });
          }
        }
      }
    });
  },

  loadFromLocalDb: async () => {
    // La BD es la única fuente de verdad. Nunca inyectamos datos en ella.
    // Al cargar, deduplicamos por nombre para limpiar registros duplicados
    // de runs anteriores (la BD local puede contener varios juegos con el
    // mismo name y distinto id debido a errores previos).

    // Importar juegos predefinidos (7 Wonders Duel y futuros) una sola vez.
    // Idempotente: si el usuario ya tenía un 7 Wonders Duel creado
    // manualmente, no se duplica ni se sobreescribe.
    await importGamesSeedOnce(gamesSeed).catch((e) => console.error('Error importing games seed:', e));

    // Migración: limpia categorías obsoletas (Derrota, supremacías) del
    // scorepad de 7 Wonders Duel en registros ya guardados localmente.
    // Idempotente: marcada con una bandera en meta, solo corre una vez.
    await migrateDuelPadObsoleteCategories().catch((e) => console.error('Error migrating duel-pad categories:', e));

    // Migración: añade la fila "Militar" a los registros de 7 Wonders Duel
    // existentes que no la tengan. Idempotente.
    await migrateDuelPadMilitar().catch((e) => console.error('Error migrating duel-pad militar:', e));

    // Migración: normaliza el scorepad de 7 Wonders Duel al set canónico
    // (Azules, Verdes, Amarillas, Moradas, Dioses, Maravillas, Fichas
    // Progreso, Monedas, Militar, Senado, Total). Idempotente.
    await migrateDuelPadCategoriesV4().catch((e) => console.error('Error migrating duel-pad categories v4:', e));

    const loaded = await loadLocalState();

    // Deduplicación por nombre conservando el registro más reciente. Todas las
    // referencias al duplicado eliminado se REASIGNAN al conservado.
    const { kept: keptGames, reassignments: gameRemaps } = deduplicateByName(loaded.games);
    const { kept: keptPlayers, reassignments: playerRemaps } = deduplicateByName(loaded.players);
    const games = remapGames(keptGames, gameRemaps);
    const matches = remapMatches(loaded.matches, gameRemaps, playerRemaps);
    const playerAchievements = mergeAchievements(
      loaded.playerAchievements.map(a => remapAchievement(a, playerRemaps)),
    );

    if (gameRemaps.size > 0 || playerRemaps.size > 0) {
      // Los borrados se encolan, igual que los supervivientes y las
      // referencias que cambian, para que el remoto termine consistente.
      const survivors = new Set([...gameRemaps.values(), ...playerRemaps.values()]);
      await Promise.all([
        ...[...gameRemaps.keys()].map(id => deleteGameDb(id)),
        ...[...playerRemaps.keys()].map(id => deletePlayerDb(id)),
        ...games.filter((g, i) => survivors.has(g.id) || g !== keptGames[i]).map(g => saveGame(g)),
        ...keptPlayers.filter(p => survivors.has(p.id)).map(p => savePlayer(p)),
        ...matches.filter((m, i) => m !== loaded.matches[i]).map(m => saveMatch(m)),
        ...loaded.playerAchievements
          .filter(a => playerRemaps.has(a.playerId))
          .flatMap(a => [deleteAchievementDb(a.achievementId, a.playerId), saveAchievement(remapAchievement(a, playerRemaps))]),
      ]);
    }

    set({
      games,
      players: keptPlayers,
      matches,
      playerAchievements,
      initialized: loaded.initialized,
      hydrated: true,
    });
    await get().refreshPendingSync();
    // La primera sincronización la dispara App al ver hydrated + connected.
    await get().checkConnection();
  },

  refreshPendingSync: async () => {
    const queue = await getSyncQueue();
    set({ pendingSyncQueue: queue.map(q => q.id) });
  },

  queueChanged: async () => {
    await get().refreshPendingSync();
    if (get().dbStatus !== 'connected') return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => get().syncPendingItems(), PUSH_DELAY_MS);
  },

  syncPendingItems: async () => {
    // Si ya hay una subida en marcha, se encadena otra detrás para recoger lo
    // que se haya encolado entretanto.
    const run = (pushing ?? Promise.resolve()).then(async () => {
      const queue = await getSyncQueue();
      // Orden real de los cambios (la cascada de borrados encola en orden).
      const sorted = [...queue].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

      for (const item of sorted) {
        // Formato del id: `tipo:id` / `tipo-del:id`, y para los logros
        // `ach:logro:jugador` / `ach-del:logro:jugador`.
        const [prefix, ...rest] = item.id.split(':');
        const realId = rest.join(':');
        const key = item.type === 'achievement'
          ? { achievementId: rest[0], playerId: rest.slice(1).join(':') }
          : { id: realId };

        // Se sube el snapshot encolado; sin él (colas antiguas), el estado
        // actual; y si el recurso ya no existe, la operación neta es borrar.
        const payload = prefix.endsWith('-del') ? null : item.payload ?? currentResource(get(), item.type, realId);
        const ok = await syncItemToRemote(item.type, payload ?? key, !payload);
        if (!ok) continue;

        const upToDate = await clearSyncItemIfUnchanged(item);
        if (payload && item.type === 'match' && upToDate) {
          set((s) => ({ matches: s.matches.map(m => (m.id === realId ? { ...m, synced: true } : m)) }));
          await markMatchSynced(realId);
        }
      }
    }).catch(e => console.error('[syncPendingItems]', e));
    pushing = run;
    await run;
    if (pushing === run) pushing = null;
    await get().refreshPendingSync();
  },

  syncFromRemote: async () => {
    if (!get().hydrated) return;
    // Sin remoto descargable (p. ej. backend intermedio) solo hay que subir.
    if (!canPullRemote()) return get().syncPendingItems();
    if (pulling) return pulling;

    pulling = (async () => {
      const remote = await fetchRemoteState();
      if (!remote) {
        // Error de red/credenciales: NO confundir con remoto vacío. La cola
        // local permanece intacta para reintentarlo más tarde.
        console.error('[syncFromRemote] descarga remota fallida; se conserva la cola pendiente');
        set({ dbStatus: 'disconnected' });
        return;
      }

      const queue = await getSyncQueue();
      const queued = (prefix: string) =>
        new Set(queue.filter(q => q.id.startsWith(`${prefix}:`)).map(q => q.id.slice(prefix.length + 1)));
      const optionsFor = (type: 'game' | 'player' | 'match') => ({
        pending: queued(type),
        deleted: new Set([...queued(`${type}-del`), ...remote.deleted[type]]),
      });

      const local = get();
      const matchOptions = optionsFor('match');
      local.matches.forEach(m => { if (!m.synced) matchOptions.pending.add(m.id); });

      const g = mergeCollection(local.games, remote.games, optionsFor('game'));
      const p = mergeCollection(local.players, remote.players, optionsFor('player'));
      const m = mergeCollection(local.matches, remote.matches, matchOptions);

      // Local y remoto pueden tener el mismo juego/jugador con ids distintos.
      const { kept: keptGames, reassignments: gameRemaps } = deduplicateByName(g.merged);
      const { kept: players, reassignments: playerRemaps } = deduplicateByName(p.merged);
      const games = remapGames(keptGames, gameRemaps);
      const matches = remapMatches(m.merged, gameRemaps, playerRemaps)
        .map((x, i) => (x === m.merged[i] ? x : { ...x, synced: false, updatedAt: touch() }));

      const playerIds = new Set(players.map(x => x.id));
      const pendingAchDeletes = queued('ach-del');
      const allAchievements = mergeAchievements(
        [...local.playerAchievements, ...remote.playerAchievements]
          .filter(a => !pendingAchDeletes.has(achievementKey(a)))
          .map(a => remapAchievement(a, playerRemaps)),
      );
      const playerAchievements = allAchievements.filter(a => playerIds.has(a.playerId));

      set({ games, players, matches, playerAchievements });

      const remoteIds = {
        games: new Set(remote.games.map(x => x.id)),
        players: new Set(remote.players.map(x => x.id)),
        achievements: new Set(remote.playerAchievements.map(achievementKey)),
      };
      const pushIds = new Set([...g.toPush, ...p.toPush, ...m.toPush].map(x => x.id));
      // El superviviente de un duplicado tiene que existir también en el remoto.
      gameRemaps.forEach(id => { if (!remoteIds.games.has(id)) pushIds.add(id); });
      playerRemaps.forEach(id => { if (!remoteIds.players.has(id)) pushIds.add(id); });

      // Solo se escribe lo que cambia: reescribir todo podría pisar una
      // edición hecha durante la sincronización.
      const known = new Set<unknown>([...local.games, ...local.players, ...local.matches]);
      const remapped = new Set<unknown>([
        ...games.filter((x, i) => x !== keptGames[i]),
        ...matches.filter((x, i) => x !== m.merged[i]),
      ]);
      const mustQueue = (x: { id: string }) => pushIds.has(x.id) || remapped.has(x);
      const needsWrite = (x: { id: string }) => !known.has(x) || mustQueue(x);
      const localAchievements = new Set<unknown>(local.playerAchievements);

      await Promise.all([
        ...games.filter(needsWrite).map(x => saveGame(x, !mustQueue(x))),
        ...players.filter(needsWrite).map(x => savePlayer(x, !mustQueue(x))),
        ...matches.filter(needsWrite).map(x => saveMatch(x, !mustQueue(x))),
        ...playerAchievements
          .filter(a => !localAchievements.has(a) || !remoteIds.achievements.has(achievementKey(a)))
          .map(a => saveAchievement(a, remoteIds.achievements.has(achievementKey(a)))),
        // Duplicados descartados: se borran del remoto solo si estaban allí.
        ...[...gameRemaps.keys()].filter(id => remoteIds.games.has(id)).map(id => deleteGameDb(id)),
        ...[...playerRemaps.keys()].filter(id => remoteIds.players.has(id)).map(id => deletePlayerDb(id)),
        removeLocalOnly('games', [...g.removed, ...gameRemaps.keys()]),
        removeLocalOnly('players', [...p.removed, ...playerRemaps.keys()]),
        removeLocalOnly('matches', m.removed),
        removeLocalAchievements(local.playerAchievements.filter(a => !playerAchievements.some(b => achievementKey(b) === achievementKey(a)))),
        // Cambios locales que ya no deben subir: recurso borrado en otro
        // dispositivo o pisado por una versión remota posterior.
        ...[...g.removed, ...g.superseded, ...gameRemaps.keys()].map(id => clearSyncItem(`game:${id}`)),
        ...[...p.removed, ...p.superseded, ...playerRemaps.keys()].map(id => clearSyncItem(`player:${id}`)),
        ...[...m.removed, ...m.superseded].map(id => clearSyncItem(`match:${id}`)),
      ]);

      await get().syncPendingItems();
    })().catch(e => console.error('[syncFromRemote]', e));

    try {
      await pulling;
    } finally {
      pulling = null;
    }
  },

  checkConnection: async () => {
    const status = await checkRemoteConnection();
    set({ dbStatus: status });
  },
}));

/** Versión en memoria de un recurso encolado sin snapshot (colas antiguas). */
function currentResource(state: AppState, type: 'game' | 'player' | 'match' | 'achievement', id: string): unknown {
  switch (type) {
    case 'game': return state.games.find(g => g.id === id);
    case 'player': return state.players.find(p => p.id === id);
    case 'match': return state.matches.find(m => m.id === id);
    case 'achievement': return state.playerAchievements.find(a => achievementKey(a) === id);
  }
}
