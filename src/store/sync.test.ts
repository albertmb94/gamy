import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { createClient, type Client } from '@libsql/client';

/**
 * Sincronización de extremo a extremo entre "dispositivos": cada uno tiene su
 * IndexedDB y su copia de los módulos, y todos comparten una base libSQL en
 * memoria que hace de Turso.
 */

let server: Client;
let online = true;

vi.mock('@libsql/client/web', () => ({
  createClient: () => ({
    execute: (q: string) => (online ? server.execute(q) : Promise.reject(new Error('offline'))),
    batch: (q: string[]) => (online ? server.batch(q, 'write') : Promise.reject(new Error('offline'))),
  }),
}));

async function device() {
  const idb = new IDBFactory();
  const boot = async () => {
    vi.resetModules();
    globalThis.indexedDB = idb;
    const { getDb } = await import('../db/localDb');
    await getDb(); // la conexión queda ligada a ESTE dispositivo
    const { useStore } = await import('./useStore');
    const { useRemigioStore } = await import('./useRemigioStore');
    await useStore.getState().loadFromLocalDb();
    await useRemigioStore.getState().load();
    return { main: useStore, remigio: useRemigioStore };
  };
  let app = await boot();
  return {
    get s() { return app.main.getState(); },
    get r() { return app.remigio.getState(); },
    sync: async () => {
      await app.main.getState().checkConnection();
      await app.main.getState().syncFromRemote();
      await app.remigio.getState().syncAll();
    },
    reload: async () => { app = await boot(); },
  };
}

/** Deja terminar las escrituras locales lanzadas sin await. */
const settle = () => new Promise((r) => setTimeout(r, 40));

const match = (gameId: string, ids: string[]) => ({
  gameId,
  date: '2026-06-01T10:00:00.000Z',
  playerIds: ids,
  activeExpansionIds: [],
  playerScores: ids.map((playerId, i) => ({ playerId, scores: { total: 10 - i }, total: 10 - i })),
  winnerId: ids[0],
});
const simpleGame = (name: string) => ({
  name,
  types: [],
  isExpansion: false,
  scoringTemplate: { type: 'simple' as const, categories: [{ id: 'total', name: 'Total' }] },
});
const remigioConfig = {
  name: 'Sábado', maxPlayers: 8, targetScore: 150, pricePerRound: 0.1, pricePerGame: 1, pricePerReentry: 1,
  playerNames: ['A', 'B', 'C'],
};

