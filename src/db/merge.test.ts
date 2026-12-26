import { describe, it, expect } from 'vitest';
import { deduplicateByName, mergeAchievements, mergeCollection, mergeRemigio, remapGames, remapMatches } from './merge';
import type { Game, MatchRecord } from '../types';

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';
const T2 = '2026-01-03T00:00:00.000Z';
const none = { pending: new Set<string>(), deleted: new Set<string>() };
type Row = { id: string; createdAt: string; updatedAt?: string; v?: string };

describe('mergeCollection', () => {
  it('un borrado pendiente de subir no resucita desde el remoto', () => {
    const r = mergeCollection<Row>([], [{ id: 'a', createdAt: T0 }], { ...none, deleted: new Set(['a']) });
    expect(r.merged).toEqual([]);
  });

  it('un registro borrado en otro dispositivo desaparece del local', () => {
    const r = mergeCollection<Row>([{ id: 'a', createdAt: T0 }], [], { ...none, deleted: new Set(['a']) });
    expect(r.merged).toEqual([]);
    expect(r.removed).toEqual(['a']);
  });

  it('la ausencia en el remoto no se interpreta como borrado', () => {
    const r = mergeCollection<Row>([{ id: 'a', createdAt: T0 }], [], none);
    expect(r.merged).toHaveLength(1);
  });

  it('una edición hecha en otro dispositivo llega al local', () => {
    const local: Row[] = [{ id: 'a', createdAt: T0, v: 'viejo' }];
    const remote: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T1, v: 'nuevo' }];
    expect(mergeCollection(local, remote, none).merged[0].v).toBe('nuevo');
  });

  it('una fila remota sin updated_at manda si no hay cambios locales pendientes', () => {
    const local: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T1, v: 'viejo' }];
    const remote: Row[] = [{ id: 'a', createdAt: T0, v: 'subido' }];
    expect(mergeCollection(local, remote, none).merged[0].v).toBe('subido');
  });

  it('protege la edición local pendiente', () => {
    const local: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T1, v: 'mio' }];
    const remote: Row[] = [{ id: 'a', createdAt: T0, v: 'remoto' }];
    const r = mergeCollection(local, remote, { ...none, pending: new Set(['a']) });
    expect(r.merged[0].v).toBe('mio');
    expect(r.superseded).toEqual([]);
  });

  it('una edición remota posterior supera a la local pendiente', () => {
    const local: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T1, v: 'mio' }];
    const remote: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T2, v: 'remoto' }];
    const r = mergeCollection(local, remote, { ...none, pending: new Set(['a']) });
    expect(r.merged[0].v).toBe('remoto');
    expect(r.superseded).toEqual(['a']);
  });

  it('reencola un local más nuevo que se quedó sin subir', () => {
    const local: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T2, v: 'mio' }];
    const remote: Row[] = [{ id: 'a', createdAt: T0, updatedAt: T1, v: 'remoto' }];
    const r = mergeCollection(local, remote, none);
    expect(r.merged[0].v).toBe('mio');
    expect(r.toPush).toHaveLength(1);
  });
});

describe('deduplicación y reasignación', () => {
  it('con tres duplicados todas las reasignaciones apuntan al superviviente', () => {
    const { kept, reassignments } = deduplicateByName([
      { id: 'a', name: 'Ana', createdAt: T0 },
      { id: 'b', name: ' ana ', createdAt: T1 },
      { id: 'c', name: 'ANA', createdAt: T2 },
    ]);
    expect(kept.map((k) => k.id)).toEqual(['c']);
    expect(Object.fromEntries(reassignments)).toEqual({ a: 'c', b: 'c' });
  });

  it('reasigna también puntuaciones, ganador, primer turno y expansiones', () => {
    const match: MatchRecord = {
      id: 'm', gameId: 'g1', date: T0, playerIds: ['p1', 'p2'], activeExpansionIds: ['e1'],
      playerScores: [
        { playerId: 'p1', scores: { total: 9 }, total: 9 },
        { playerId: 'p2', scores: { total: 4 }, total: 4 },
      ],
      winnerId: 'p1', firstPlayerId: 'p1', synced: true, createdAt: T0,
    };
    const [m] = remapMatches([match], new Map([['g1', 'g9'], ['e1', 'e9']]), new Map([['p1', 'p9']]));
    expect(m).toMatchObject({
      gameId: 'g9', activeExpansionIds: ['e9'], playerIds: ['p9', 'p2'], winnerId: 'p9', firstPlayerId: 'p9',
    });
    expect(m.playerScores[0]).toMatchObject({ playerId: 'p9', total: 9 });
  });

  it('conserva la referencia de lo que no cambia', () => {
    const match = { id: 'm', gameId: 'g', playerIds: [], activeExpansionIds: [], playerScores: [] } as unknown as MatchRecord;
    expect(remapMatches([match], new Map([['x', 'y']]), new Map())[0]).toBe(match);
  });

  it('las expansiones siguen a su juego base', () => {
    const exp = { id: 'e', baseGameId: 'g1', expansionIds: [] } as unknown as Game;
    expect(remapGames([exp], new Map([['g1', 'g2']]))[0].baseGameId).toBe('g2');
  });
});

describe('mergeAchievements / mergeRemigio', () => {
  it('no duplica logros por jugador', () => {
    const a = { achievementId: 'racha_3', playerId: 'p', unlockedAt: T1 };
    expect(mergeAchievements([a], [{ ...a, unlockedAt: T0 }])).toEqual([{ ...a, unlockedAt: T0 }]);
  });

  it('remigio: gana lo último y no vuelve lo borrado', () => {
    const local = [{ id: 'a', created_at: T0, updated_at: T1 }, { id: 'b', created_at: T0 }];
    const remote = [{ id: 'a', created_at: T0, updated_at: T2 }, { id: 'c', created_at: T0 }];
    const r = mergeRemigio(local, remote, new Set(['b', 'c']));
    expect(r.merged).toEqual([remote[0]]);
    expect(r.removed).toEqual(['b']);
  });
});
