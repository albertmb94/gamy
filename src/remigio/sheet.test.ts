import { describe, expect, it } from 'vitest';
import { applyRound, buildSheet, createSession, editLastRound, getAccount, getBalance, targetIsOver } from './engine';
import { remigioSeed } from './seed';
import type { RemigioSession } from './types';

const play = (names: string[], rounds: number[][], target = 150): RemigioSession => {
  let s = createSession({
    name: 'x', maxPlayers: 8, targetScore: target,
    pricePerRound: 0.1, pricePerGame: 1, pricePerReentry: 0.5, playerNames: names,
  });
  for (const r of rounds) s = applyRound(s, s.players.map((p, i) => ({ playerId: p.id, points: r[i] })));
  return s;
};

describe('buildSheet', () => {
  it('la última fila coincide con el marcador guardado en las partidas históricas', () => {
    expect(remigioSeed.length).toBeGreaterThan(0);
    for (const session of remigioSeed) {
      const sheet = buildSheet(session);
      expect(sheet).toHaveLength(session.rounds.length);
      const last = sheet[sheet.length - 1];
      for (const p of session.players) {
        if (last?.cells[p.id]) expect(last.cells[p.id].total).toBe(p.current_score);
      }
    }
  });

  it('recuerda con cuántos puntos se pasó quien se reengancha', () => {
    const s = play(['Ana', 'Bruno', 'Carla'], [[0, 100, 40], [30, 60, 0]]);
    const [ana, bruno] = s.players;
    const [first, second] = buildSheet(s);
    expect(first.cells[ana.id]).toEqual({ points: 0, total: 0, reentryFrom: undefined, won: true });
    expect(second.cells[bruno.id]).toMatchObject({ points: 60, total: 40, reentryFrom: 160, won: false });
  });

  it('una partida sin rondas da una hoja vacía', () => {
    expect(buildSheet(play(['Ana', 'Bruno'], []))).toEqual([]);
  });
});

describe('llegar justo al objetivo', () => {
  const rounds = [[0, 100, 40], [30, 50, 0]];
  /** Como la guardaba la app antigua: con 150 se seguía dentro y sin marca. */
  const old = (): RemigioSession => {
    const s = createSession({
      name: 'x', maxPlayers: 8, targetScore: 150,
      pricePerRound: 0.1, pricePerGame: 1, pricePerReentry: 0.5, playerNames: ['Ana', 'Bruno', 'Carla'],
    });
    const played = rounds.reduce(
      (acc, r) => applyRound(acc, acc.players.map((p, i) => ({ playerId: p.id, points: r[i] }))),
      { ...s, target_is_over: false } as RemigioSession,
    );
    delete played.target_is_over;
    return played;
  };

  it('150 exactos ya es reenganche; 149, no', () => {
    const [, bruno] = play(['Ana', 'Bruno', 'Carla'], rounds).players;
    expect(bruno).toMatchObject({ current_score: 40, reentry_count: 1, status: 'active' });
    const [, almost] = play(['Ana', 'Bruno', 'Carla'], [[0, 100, 40], [30, 49, 0]]).players;
    expect(almost).toMatchObject({ current_score: 149, reentry_count: 0 });
  });

  it('con dos jugadores, 150 exactos elimina y termina la partida', () => {
    const s = play(['Ana', 'Bruno'], [[0, 150]]);
    expect(s.status).toBe('finished');
    expect(s.winner_id).toBe(s.players[0].id);
  });

  it('una partida antigua con un 150 conserva su hoja, también al corregirla o seguirla', () => {
    const s = old();
    const bruno = s.players[1].id;
    expect(targetIsOver(s)).toBe(false);
    expect(buildSheet(s)[1].cells[bruno]).toMatchObject({ total: 150, reentryFrom: undefined });
    const again = editLastRound(s, s.players.map((p, i) => ({ playerId: p.id, points: rounds[1][i] })));
    expect(again.players[1]).toMatchObject({ current_score: 150, reentry_count: 0 });
    const more = applyRound(s, s.players.map((p, i) => ({ playerId: p.id, points: [5, 0, 5][i] })));
    expect(more.target_is_over).toBe(false);
    expect(buildSheet(more).at(-1)!.cells[bruno].total).toBe(more.players[1].current_score);
  });

  it('una partida antigua sin ningún 150 sigue ya con la regla nueva', () => {
    const s = play(['Ana', 'Bruno', 'Carla'], [[0, 100, 40]]);
    delete s.target_is_over;
    const next = applyRound(s, s.players.map((p, i) => ({ playerId: p.id, points: [30, 50, 0][i] })));
    expect(next.players[1].reentry_count).toBe(1);
  });
});

describe('getAccount', () => {
  it('el desglose suma el saldo de cada jugador', () => {
    const finished = play(['Ana', 'Bruno', 'Carla'], [[0, 100, 40], [30, 60, 0], [0, 120, 120]]);
    expect(finished.status).toBe('finished');
    for (const session of [finished, ...remigioSeed]) {
      for (const p of session.players) {
        const a = getAccount(session, p.id);
        expect(a.roundsWon + a.roundsLost + a.game + a.reentries).toBeCloseTo(getBalance(session, p.id), 6);
      }
    }
  });
});
