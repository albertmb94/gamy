import { normName } from '../db/merge';
import type { Game } from '../types';

/** Tapas ilustradas propias (public/images/covers) para juegos sin imagen. */
export const DRAWN_COVERS: Record<string, string> = {
  '7 wonders': '7-wonders',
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

/** Imágenes guardadas que son de otro juego: gana la tapa dibujada. */
const BORROWED: Record<string, string> = {
  '7 wonders': '/images/7wonders-duel.jpg',
};

/**
 * Portadas a probar, por orden: la que puso el usuario y, si no hay o falla,
 * la dibujada para ese nombre. Sin ninguna, se usa la tapa tipográfica.
 */
export function coverUrls(game?: Pick<Game, 'name' | 'imageUrl'>): string[] {
  if (!game) return [];
  const name = normName(game.name);
  const drawn = DRAWN_COVERS[name];
  const own = game.imageUrl === BORROWED[name] ? undefined : game.imageUrl;
  return [own, drawn && `/images/covers/${drawn}.svg`].filter((u): u is string => !!u);
}
