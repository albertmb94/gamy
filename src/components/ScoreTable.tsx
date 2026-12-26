import type { CSSProperties } from 'react';
import type { Player, ScoreCategory } from '../types';
import type { Scores } from '../utils/scoring';
import { cn } from '../utils/cn';
import { CATEGORY_COLORS } from '../utils/duelPad';
import { ScoreInput } from './ScoreInput';

/** Hasta 4 jugadores la tabla cabe en un móvil; con más, se desplaza. */
const FITS = 4;

/** Ancho de columna por jugador, para que otras barras se alineen con la tabla. */
export function scoreColumns(players: number): { width: number; gap: number } {
  if (players <= 2) return { width: 78, gap: 10 };
  if (players === 3) return { width: 66, gap: 8 };
  return { width: 56, gap: 6 };
}

/**
 * Tabla de puntuación: categorías en filas, jugadores en columnas. Con
 * `onChange` las casillas se editan; sin él, es solo lectura.
 */
export function ScoreTable({
  players,
  categories,
  scores,
  totals,
  winnerId,
  onChange,
  allowNegative,
  showTotal = true,
}: {
  players: Player[];
  categories: ScoreCategory[];
  scores: Record<string, Scores>;
  totals: Record<string, number>;
  winnerId?: string;
  onChange?: (playerId: string, catId: string, value: number | undefined) => void;
  allowNegative?: boolean;
  showTotal?: boolean;
}) {
  // La fila Total de 7 Wonders Duel es calculada: la pinta `showTotal`.
  const rows = categories.filter((c) => c.metadata !== 'wonder_total');
  const single = rows.length === 1;
  const { width, gap } = scoreColumns(players.length);
  const scrolls = players.length > FITS;
  const grid: CSSProperties = {
    display: 'grid',
    alignItems: 'center',
    columnGap: gap,
    gridTemplateColumns: `minmax(${scrolls ? 104 : 72}px, 1fr) repeat(${players.length}, ${width}px)`,
    ...(scrolls && { minWidth: 104 + players.length * (width + gap) }),
  };
  const label = cn('flex min-w-0 items-center gap-2.5 self-stretch', scrolls && 'sticky left-0 z-10 bg-background pr-2');

  return (
    <div className={scrolls ? 'no-scrollbar overflow-x-auto' : undefined}>
      <div style={grid} className="pb-2">
        <span className={label} />
        {players.map((p) => (
          <span key={p.id} className="truncate text-center text-base font-bold" title={p.name}>{p.name}</span>
        ))}
      </div>

      {rows.map((cat) => {
        const values = players.map((p) => scores[p.id]?.[cat.id] ?? 0);
        const best = Math.max(...values);
        const tied = values.every((v) => v === best);
        const color = cat.metadata && CATEGORY_COLORS[cat.metadata];
        const name = single ? 'Puntos' : cat.name;
        return (
          <div key={cat.id} style={grid} className="min-h-[3.125rem] border-t border-border py-1">
            <span className={label}>
              {color && <span aria-hidden className="h-6 w-3.5 shrink-0 rounded-[4px]" style={{ backgroundColor: color }} />}
              <span lang="es" className={cn('line-clamp-2 hyphens-auto break-words font-semibold', players.length > 3 ? 'text-sm' : 'text-base', 'leading-tight')}>{name}</span>
            </span>
            {players.map((p, i) => {
              const leads = !tied && values[i] === best;
              return onChange ? (
                <ScoreInput
                  key={p.id}
                  allowNegative={allowNegative}
                  aria-label={`${name} de ${p.name}`}
                  value={scores[p.id]?.[cat.id]}
                  onCommit={(v) => onChange(p.id, cat.id, v)}
                  className={cn('score-input', leads && '!font-extrabold')}
                />
              ) : (
                <span key={p.id} className={cn('text-center text-xl tabular-nums', leads ? 'font-extrabold' : 'font-medium text-muted-foreground')}>
                  {values[i]}
                </span>
              );
            })}
          </div>
        );
      })}

      {showTotal && (
        <div style={grid} className="rule pt-2.5">
          <span className={cn(label, 'text-lg font-extrabold')}>Total</span>
          {players.map((p) => <TotalCell key={p.id} value={totals[p.id] ?? 0} wins={p.id === winnerId} />)}
        </div>
      )}
    </div>
  );
}

export function TotalCell({ value, wins }: { value: number; wins: boolean }) {
  return (
    <span className={cn('rounded-xl py-1.5 text-center text-[1.75rem] font-extrabold leading-tight tracking-[-0.04em] tabular-nums', wins && 'bg-marker')}>
      {value}
    </span>
  );
}
