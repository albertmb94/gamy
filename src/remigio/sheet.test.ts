import { describe, expect, it } from 'vitest';
import { applyRound, buildSheet, createSession, getAccount, getBalance } from './engine';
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
