import type { Game, PlayerScore, ScoreCategory } from '../types';
import { computeDuelTotal, isDuelPadGame, mergeCategoriesById, orderedDuelCategories } from './duelPad';

export type Scores = Record<string, number>;

/**
 * Categorías que puntúan en una partida: las del juego más las de sus
 * expansiones activas. ÚNICA fuente para pintar casillas y para sumar, así el
 * total nunca incluye filas invisibles ni ignora filas visibles.
 */
export function matchCategories(game: Game, expansions: (Game | undefined)[]): ScoreCategory[] {
  const merged = mergeCategoriesById(
    game.scoringTemplate.categories,
    ...expansions.map((e) => e?.scoringTemplate.categories ?? []),
  );
  if (isDuelPadGame(game)) {
    return orderedDuelCategories({
      name: game.name,
      scoringTemplate: { ...game.scoringTemplate, categories: merged },
    });
  }
  return merged.length > 0 ? merged : [{ id: 'total', name: 'Total' }];
}

export function computeTotal(game: Game, categories: ScoreCategory[], scores: Scores): number {
  if (isDuelPadGame(game)) return computeDuelTotal(categories, scores);
  return categories.reduce(
    // La fila Total de 7WD es calculada: sumarla contaría doble.
    (sum, c) => (c.metadata === 'wonder_total' ? sum : sum + (scores[c.id] || 0)),
    0,
  );
}

export function withScore(scores: Scores | undefined, catId: string, value: number | undefined): Scores {
  const next = { ...scores };
  if (value === undefined) delete next[catId];
  else next[catId] = value;
  return next;
}

/** Jugadores empatados en cabeza, en el orden recibido. */
export function leaders(rows: Pick<PlayerScore, 'playerId' | 'total'>[]): string[] {
  const max = Math.max(...rows.map((r) => r.total));
  return rows.filter((r) => r.total === max).map((r) => r.playerId);
}

export function sameScores(a: Scores, b: Scores): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] || 0) === (b[k] || 0));
}
