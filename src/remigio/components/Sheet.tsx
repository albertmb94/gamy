import type { CSSProperties, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { SheetCell, SheetRow } from '../engine';
import type { RemigioPlayer } from '../types';

/**
 * Con más de 4 jugadores cada celda pone los puntos debajo del acumulado: así
 * caben 8 columnas en un móvil (en los más estrechos, la hoja se desplaza).
 */
export const isNarrow = (players: number): boolean => players > 4;

/**
 * La hoja de apuntar: una columna por jugador y una fila por ronda. `children`
 * son celdas extra al pie (`players.length + 1` por fila) en la misma rejilla.
 */
export function Sheet({
  players,
  rows,
  dense = false,
  children,
}: {
  players: RemigioPlayer[];
  rows: SheetRow[];
  /** Filas bajas, para ver muchas rondas de un vistazo. */
  dense?: boolean;
  children?: ReactNode;
}) {
  const narrow = isNarrow(players.length);
  const grid: CSSProperties = {
    gridTemplateColumns: `${narrow ? 22 : 28}px repeat(${players.length}, minmax(${narrow ? 40 : 0}px, 1fr))`,
  };

  return (
    <div data-narrow={narrow || undefined} className={cn('group/sheet -mx-1.5', narrow && 'no-scrollbar overflow-x-auto')}>
      <div role="table" aria-label="Hoja de rondas" className="grid" style={grid}>
        <div role="row" className="contents">
          <SheetGutter header />
          {players.map((p) => (
            <div key={p.id} role="columnheader" title={p.guest_name}
              className={cn('truncate pb-2 text-center font-extrabold', narrow ? 'text-xs tracking-[-0.045em] sm:text-base' : 'px-1 text-lg tracking-[-0.02em]')}>
              {p.guest_name}
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <SheetLine key={row.id} row={row} players={players} dense={dense} narrow={narrow} />
        ))}
        {children}
      </div>
    </div>
  );
}

/** Columna del número de ronda; queda fija al desplazar la hoja. */
export function SheetGutter({ children, header = false }: { children?: ReactNode; header?: boolean }) {
  return (
    <div role={header ? 'columnheader' : 'rowheader'} className={cn('left-0 z-10 flex items-center justify-center bg-background group-data-[narrow]/sheet:sticky text-sm font-semibold text-muted-foreground tabular-nums', !header && 'border-t border-border')}>
      {children}
    </div>
  );
}

function SheetLine({ row, players, dense, narrow }: { row: SheetRow; players: RemigioPlayer[]; dense: boolean; narrow: boolean }) {
  return (
    <div role="row" className="contents">
      <SheetGutter>{row.number}</SheetGutter>
      {players.map((p) => (
        <div key={p.id} role="cell" className={cn('flex items-center justify-center border-t border-border tabular-nums', narrow ? (dense ? 'h-[2.625rem]' : 'h-12') : dense ? 'h-9' : 'h-[3.25rem]')}>
          {row.cells[p.id] && <Cell cell={row.cells[p.id]} dense={dense} narrow={narrow} />}
        </div>
      ))}
    </div>
  );
}

function Cell({ cell, dense, narrow }: { cell: SheetCell; dense: boolean; narrow: boolean }) {
  const { points, total, reentryFrom, won } = cell;
  const reentered = reentryFrom !== undefined;
  // En fila alta el reenganche va en dos líneas: "144 ↺155" no cabe en una.
  const stacked = narrow || (reentered && !dense);
  return (
    <span
      className={cn(
        'flex items-center justify-center rounded-lg',
        narrow ? 'w-full max-w-[2.625rem] flex-col gap-0.5' : stacked ? 'flex-col px-1.5' : reentered ? 'gap-0.5 px-1' : 'gap-1 px-1.5',
        stacked ? (dense ? 'h-9' : 'h-11') : dense ? 'h-7' : 'h-10',
        won && 'bg-marker',
        reentered && 'ring-2 ring-inset ring-foreground',
      )}
    >
      <span className={cn('tracking-[-0.03em]', won ? 'font-extrabold' : 'font-semibold', dense || stacked ? 'text-lg' : 'text-2xl', 'leading-none')}>
        {total}
      </span>
      {reentered ? (
        <span className="flex items-center text-xs font-bold leading-none tracking-[-0.03em]" aria-label={`se reengancha tras llegar a ${reentryFrom}`}>
          <RotateCcw className="h-3 w-3" strokeWidth={2.8} />{reentryFrom}
        </span>
      ) : (
        <span className={cn('text-xs font-medium leading-none', !won && 'text-muted-foreground')}>+{points}</span>
      )}
    </span>
  );
}
