import { v4 as uuid } from 'uuid';
import {
  RemigioSession,
  RemigioPlayer,
  RemigioSettlement,
  RemigioTransaction,
} from './types';

export interface NewSessionConfig {
  name: string;
  maxPlayers: number;
  targetScore: number;
  pricePerRound: number;
  pricePerGame: number;
  pricePerReentry: number;
  playerNames: string[];
}

export function createSession(config: NewSessionConfig): RemigioSession {
  const names = config.playerNames.map((n) => n.trim()).filter((n) => n !== '');
  if (names.length < 2) {
    throw new Error('Añade al menos 2 jugadores');
  }

  const players: RemigioPlayer[] = names.map((name, index) => ({
    id: uuid(),
    guest_name: name,
    current_score: 0,
    status: 'active',
    reentry_count: 0,
    total_rounds_won: 0,
    position: index + 1,
  }));

  return {
    id: uuid(),
    name: config.name.trim() || 'Partida de Remigio',
    status: 'waiting',
    max_players: config.maxPlayers,
    target_score: config.targetScore,
    target_is_over: true,
    price_per_round: config.pricePerRound,
    price_per_game: config.pricePerGame,
    price_per_reentry: config.pricePerReentry,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    players,
    rounds: [],
    transactions: [],
    synced: false,
  };
}

function clone(session: RemigioSession): RemigioSession {
  return JSON.parse(JSON.stringify(session));
}

/**
 * ¿Llegar justo al objetivo (150) ya es pasarse? Es la regla de la casa, pero
 * hasta diciembre de 2026 la app solo contaba a partir de 151. Una partida de
 * entonces en la que alguien se quedó en 150 exactos conserva aquella regla:
 * con la nueva, su hoja no cuadraría con el marcador ni los pagos guardados.
 */
export function targetIsOver(session: RemigioSession): boolean {
  if (session.target_is_over !== undefined) return session.target_is_over;
  let state = getInitialSessionState({ ...session, target_is_over: false });
  for (const round of session.rounds) {
    state = replayRound(state, round);
    if (state.players.some((p) => p.current_score === session.target_score)) return false;
  }
  return true;
}

export interface ApplyRoundOptions {
  /** Desempata a favor de este jugador si comparte la puntuación más baja. */
  preferredWinnerId?: string;
  /** Conserva identidad y fecha al recalcular una ronda ya registrada. */
  roundId?: string;
  completedAt?: string;
}

/**
 * Aplica una ronda a la partida y devuelve una nueva sesión con:
 * - puntuaciones acumuladas y rondas ganadas actualizadas
 * - transacciones de pago por ronda
 * - reenganches / eliminaciones según el objetivo
 * - detección de ganador y pagos finales
 *
 * Réplica de la lógica de `addRound` de brisca-app (server action).
 */
