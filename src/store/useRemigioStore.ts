import { create } from 'zustand';
import { RemigioSession } from '../remigio/types';
import { applyRound, createSession, editLastRound, setPrices, withTargetOver, NewSessionConfig, RemigioPrices } from '../remigio/engine';
import {
  loadRemigioSessions,
  saveRemigioSession,
  deleteRemigioSession,
  importRemigioSeedOnce,
  getRemigioTombstones,
  updateRemigioTombstones,
  isRemigioSeedImported,
  markRemigioSeedImported,
} from '../db/localDb';
import { syncItemToRemote, fetchRemoteRemigio, normalizeSessionDates, canPullRemote } from '../db/turso';
import { mergeRemigio } from '../db/merge';

export type RemigioScreen = 'list' | 'new' | 'session' | 'settings';

interface RemigioState {
  sessions: RemigioSession[];
  hydrated: boolean;

  // Navegación del módulo Remigio (overlay a pantalla completa).
  open: boolean;
  screen: RemigioScreen;
  activeSessionId: string | null;

  load: () => Promise<void>;
  syncAll: () => Promise<void>;
  openModule: () => void;
  closeModule: () => void;
  goList: () => void;
  goNew: () => void;
  goSettings: () => void;
  openSession: (id: string) => void;

  create: (config: NewSessionConfig) => string;
  /** `winnerId` desempata si varios jugadores comparten la puntuación mínima. */
  addRound: (sessionId: string, points: { playerId: string; points: number }[], winnerId?: string) => void;
  updateLastRound: (sessionId: string, points: { playerId: string; points: number }[], winnerId?: string) => void;
  setStatus: (sessionId: string, status: RemigioSession['status']) => void;
  setPrices: (sessionId: string, prices: RemigioPrices) => void;
  /** Rehace una partida antigua contando el objetivo exacto como reenganche. */
  applyTargetRule: (sessionId: string) => void;
  remove: (id: string) => void;
}

