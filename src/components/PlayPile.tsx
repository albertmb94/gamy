import type { Game } from '../types';
import { cn } from '../utils/cn';
import { plural } from '../utils/format';
import { GameImage } from './GameImage';

const MAX_BOXES = 7;
/** Desajuste de cada caja, como fracción del hueco libre: una pila a mano. */
const NUDGE = [0.1, 0.85, 0.3, 0.7, 0.45, 0.9, 0.2];

/** Pila de cajas: más gruesa y más abajo cuanto más se ha jugado. */
export function PlayPile({
  games,
  plays,
  selectedId,
  onSelect,
}: {
  games: Game[];
  plays: Map<string, number>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const top = games
    .filter((g) => (plays.get(g.id) ?? 0) > 0)
    .sort((a, b) => plays.get(b.id)! - plays.get(a.id)! || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_BOXES);
  if (top.length === 0) return null;
  const max = plays.get(top[0].id)!;

  return (
    <div>
      <div className="flex flex-col-reverse gap-1 pb-1">
        {top.map((game, i) => {
          const n = plays.get(game.id)!;
          const share = n / max;
          const width = 70 + share * 28;
          const thick = 32 + share * 44;
          return (
            <button
              key={game.id}
              onClick={() => onSelect(selectedId === game.id ? '' : game.id)}
              aria-pressed={selectedId === game.id}
              aria-label={`${game.name}, ${plural(n, 'partida', 'partidas')}`}
              className={cn(
                'flex items-center overflow-hidden rounded-md text-left',
                i === 0 ? 'bg-marker text-foreground' : 'bg-primary text-primary-foreground',
                selectedId === game.id && 'outline outline-[3px] outline-offset-2 outline-foreground',
              )}
              style={{ width: `${width}%`, height: thick, marginLeft: `${(100 - width) * NUDGE[i]}%` }}
            >
              <span className="h-full w-16 shrink-0"><GameImage game={game} compact /></span>
              <span className="min-w-0 flex-1 truncate px-3 text-base font-bold">{game.name}</span>
              <span className={cn('pr-3.5 font-extrabold tabular-nums', thick >= 44 ? 'text-2xl' : 'text-lg')}>{n}</span>
            </button>
          );
        })}
      </div>
      <div className="h-1 rounded-full bg-foreground" />
    </div>
  );
}