export function applyRound(
  prev: RemigioSession,
  roundPoints: { playerId: string; points: number }[],
  options: ApplyRoundOptions = {},
): RemigioSession {
  if (prev.status === 'finished') return prev;
  const session = clone(prev);
  session.target_is_over = targetIsOver(prev);
  const now = options.completedAt ?? new Date().toISOString();
  const game = session;

  // Solo jugadores activos participan.
  const activePoints = roundPoints.filter((rp) =>
    session.players.some((p) => p.id === rp.playerId && p.status === 'active'),
  );
  if (activePoints.length === 0) return prev;

  // Gana la ronda quien menos puntos obtiene.
  const lowest = Math.min(...activePoints.map((rp) => rp.points));
  const winners = activePoints.filter((rp) => rp.points === lowest);
  const winner = winners.find((rp) => rp.playerId === options.preferredWinnerId) ?? winners[0];

  const roundNumber = session.rounds.length + 1;
  const roundId = options.roundId ?? uuid();

  session.rounds.push({
    id: roundId,
    round_number: roundNumber,
    winner_id: winner.playerId,
    completed_at: now,
    scores: activePoints.map((rp) => ({
      id: uuid(),
      game_player_id: rp.playerId,
      points: rp.points,
    })),
  });

  // Añadir una ronda pone la partida "en juego" (normaliza waiting/paused
  // legacy con rondas, y pausa → reanudación implícita al registrar ronda).
  if (session.status !== 'finished') {
    session.status = 'in_progress';
  }

  // Acumular puntuaciones y rondas ganadas.
  for (const rp of activePoints) {
    const player = session.players.find((p) => p.id === rp.playerId);
    if (!player) continue;
    player.current_score += rp.points;
    if (rp.playerId === winner.playerId) player.total_rounds_won += 1;
  }

  // Pagos por ronda: perdedores pagan al ganador.
  const losers = activePoints.filter((rp) => rp.playerId !== winner.playerId);
  for (const loser of losers) {
    session.transactions.push({
      id: uuid(),
      game_player_id: loser.playerId,
      recipient_id: winner.playerId,
      type: 'round_payment',
      amount: game.price_per_round,
      round_number: roundNumber,
      created_at: now,
    });
  }

  // Procesar reenganches / eliminaciones.
  const isOver = (p: RemigioPlayer) =>
    session.target_is_over ? p.current_score >= game.target_score : p.current_score > game.target_score;
  const alivePlayers = session.players.filter(
    (p) => p.status === 'active' && !isOver(p),
  );
  const overTarget = session.players.filter(
    (p) => p.status === 'active' && isOver(p),
  );

  // Liquida la partida a favor del jugador indicado: pagos de partida y
  // reenganches del resto.
  const settleWinner = (winnerPlayer: RemigioPlayer) => {
    winnerPlayer.status = 'winner';
    session.status = 'finished';
    session.ended_at = now;
    session.winner_id = winnerPlayer.id;

    for (const player of session.players) {
      if (player.id === winnerPlayer.id) continue;
      session.transactions.push({
        id: uuid(),
        game_player_id: player.id,
        recipient_id: winnerPlayer.id,
        type: 'game_payment',
        amount: game.price_per_game,
        created_at: now,
      });
      if (player.reentry_count > 0) {
        session.transactions.push({
          id: uuid(),
          game_player_id: player.id,
          recipient_id: winnerPlayer.id,
          type: 'reentry_payment',
          amount: game.price_per_reentry * player.reentry_count,
          created_at: now,
        });
      }
    }
  };

  if (overTarget.length > 0 && alivePlayers.length === 0) {
    // Caso límite: TODOS los activos se pasan del objetivo en la misma ronda.
    // Eliminarlos a todos dejaría una partida zombi sin ganador ni salida por
    // UI, así que gana quien tenga MENOS puntos acumulados y se finaliza.
    const bestPlayer = overTarget.reduce((min, p) =>
      p.current_score < min.current_score ? p : min,
    );
    for (const player of overTarget) player.status = 'eliminated';
    settleWinner(bestPlayer);
  } else {
    for (const player of overTarget) {
      if (alivePlayers.length >= 2) {
        const maxAliveScore = Math.max(...alivePlayers.map((p) => p.current_score));
        player.current_score = maxAliveScore;
        player.reentry_count += 1;
      } else {
        player.status = 'eliminated';
      }
    }

    // Verificar victoria: queda 1 jugador activo dentro del objetivo.
    const finalAlive = session.players.filter(
      (p) => !isOver(p) && p.status === 'active',
    );

    if (finalAlive.length === 1) {
      settleWinner(finalAlive[0]);
    }
  }

  session.synced = false;
  session.updated_at = new Date().toISOString();
  return session;
}

/** Redondea a céntimos: 0.1 + 0.2 no debe dejar un saldo de 0.00000004 €. */
const cents = (n: number): number => Math.round(n * 100) / 100 || 0;

export function getBalance(session: RemigioSession, playerId: string): number {
  const received = session.transactions
    .filter((t) => t.recipient_id === playerId)
    .reduce((sum, t) => sum + (t.amount || 0), 0);
  const paid = session.transactions
    .filter((t) => t.game_player_id === playerId)
    .reduce((sum, t) => sum + (t.amount || 0), 0);
  return cents(received - paid);
}

/** Saldo contando solo los pagos de ronda (sin partida ni reenganches). */
export function getRoundBalance(session: RemigioSession, playerId: string): number {
  return getBalance({ ...session, transactions: session.transactions.filter((t) => t.type === 'round_payment') }, playerId);
}

export function getSettlements(session: RemigioSession): RemigioSettlement[] {
  return session.players.map((player) => {
    const paid = session.transactions
      .filter((t) => t.game_player_id === player.id)
      .reduce((sum, t) => sum + (t.amount || 0), 0);
    const received = session.transactions
      .filter((t) => t.recipient_id === player.id)
      .reduce((sum, t) => sum + (t.amount || 0), 0);
    return { player, paid: cents(paid), received: cents(received), balance: cents(received - paid) };
  });
}

export function lastRound(session: RemigioSession) {
  if (session.rounds.length === 0) return null;
  return session.rounds.reduce((max, r) => (r.round_number > max.round_number ? r : max), session.rounds[0]);
}

/**
 * Reconstruye el estado inicial de una partida justo antes de que se
 * aplicara ninguna ronda. Conserva la configuración y los nombres de los
 * jugadores, pero reinicia puntuaciones, estados y transacciones.
 */
