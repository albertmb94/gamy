import { useEffect, useState } from 'react';
import type { Game } from '../types';
import { cn } from '../utils/cn';
import { GameCover } from './GameCover';

/**
 * Portada de un juego. Si no tiene imagen, o la URL falla, muestra la tapa
 * tipográfica (solo las iniciales en miniaturas con `compact`).
 */
export function GameImage({ game, compact = false, bare = false, className }: { game?: Game; compact?: boolean; bare?: boolean; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = game?.imageUrl;
  useEffect(() => setFailed(false), [url]);

  if (url && !failed) {
    return <img src={url} alt="" loading="lazy" className={cn('h-full w-full object-cover', className)} onError={() => setFailed(true)} />;
  }
  return <GameCover game={game} compact={compact} bare={bare} className={className} />;
}
