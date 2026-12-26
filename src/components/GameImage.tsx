import { useEffect, useState } from 'react';
import type { Game } from '../types';
import { cn } from '../utils/cn';
import { coverUrls } from '../utils/covers';
import { GameCover } from './GameCover';

/**
 * Portada de un juego. Si ninguna imagen carga, muestra la tapa tipográfica
 * (solo las iniciales en miniaturas con `compact`).
 */
export function GameImage({ game, compact = false, bare = false, className }: { game?: Game; compact?: boolean; bare?: boolean; className?: string }) {
  const urls = coverUrls(game);
  const [failed, setFailed] = useState(0);
  const key = urls.join('|');
  useEffect(() => setFailed(0), [key]);

  const url = urls[failed];
  if (url) {
    return <img key={url} src={url} alt="" loading="lazy" className={cn('h-full w-full object-cover', className)} onError={() => setFailed(n => n + 1)} />;
  }
  return <GameCover game={game} compact={compact} bare={bare} className={className} />;
}
