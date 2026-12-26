import { normName } from '../db/merge';
import type { Game } from '../types';

/** Tapas ilustradas propias (public/images/covers) para juegos sin imagen. */
export const DRAWN_COVERS: Record<string, string> = {
  agora: 'agora',
  bamboo: 'bamboo',
  'bizarre bid': 'bizarre-bid',
  'codex: naturalis': 'codex-naturalis',
  'dice forge': 'dice-forge',
  jenga: 'jenga',
  'la isla prohibida': 'la-isla-prohibida',
  'megacity: oceania': 'megacity-oceania',
  pantheon: 'pantheon',
  'ravensburger pokémon puzzle (1000 piezas)': 'puzzle-1000',
  saboteur: 'saboteur',
  'salton sea': 'salton-sea',
  'zombie kittens': 'zombie-kittens',
};

/**
 * Portadas a probar, por orden: la que puso el usuario y, si no hay o falla,
 * la dibujada para ese nombre. Sin ninguna, se usa la tapa tipográfica.
 */
export function coverUrls(game?: Pick<Game, 'name' | 'imageUrl'>): string[] {
  const drawn = game && DRAWN_COVERS[normName(game.name)];
  return [game?.imageUrl, drawn && `/images/covers/${drawn}.svg`].filter((u): u is string => !!u);
}
