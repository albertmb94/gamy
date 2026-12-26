import type { Game } from '../types';

export const GAME_EMOJIS: Record<string, string> = {
  'Estrategia': '♟️', 'Cartas': '🃏', 'Filler': '⚡', 'Cooperativo': '🤝',
  'Dados': '🎲', 'Puzzle': '🧩', 'Construcción': '🏗️', 'Negociación': '🤝',
  'Destreza': '🎯', 'Familiar': '👨‍👩‍👧‍👦', 'Abstracto': '🔷', 'Duel': '⚔️',
};

/** El tipo es opcional al crear un juego: nunca asumir que `types[0]` existe. */
export function gameEmoji(game?: Pick<Game, 'types'>): string {
  return GAME_EMOJIS[game?.types[0] ?? ''] ?? '🎲';
}
