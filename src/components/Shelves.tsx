import { useSyncExternalStore } from 'react';
import { Heart } from 'lucide-react';
import type { Game } from '../types';
import { cn } from '../utils/cn';
import { plural } from '../utils/format';
import { GameImage } from './GameImage';

const wide = window.matchMedia('(min-width: 640px)');
const subscribe = (cb: () => void) => {
  wide.addEventListener('change', cb);
  return () => wide.removeEventListener('change', cb);
};

/** Entre 1 y 1,45: en cada balda, la caja más jugada ocupa más sitio. */
const share = (plays: number, max: number) => 1 + (max > 0 ? (plays / max) * 0.45 : 0);

/** Los juegos como cajas apoyadas en baldas: el tamaño cuenta las partidas. */
export function Shelves({
  games,
  plays,
  expansions,
  onOpen,
  onToggleFavorite,
}: {
  games: Game[];
  /** Partidas por id de juego. */
  plays: Map<string, number>;
  /** Expansiones por id de juego base. */
  expansions?: Map<string, number>;
  onOpen: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
}) {
  const perShelf = useSyncExternalStore(subscribe, () => wide.matches) ? 4 : 2;
  const shelves: Game[][] = [];
  for (let i = 0; i < games.length; i += perShelf) shelves.push(games.slice(i, i + perShelf));

  return (
    <div className="space-y-6">
      {shelves.map((shelf) => {
        const max = Math.max(...shelf.map((g) => plays.get(g.id) ?? 0));
        const cols = {
          gridTemplateColumns: Array.from({ length: perShelf }, (_, i) =>
            `minmax(0, ${shelf[i] ? share(plays.get(shelf[i].id) ?? 0, max) : 1}fr)`).join(' '),
        };
        return (
          <div key={shelf[0].id}>
            <div className="grid items-end gap-x-3.5" style={cols}>
              {shelf.map((game) => {
                const extra = expansions?.get(game.id) ?? 0;
                return (
                  <button key={game.id} onClick={() => onOpen(game.id)} aria-label={`Abrir ${game.name}`}
                    className="relative block aspect-[11/6] overflow-hidden rounded-t-lg bg-secondary focus-visible:z-10">
                    <GameImage game={game} />
                    {extra > 0 && (
                      <span className="absolute right-1.5 top-1.5 rounded-md bg-primary px-1.5 text-xs font-bold leading-5 text-primary-foreground"
                        title={plural(extra, 'expansión', 'expansiones')}>+{extra}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="h-1 rounded-full bg-foreground" />
            <div className="grid items-start gap-x-3.5 pt-2" style={cols}>
              {shelf.map((game) => {
                const n = plays.get(game.id) ?? 0;
                return (
                  <div key={game.id} className="flex min-w-0 items-start">
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-base font-bold leading-tight tracking-[-0.01em]">{game.name}</h3>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        {n > 0 && <span className="mark">{plural(n, 'partida', 'partidas')}</span>}
                        {!!game.duration && <span>{game.duration} min</span>}
                        {n === 0 && !game.duration && <span>Sin estrenar</span>}
                      </p>
                    </div>
                    {onToggleFavorite && (
                      <button onClick={() => onToggleFavorite(game.id)} aria-pressed={!!game.isFavorite}
                        aria-label={`${game.isFavorite ? 'Quitar' : 'Poner'} ${game.name} ${game.isFavorite ? 'de' : 'en'} favoritos`}
                        className="-mr-2 -mt-2.5 flex h-11 w-9 shrink-0 items-center justify-center">
                        <Heart className={cn('h-[1.125rem] w-[1.125rem]', game.isFavorite ? 'fill-current' : 'text-muted-foreground')} strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Partidas por id de juego. */
export function countPlays(matches: { gameId: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const m of matches) counts.set(m.gameId, (counts.get(m.gameId) ?? 0) + 1);
  return counts;
}