function sortByDate(sessions: RemigioSession[]) {
  return [...sessions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export const useRemigioStore = create<RemigioState>()((set, get) => {
  // Mutex: evita doble sincronización simultánea (load() y el efecto de App
  // pueden invocar syncAll casi al mismo tiempo).
  let syncing = false;

  // Las subidas van en fila: dos rondas seguidas no pueden llegar al remoto en
  // orden inverso, ni un borrado adelantarse a la subida que lo precede.
  let remoteQueue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = remoteQueue.then(job, job);
    remoteQueue = run.catch(() => {});
    return run;
  };

  // Sube la versión ACTUAL de la partida y la marca como sincronizada, salvo
  // que haya cambiado mientras viajaba. Sin conexión queda `synced:false` y se
  // reintenta en syncAll.
  const push = (id: string) =>
    enqueue(async () => {
      const session = get().sessions.find((s) => s.id === id);
      if (!session || session.synced) return;
      if (!(await syncItemToRemote('remigio', session, false))) return;
      const current = get().sessions.find((s) => s.id === id);
      if (current !== session) return;
      const synced = { ...session, synced: true };
      set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? synced : x)) }));
      await saveRemigioSession(synced);
    }).catch((e) => console.error('Error syncing remigio session:', e));

  const persistAndPush = (session: RemigioSession) => {
    saveRemigioSession(session).catch((e) => console.error('Error saving remigio session:', e));
    push(session.id);
  };

  // Borra en el remoto (que deja su propia lápida para el resto de
  // dispositivos) y, solo entonces, olvida la lápida local.
  const pushDelete = (id: string) =>
    enqueue(async () => {
      if (await syncItemToRemote('remigio', { id }, true)) await updateRemigioTombstones({ remove: [id] });
    }).catch((e) => console.error('Error deleting remote remigio session:', e));

  // Partidas históricas de brisca-app, una sola vez por dispositivo. El import
  // es dinámico para no cargar ~1800 líneas si no hacen falta.
  const importSeed = async () => {
    const { remigioSeed } = await import('../remigio/seed');
    await importRemigioSeedOnce(remigioSeed.map(normalizeSessionDates));
    const stored = (await loadRemigioSessions()).map(normalizeSessionDates);
    set((s) => {
      const known = new Set(s.sessions.map((x) => x.id));
      return { sessions: sortByDate([...s.sessions, ...stored.filter((x) => !known.has(x.id))]) };
    });
  };

  const doSyncAll = async () => {
    const remote = await fetchRemoteRemigio();
    // Fallo de red/credenciales: NO confundir con remoto vacío. Se conservan
    // el estado local y los pendientes para reintentar después.
    if (remote === null) return;

    // En un dispositivo nuevo el remoto manda: importar el histórico encima
    // devolvería a la vida partidas que ya se habían borrado.
    if (!(await isRemigioSeedImported())) {
      if (remote.sessions.length === 0 && remote.deleted.size === 0) await importSeed();
      else await markRemigioSeedImported();
    }

    const pendingDeletes = await getRemigioTombstones();
    const before = new Set<unknown>(get().sessions);
    const { merged, removed } = mergeRemigio(
      get().sessions,
      remote.sessions,
      new Set([...pendingDeletes, ...remote.deleted]),
    );
    const sessions = sortByDate(merged);
    set({ sessions });
    await Promise.all([
      ...sessions.filter((s) => !before.has(s)).map((s) => saveRemigioSession(s)),
      ...removed.map((id) => deleteRemigioSession(id)),
    ]);

    await Promise.all([
      ...sessions.filter((s) => !s.synced).map((s) => push(s.id)),
      ...pendingDeletes.map((id) => pushDelete(id)),
    ]);
  };

  return {
    sessions: [],
    hydrated: false,
    open: false,
    screen: 'list',
    activeSessionId: null,

    load: async () => {
      // La carga normaliza fechas: instalaciones previas tienen valores sin zona.
      const loaded = await loadRemigioSessions();
      set({ sessions: sortByDate(loaded.map(normalizeSessionDates)) });
      // Con remoto, el histórico se decide en syncAll (ver doSyncAll).
      if (!canPullRemote()) {
        await importSeed().catch((e) => console.error('Error importing remigio seed:', e));
      }
      set({ hydrated: true });
    },

    // Sincronización bidireccional con Turso: descarga lo remoto, fusiona por
    // last-write-wins (updated_at) y sube lo local pendiente y los borrados.
    // Nunca antes de hidratar: pisaría cambios locales aún sin leer.
    syncAll: async () => {
      if (syncing || !get().hydrated) return;
      if (!canPullRemote()) {
        // Backend intermedio: no hay descarga, solo subir lo pendiente.
        get().sessions.filter((s) => !s.synced).forEach((s) => push(s.id));
        return;
      }
      syncing = true;
      try {
        await doSyncAll();
      } catch (e) {
        console.error('Error syncing remigio sessions:', e);
      } finally {
        syncing = false;
      }
    },

    openModule: () => set({ open: true, screen: 'list', activeSessionId: null }),
    closeModule: () => set({ open: false }),
    goList: () => set({ screen: 'list', activeSessionId: null }),
    goNew: () => set({ screen: 'new' }),
    goSettings: () => set({ screen: 'settings', activeSessionId: null }),
    openSession: (id) => set({ screen: 'session', activeSessionId: id }),

    create: (config) => {
      const session = createSession(config);
      set((s) => ({ sessions: [session, ...s.sessions] }));
      persistAndPush(session);
      return session.id;
    },

    addRound: (sessionId, points, winnerId) => {
      let updated: RemigioSession | null = null;
      set((s) => {
        const sessions = s.sessions.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const next = applyRound(sess, points, { preferredWinnerId: winnerId });
          if (next !== sess) updated = next;
          return next;
        });
        return { sessions };
      });
      if (updated) persistAndPush(updated);
    },

    updateLastRound: (sessionId, points, winnerId) => {
      let updated: RemigioSession | null = null;
      set((s) => {
        const sessions = s.sessions.map((sess) => {
          if (sess.id !== sessionId) return sess;
          if (sess.rounds.length === 0) return sess; // nada que editar
          const next = editLastRound(sess, points, winnerId);
          if (next !== sess) updated = next;
          return next;
        });
        return { sessions };
      });
      if (updated) persistAndPush(updated);
    },

    setStatus: (sessionId, status) => {
      let updated: RemigioSession | null = null;
      set((s) => {
        const sessions = s.sessions.map((sess) => {
          if (sess.id !== sessionId) return sess;
          updated = { ...sess, status, synced: false, updated_at: new Date().toISOString() };
          return updated;
        });
        return { sessions };
      });
      if (updated) persistAndPush(updated);
    },

    setPrices: (sessionId, prices) => {
      const session = get().sessions.find((s) => s.id === sessionId);
      if (!session) return;
      const updated = setPrices(session, prices);
      set((s) => ({ sessions: s.sessions.map((x) => (x.id === sessionId ? updated : x)) }));
      persistAndPush(updated);
    },

    applyTargetRule: (sessionId) => {
      const session = get().sessions.find((s) => s.id === sessionId);
      const updated = session && withTargetOver(session);
      if (!updated) return;
      set((s) => ({ sessions: s.sessions.map((x) => (x.id === sessionId ? updated : x)) }));
      persistAndPush(updated);
    },

    remove: (id) => {
      set((s) => ({
        sessions: s.sessions.filter((sess) => sess.id !== id),
        activeSessionId: s.activeSessionId === id ? null : s.activeSessionId,
        screen: s.activeSessionId === id ? 'list' : s.screen,
      }));
      Promise.all([deleteRemigioSession(id), updateRemigioTombstones({ add: [id] })])
        .catch((e) => console.error('Error deleting remigio session:', e))
        .then(() => pushDelete(id));
    },
  };
});