beforeEach(() => {
  vi.stubEnv('VITE_TURSO_DATABASE_URL', 'libsql://test');
  vi.stubEnv('VITE_TURSO_AUTH_TOKEN', 'test');
  online = true;
  server = createClient({ url: ':memory:' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  server.close();
});

describe('sincronización de la ludoteca', () => {
  it('una partida borrada no reaparece al recargar', async () => {
    const a = await device();
    const p = a.s.addPlayer('Ana', '#111')!;
    const g = a.s.addGame(simpleGame('Catan'))!;
    const m = a.s.addMatch(match(g, [p]));
    await settle();
    await a.sync();
    a.s.deleteMatch(m);
    await settle();
    await a.reload();
    await a.sync();
    expect(a.s.matches).toHaveLength(0);
    await a.reload();
    expect(a.s.matches).toHaveLength(0);
    expect((await server.execute('SELECT * FROM matches')).rows).toHaveLength(0);
  });

  it('ediciones y borrados llegan al otro dispositivo, y no vuelven', async () => {
    const a = await device();
    const p = a.s.addPlayer('Ana', '#111')!;
    const g = a.s.addGame(simpleGame('Catan'))!;
    const m = a.s.addMatch(match(g, [p]));
    await settle();
    await a.sync();

    const b = await device();
    await b.sync();
    expect(b.s.matches.map((x) => x.id)).toEqual([m]);

    a.s.updatePlayer(p, { name: 'Anabel' });
    a.s.deleteMatch(m);
    await settle();
    await a.sync();
    await b.sync();
    expect(b.s.players[0].name).toBe('Anabel');
    expect(b.s.matches).toHaveLength(0);

    await b.reload();
    await b.sync();
    await a.sync();
    expect(a.s.matches).toHaveLength(0);
    expect(b.s.matches).toHaveLength(0);
  });

  it('lo editado sin conexión se conserva y se sube al volver', async () => {
    const a = await device();
    const p = a.s.addPlayer('Ana', '#111')!;
    await settle();
    await a.sync();
    online = false;
    a.s.updatePlayer(p, { name: 'Anabel' });
    await settle();
    await a.sync();
    await a.reload();
    expect(a.s.players[0].name).toBe('Anabel');
    online = true;
    await a.sync();
    expect((await server.execute('SELECT name FROM players')).rows[0].name).toBe('Anabel');
    expect(a.s.pendingSyncQueue).toHaveLength(0);
  });

  it('los logros se sincronizan', async () => {
    const a = await device();
    const p = a.s.addPlayer('Ana', '#111')!;
    const g = a.s.addGame(simpleGame('Catan'))!;
    a.s.addMatch({ ...match(g, [p]), playerScores: [{ playerId: p, scores: { total: 120 }, total: 120 }] });
    await settle();
    await a.sync();
    const b = await device();
    await b.sync();
    expect(b.s.playerAchievements.map((x) => x.achievementId)).toContain('club_100');
  });

  it('el mismo jugador creado en dos dispositivos se fusiona sin perder puntos', async () => {
    const a = await device();
    const pa = a.s.addPlayer('Ana', '#111')!;
    const ga = a.s.addGame(simpleGame('Catan'))!;
    a.s.addMatch(match(ga, [pa]));
    await settle();
    const b = await device();
    await new Promise((r) => setTimeout(r, 5));
    const pb = b.s.addPlayer('ana', '#222')!;
    const gb = b.s.addGame(simpleGame('CATAN'))!;
    b.s.addMatch(match(gb, [pb]));
    await settle();
    for (const d of [a, b, a, b]) await d.sync();
    for (const d of [a, b]) {
      expect(d.s.players.filter((x) => x.name.toLowerCase() === 'ana')).toHaveLength(1);
      expect(d.s.games.filter((x) => x.name.toLowerCase() === 'catan')).toHaveLength(1);
      expect(d.s.matches).toHaveLength(2);
      const id = d.s.players.find((x) => x.name.toLowerCase() === 'ana')!.id;
      for (const m of d.s.matches) {
        expect(m).toMatchObject({ playerIds: [id], winnerId: id });
        expect(m.playerScores[0]).toMatchObject({ playerId: id, total: 10 });
      }
    }
  });

  it('migra una base remota creada por la versión anterior', async () => {
    await server.execute('CREATE TABLE players (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, avatar TEXT, created_at TEXT)');
    await server.execute("INSERT INTO players VALUES ('p1','Ana','#111',NULL,'2026-01-01T00:00:00.000Z')");
    const a = await device();
    await a.sync();
    expect(a.s.dbStatus).toBe('connected');
    expect(a.s.players.map((p) => p.name)).toEqual(['Ana']);
    a.s.updatePlayer('p1', { color: '#222' });
    await settle();
    await a.sync();
    expect((await server.execute('SELECT color, updated_at FROM players')).rows[0]).toMatchObject({ color: '#222' });
  });
});

describe('sincronización de Remigio', () => {
  it('rondas y borrados llegan al otro dispositivo', async () => {
    const a = await device();
    await a.sync();
    const id = a.r.create(remigioConfig);
    const [x, y, z] = a.r.sessions.find((s) => s.id === id)!.players;
    a.r.addRound(id, [{ playerId: x.id, points: 0 }, { playerId: y.id, points: 9 }, { playerId: z.id, points: 4 }]);
    a.r.addRound(id, [{ playerId: x.id, points: 5 }, { playerId: y.id, points: 0 }, { playerId: z.id, points: 4 }]);
    await settle();
    const b = await device();
    await b.sync();
    expect(b.r.sessions.find((s) => s.id === id)!.rounds).toHaveLength(2);

    a.r.remove(id);
    await settle();
    await b.sync();
    await b.reload();
    await b.sync();
    await a.sync();
    expect(a.r.sessions.some((s) => s.id === id)).toBe(false);
    expect(b.r.sessions.some((s) => s.id === id)).toBe(false);
  });

  it('cargar dos veces a la vez no duplica el histórico', async () => {
    vi.stubEnv('VITE_TURSO_DATABASE_URL', '');
    const a = await device();
    await a.reload();
    await Promise.all([a.r.load(), a.r.load()]);
    const ids = a.r.sessions.map((s) => s.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('un dispositivo nuevo no resucita partidas históricas ya borradas', async () => {
    const a = await device();
    await a.sync();
    const historic = a.r.sessions.length;
    expect(historic).toBeGreaterThan(0);
    a.r.remove(a.r.sessions[0].id);
    await settle();
    const b = await device();
    await b.sync();
    expect(b.r.sessions).toHaveLength(historic - 1);
    await a.sync();
    expect(a.r.sessions).toHaveLength(historic - 1);
  });
});
