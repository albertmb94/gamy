import { useEffect, useState } from 'react';
import type { Game } from '../types';
import { gameEmoji } from '../utils/gameVisuals';
import { GameCover } from './GameCover';

/**
 * Portada de un juego. Si no tiene imagen, o la URL falla, muestra la portada
 * generada (o solo el icono en miniaturas con `compact`).
 */
export function GameImage({
  game,
  compact = false,
  large = false,
  className,
}: {
  game?: Game;
  compact?: boolean;
  large?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = game?.imageUrl;
  useEffect(() => setFailed(false), [url]);

  if (game && url && !failed) {
    return <img src={url} alt="" className={`w-full h-full object-cover ${className ?? ''}`} onError={() => setFailed(true)} />;
  }
  if (!game || compact) {
    return <div className="w-full h-full flex items-center justify-center text-2xl">{gameEmoji(game)}</div>;
  }
  return <GameCover game={game} large={large} className={className} />;
}
