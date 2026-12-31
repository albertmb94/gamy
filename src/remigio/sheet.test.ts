import { describe, expect, it } from 'vitest';
import {
  applyRound, buildSheet, createSession, editLastRound, getAccount, getBalance, lastPrices, setPrices, settleUp, targetIsOver, withTargetOver,
} from './engine';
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

  it('marca el reenganche y lleva el saldo ronda a ronda', () => {
    const s = play(['Ana', 'Bruno', 'Carla'], [[0, 100, 40], [30, 60, 0]]);
    const [ana, bruno] = s.players;
    const [first, second] = buildSheet(s);
    expect(first.cells[ana.id]).toEqual({ points: 0, total: 0, reentered: false, won: true, balance: 0.2 });
    expect(second.cells[bruno.id]).toMatchObject({ points: 60, total: 40, reentered: true, won: false, balance: -0.2 });
    expect(second.cells[ana.id].balance).toBe(0.1);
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
    expect(buildSheet(s)[1].cells[bruno]).toMatchObject({ total: 150, reentered: false });
    const again = editLastRound(s, s.players.map((p, i) => ({ playerId: p.id, points: rounds[1][i] })));
    expect(again.players[1]).toMatchObject({ current_score: 150, reentry_count: 0 });
    const more = applyRound(s, s.players.map((p, i) => ({ playerId: p.id, points: [5, 0, 5][i] })));
    expect(more.target_is_over).toBe(false);
    expect(buildSheet(more).at(-1)!.cells[bruno].total).toBe(more.players[1].current_score);
  });

  it('una partida antigua se puede pasar a la regla nueva sin perder rondas', () => {
    const s = { ...old(), status: 'paused' as const };
    const next = withTargetOver(s)!;
    expect(next.players[1]).toMatchObject({ current_score: 40, reentry_count: 1 });
    expect(next).toMatchObject({ id: s.id, status: 'paused', target_is_over: true, synced: false, created_at: s.created_at });
    expect(next.rounds.map((r) => [r.id, r.winner_id, r.completed_at])).toEqual(s.rounds.map((r) => [r.id, r.winner_id, r.completed_at]));
    expect(next.rounds.map((r) => r.scores.map((x) => x.points))).toEqual(rounds);
    for (const p of s.players) expect(getBalance(next, p.id)).toBe(getBalance(s, p.id));
    expect(withTargetOver(next)).toBeNull();
  });

  it('no la ofrece si la partida habría terminado antes', () => {
    let s: RemigioSession = { ...play(['Ana', 'Bruno'], []), target_is_over: false };
    for (const r of [[0, 150], [10, 0]]) s = applyRound(s, s.players.map((p, i) => ({ playerId: p.id, points: r[i] })));
    expect(s.rounds).toHaveLength(2);
    expect(withTargetOver(s)).toBeNull();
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
        expect(a.roundsWon + a.roundsLost + a.game).toBeCloseTo(getBalance(session, p.id), 6);
      }
    }
  });
});

describe('pago de la partida', () => {
  const rounds = [[0, 100, 40], [30, 60, 0], [0, 120, 120]];

  it('suma la última ronda y los reenganches a la partida', () => {
    // Bruno se reengancha una vez y gana Ana: 1 € por cabeza, 0,50 € y 0,10 € de la última ronda.
    const s = play(['Ana', 'Bruno', 'Carla'], rounds);
    expect(s.players.map((p) => getAccount(s, p.id))).toEqual([
      { roundsWon: 0.2, roundsLost: -0.1, game: 2.7, total: 2.8 },
      { roundsWon: 0, roundsLost: -0.2, game: -1.6, total: -1.8 },
      { roundsWon: 0.2, roundsLost: -0.1, game: -1.1, total: -1 },
    ]);
  });

  it('con todo a 10 céntimos, tres reenganches son 50 céntimos de partida', () => {
    const played = play(['Ana', 'Bruno', 'Carla'], [[0, 150, 0], [0, 150, 0], [0, 150, 0], [0, 150, 150]]);
    const s = setPrices(played, { round: 0.1, game: 0.1, reentry: 0.1 });
    expect(s.status).toBe('finished');
    expect(s.players[1].reentry_count).toBe(3);
    expect(getAccount(s, s.players[1].id)).toEqual({ roundsWon: 0, roundsLost: -0.3, game: -0.5, total: -0.8 });
  });

  it('en una partida en curso la última ronda sigue siendo una ronda más', () => {
    const s = play(['Ana', 'Bruno', 'Carla'], rounds.slice(0, 2));
    expect(s.players.map((p) => getAccount(s, p.id).game)).toEqual([0, 0, 0]);
  });

  it('las partidas históricas ya cerradas también cuentan su última ronda en la partida', () => {
    for (const s of remigioSeed.filter((x) => x.status === 'finished')) {
      const last = Math.max(...s.rounds.map((r) => r.round_number));
      const paid = s.transactions.filter((t) => t.type === 'round_payment' && t.round_number === last);
      expect(paid.length).toBeGreaterThan(0);
      for (const t of paid) {
        const own = s.transactions.filter((x) => x.game_player_id === t.game_player_id && (x.type !== 'round_payment' || x === t));
        expect(getAccount(s, t.game_player_id).game).toBeCloseTo(-own.reduce((sum, x) => sum + x.amount, 0), 6);
      }
    }
  });
});

describe('precios y pagos', () => {
  const rounds = [[0, 100, 40], [30, 60, 0], [0, 120, 120]];
  const free = { round: 0, game: 0, reentry: 0 };
  const prices = { round: 0.1, game: 1, reentry: 0.5 };

  it('poner precios a una partida ya jugada da lo mismo que haberla jugado con ellos', () => {
    const paid = play(['Ana', 'Bruno', 'Carla'], rounds);
    const later = setPrices(setPrices(paid, free), prices);
    expect(setPrices(paid, free).players.map((p) => getBalance(setPrices(paid, free), p.id))).toEqual([0, 0, 0]);
    expect(later.players).toEqual(paid.players);
    expect(later.winner_id).toBe(paid.winner_id);
    expect(later.synced).toBe(false);
    for (const p of paid.players) expect(getAccount(later, p.id)).toEqual(getAccount(paid, p.id));
  });

  it('las partidas históricas conservan sus cuentas al repetir sus propios precios', () => {
    for (const s of remigioSeed) {
      const same = setPrices(s, { round: s.price_per_round, game: s.price_per_game, reentry: s.price_per_reentry });
      for (const p of s.players) expect(getBalance(same, p.id)).toBe(getBalance(s, p.id));
    }
  });

  it('los pagos finales dejan a todos en paz', () => {
    for (const s of [play(['Ana', 'Bruno', 'Carla'], rounds), ...remigioSeed]) {
      const transfers = settleUp(s);
      expect(transfers.length).toBeLessThan(s.players.length);
      for (const p of s.players) {
        const net = transfers.reduce((sum, t) => sum + (t.to === p.id ? t.amount : 0) - (t.from === p.id ? t.amount : 0), 0);
        expect(net).toBeCloseTo(getBalance(s, p.id), 6);
      }
    }
  });

  it('propone los precios de la última partida con dinero', () => {
    const old = { ...play(['Ana', 'Bruno'], []), created_at: '2026-01-01T00:00:00Z' };
    const newest = { ...setPrices(old, free), created_at: '2026-02-01T00:00:00Z' };
    expect(lastPrices([newest, old])).toEqual(prices);
    expect(lastPrices([newest])).toBeNull();
  });
});
