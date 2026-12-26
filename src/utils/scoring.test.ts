import { describe, it, expect } from 'vitest';
import { computeTotal, leaders, matchCategories, sameScores, withScore } from './scoring';
import { buildDuelPadCategories } from './duelPad';
import type { Game, ScoreCategory } from '../types';

const game = (name: string, categories: ScoreCategory[], type: 'simple' | 'complex' = 'complex'): Game => ({
  id: name, name, types: [], isExpansion: false, expansionIds: [], createdAt: '2026-01-01T00:00:00Z',
  scoringTemplate: { type, categories },
});

describe('matchCategories + computeTotal', () => {
  it('una expansión de 7WD con categoría propia se ve y se suma', () => {
    const duel = game('7 Wonders Duel', buildDuelPadCategories());
    const exp = game('Mi expansión', [{ id: 'x1', name: 'Templos', metadata: 'general' }]);
    const cats = matchCategories(duel, [exp]);
    expect(cats.map((c) => c.id)).toContain('x1');
    expect(cats[cats.length - 1].id).toBe('total');
    expect(computeTotal(duel, cats, { civil: 5, x1: 3 })).toBe(8);
  });

  it('una categoría de 7WD sin metadato también suma', () => {
    const duel = game('7 Wonders Duel', [...buildDuelPadCategories(), { id: 'x', name: 'Extra' }]);
    expect(computeTotal(duel, matchCategories(duel, []), { x: 4 })).toBe(4);
  });

  it('plantilla simple con expansión simple no cuenta doble', () => {
    const base = game('Catan', [{ id: 'total', name: 'Total' }], 'simple');
    const exp = game('Navegantes', [{ id: 'total', name: 'Total' }], 'simple');
    expect(computeTotal(base, matchCategories(base, [exp]), { total: 10 })).toBe(10);
  });

  it('un juego complejo sin categorías se puntúa con un total', () => {
    const g = game('Vacío', []);
    expect(computeTotal(g, matchCategories(g, []), { total: 7 })).toBe(7);
  });

  it('admite negativos y puntuaciones vacías', () => {
    const g = game('7 Wonders', [{ id: 'mil', name: 'Militar' }, { id: 'civ', name: 'Civil' }]);
    let s = withScore({}, 'mil', -6);
    s = withScore(s, 'civ', 10);
    expect(computeTotal(g, matchCategories(g, []), s)).toBe(4);
    expect(withScore(s, 'mil', undefined)).toEqual({ civ: 10 });
  });
});

describe('leaders / sameScores', () => {
  it('detecta empates', () => {
    expect(leaders([{ playerId: 'a', total: 5 }, { playerId: 'b', total: 9 }, { playerId: 'c', total: 9 }])).toEqual(['b', 'c']);
  });
  it('vacío equivale a 0', () => {
    expect(sameScores({ a: 1, b: 0 }, { a: 1 })).toBe(true);
    expect(sameScores({ a: 1 }, { a: 2 })).toBe(false);
  });
});