function getInitialSessionState(session: RemigioSession): RemigioSession {
  return {
    ...clone(session),
    target_is_over: targetIsOver(session),
    status: 'waiting',
    ended_at: undefined,
    winner_id: undefined,
    players: session.players.map((p) => ({
      ...p,
      current_score: 0,
      status: 'active' as const,
      reentry_count: 0,
      total_rounds_won: 0,
    })),
    rounds: [],
    transactions: [],
    synced: false,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Reconstruye la partida aplicando únicamente las rondas indicadas.
 * Útil para corregir errores de introducción recalculando todo el estado
 * desde el principio.
 */
export function replaySession(
  session: RemigioSession,
  rounds: RemigioSession['rounds'],
): RemigioSession {
  return rounds.reduce(replayRound, getInitialSessionState(session));
}

/** Vuelve a aplicar una ronda ya registrada, con su identidad y desempate. */
function replayRound(session: RemigioSession, round: RemigioSession['rounds'][number]): RemigioSession {
  return applyRound(
    session,
    round.scores.map((s) => ({ playerId: s.game_player_id, points: s.points })),
    { preferredWinnerId: round.winner_id, roundId: round.id, completedAt: round.completed_at },
  );
}

/**
 * Pasa una partida antigua a la regla de la casa (llegar justo al objetivo ya
 * es reenganche) repitiendo sus rondas. `null` si ya la sigue, o si con ella
 * la partida habría acabado antes y se perderían rondas jugadas.
 */
export function withTargetOver(prev: RemigioSession): RemigioSession | null {
  if (targetIsOver(prev)) return null;
  const next = replaySession({ ...prev, target_is_over: true }, prev.rounds);
  if (next.rounds.length !== prev.rounds.length || (prev.status === 'finished') !== (next.status === 'finished')) return null;
  return next.status === 'finished' ? next : { ...next, status: prev.status };
}

export interface SheetCell {
  points: number;
  /** Acumulado tras la ronda (ya corregido si hubo reenganche). */
  total: number;
  /** Se pasó del objetivo y volvió con `total`. */
  reentered: boolean;
  won: boolean;
  /** Saldo en euros de las rondas jugadas hasta aquí, sin el cierre final. */
  balance: number;
}

export interface SheetRow {
  id: string;
  number: number;
  /** Por id de jugador; sin entrada = no jugó esa ronda. */
  cells: Record<string, SheetCell>;
}

/** Celdas de una ronda comparando la partida antes y después de aplicarla. */
export function sheetRow(before: RemigioSession, after: RemigioSession): SheetRow {
  const round = after.rounds[after.rounds.length - 1];
  const cells: Record<string, SheetCell> = {};
  for (const { game_player_id: id, points } of round.scores) {
    const prev = before.players.find((p) => p.id === id);
    const next = after.players.find((p) => p.id === id);
    if (!prev || !next) continue;
    cells[id] = {
      points,
      total: next.current_score,
      reentered: next.reentry_count > prev.reentry_count,
      won: round.winner_id === id,
      balance: getRoundBalance(after, id),
    };
  }
  return { id: round.id, number: round.round_number, cells };
}

/**
 * La hoja de la partida, ronda a ronda. La sesión solo guarda el marcador
 * final, así que los acumulados intermedios se obtienen repitiendo la partida.
 */
export function buildSheet(session: RemigioSession): SheetRow[] {
  const rows: SheetRow[] = [];
  let state = getInitialSessionState(session);
  for (const round of session.rounds) {
    const next = replayRound(state, round);
    if (next === state) continue;
    rows.push(sheetRow(state, next));
    state = next;
  }
  return rows;
}

export interface RemigioPrices {
  round: number;
  game: number;
  reentry: number;
}

export const getPrices = (s: RemigioSession): RemigioPrices => ({
  round: s.price_per_round,
  game: s.price_per_game,
  reentry: s.price_per_reentry,
});

export const playsForMoney = (s: RemigioSession): boolean => Object.values(getPrices(s)).some((p) => p > 0);

/** Precios de la última partida jugada con dinero; las partidas se sincronizan, así que valen en cualquier dispositivo. */
export function lastPrices(sessions: RemigioSession[]): RemigioPrices | null {
  const last = sessions.filter(playsForMoney).reduce<RemigioSession | null>(
    (max, s) => (!max || s.created_at > max.created_at ? s : max), null);
  return last && getPrices(last);
}

/**
 * Cambia los precios de una partida, aunque haya terminado. Los pagos se
 * apuntan siempre (a 0 € si no había precio), así que basta con ponerles el
 * importe: puntos, rondas y ganador no se tocan.
 */
export function setPrices(prev: RemigioSession, prices: RemigioPrices): RemigioSession {
  const session = clone(prev);
  session.price_per_round = prices.round;
  session.price_per_game = prices.game;
  session.price_per_reentry = prices.reentry;
  for (const t of session.transactions) {
    if (t.type === 'round_payment') t.amount = prices.round;
    else if (t.type === 'game_payment') t.amount = prices.game;
    else t.amount = cents(prices.reentry * (session.players.find((p) => p.id === t.game_player_id)?.reentry_count ?? 0));
  }
  session.synced = false;
  session.updated_at = new Date().toISOString();
  return session;
}

export interface RemigioTransfer {
  from: string;
  to: string;
  amount: number;
}

/** Los menos pagos posibles, a ojo: quien más debe paga a quien más cobra. */
export function settleUp(session: RemigioSession): RemigioTransfer[] {
  const left = session.players.map((p) => ({ id: p.id, cents: Math.round(getBalance(session, p.id) * 100) }));
  const transfers: RemigioTransfer[] = [];
  for (;;) {
    const debtor = left.reduce((min, p) => (p.cents < min.cents ? p : min));
    const creditor = left.reduce((max, p) => (p.cents > max.cents ? p : max));
    const amount = Math.min(-debtor.cents, creditor.cents);
    if (amount <= 0) return transfers;
    transfers.push({ from: debtor.id, to: creditor.id, amount: amount / 100 });
    debtor.cents += amount;
    creditor.cents -= amount;
  }
}

export interface RemigioAccount {
  roundsWon: number;
  roundsLost: number;
  /** Lo que se paga al terminar: la última ronda, los reenganches y la partida. */
  game: number;
  total: number;
}

/**
 * Desglose en euros de un jugador; las columnas suman `total`, que coincide con
 * `getBalance`. Al terminar, la última ronda se cuenta en `game` y no en las de
 * rondas, para no contarla dos veces.
 */
export function getAccount(session: RemigioSession, playerId: string): RemigioAccount {
  const net = (match: (t: RemigioTransaction) => boolean) =>
    cents(
      session.transactions.filter(match).reduce((sum, t) => {
        if (t.recipient_id === playerId) return sum + (t.amount || 0);
        return t.game_player_id === playerId ? sum - (t.amount || 0) : sum;
      }, 0),
    );
  const closing = session.status === 'finished' ? lastRound(session)?.round_number : undefined;
  const isRound = (t: RemigioTransaction) =>
    t.type === 'round_payment' && (closing === undefined || t.round_number !== closing);
  return {
    roundsWon: net((t) => isRound(t) && t.recipient_id === playerId),
    roundsLost: net((t) => isRound(t) && t.recipient_id !== playerId),
    game: net((t) => !isRound(t)),
    total: getBalance(session, playerId),
  };
}

/**
 * Sustituye la última ronda por unos nuevos puntos y recalcula toda la
 * partida desde el principio. Devuelve la sesión tal quedaría con la
 * corrección aplicada.
 */
export function editLastRound(
  prev: RemigioSession,
  newPoints: { playerId: string; points: number }[],
  winnerId?: string,
): RemigioSession {
  if (prev.rounds.length === 0) return clone(prev);
  const last = prev.rounds[prev.rounds.length - 1];
  const rebuilt = replaySession(prev, prev.rounds.slice(0, -1));
  const next = applyRound(rebuilt, newPoints, {
    preferredWinnerId: winnerId ?? last.winner_id,
    roundId: last.id,
    completedAt: last.completed_at,
  });
  // Corregir una ronda no reanuda por sí solo una partida pausada.
  return prev.status === 'paused' && next.status !== 'finished' ? { ...next, status: 'paused' } : next;
}

export function transactionLabel(t: RemigioTransaction): string {
  switch (t.type) {
    case 'round_payment':
      return `Ronda ${t.round_number}`;
    case 'game_payment':
      return 'Partida';
    case 'reentry_payment':
      return 'Reenganche';
    default:
      return t.type;
  }
}

export function statusLabel(status: RemigioSession['status']): string {
  switch (status) {
    case 'waiting':
      return 'En espera';
    case 'in_progress':
      return 'En juego';
    case 'paused':
      return 'Pausada';
    case 'finished':
      return 'Finalizada';
    default:
      return status;
  }
}

/**
 * Fase "de juego" normalizada, fuente ÚNICA para la UI (pantalla y lista).
 * Absorbe estados legacy: una partida `waiting` con rondas ya introducidas
 * se trata como `in_progress`.
 */
export function sessionPhase(session: RemigioSession): RemigioSession['status'] {
  if (session.status === 'finished') return 'finished';
  if (session.status === 'paused') return 'paused';
  if (session.status === 'in_progress') return 'in_progress';
  // Legacy: waiting con rondas = en juego.
  if (session.rounds.length > 0) return 'in_progress';
  return 'waiting';
}
