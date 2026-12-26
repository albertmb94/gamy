import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '../../utils/cn';
import { signed } from '../../utils/format';
import { useViewport } from '../../utils/useViewport';
import type { SheetCell, SheetRow } from '../engine';
import type { RemigioPlayer } from '../types';

/** Ancho máximo de una partida (max-w-6xl) y márgenes de la página. */
const MAX_WIDTH = 1152;
const PAGE_MARGIN = 36;
/** Panel del teclado y su separación, junto a la hoja en tablet. */
const PANEL_WIDTH = 308;
/** Con menos, la casilla apila los números en vez de ponerlos al lado. */
const SIDE_BY_SIDE = 104;

/**
 * `wide`: tablet apaisada, con el teclado al lado de la hoja. Se mira también
 * el alto para que un móvil tumbado no entre.
 * `beside`: cada casilla tiene sitio para el acumulado y, al lado, el detalle.
 */
export function useSheetLayout(players: number) {
  const { width, height } = useViewport();
  const wide = width >= 900 && height >= 500;
  const sheet = Math.min(width - PAGE_MARGIN, MAX_WIDTH) - (wide ? PANEL_WIDTH : 0) - 28;
  // Tablets bajas: teclas más pequeñas y sin textos de apoyo.
  return { wide, short: wide && height < 660, height, beside: sheet / players >= SIDE_BY_SIDE };
}

/**
 * La hoja de apuntar: una columna por jugador y una fila por ronda. `children`
 * son celdas extra al pie (`players.length + 1` por fila) en la misma rejilla.
 */
export function Sheet({
  players,
  rows,
  money,
  beside,
  dense = false,
  fill = false,
  follow,
  children,
}: {
  players: RemigioPlayer[];
  rows: SheetRow[];
  /** Muestra el saldo en euros tras cada ronda. */
  money: boolean;
  beside: boolean;
  /** Filas bajas, para ver muchas rondas de un vistazo. */
  dense?: boolean;
  /** Ocupa el alto disponible y se desplaza por dentro, con los nombres fijos. */
  fill?: boolean;
  /** Con `fill`, al cambiar vuelve a dejar a la vista la última ronda. */
  follow?: unknown;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const grid: CSSProperties = {
    gridTemplateColumns: `${beside ? 28 : 22}px repeat(${players.length}, minmax(${beside ? 0 : 38}px, 1fr))`,
  };

  // En una partida larga, lo que importa es la última ronda.
  useEffect(() => {
    if (fill) box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [fill, rows.length, follow]);

  return (
    <div ref={box} className={cn('no-scrollbar', fill ? 'min-h-0 overflow-auto overscroll-contain' : 'relative -mx-1.5 overflow-x-auto')}>
      <div role="table" aria-label="Hoja de rondas" className="grid" style={grid}>
        <div role="row" className="contents">
          <SheetGutter header className={cn(fill && 'top-0 z-30')} />
          {players.map((p) => (
            <div key={p.id} role="columnheader" title={p.guest_name}
              className={cn('truncate pb-2 text-center font-extrabold', fill && 'sticky top-0 z-20 bg-background', beside ? 'px-1 text-lg tracking-[-0.02em]' : 'text-xs tracking-[-0.045em] sm:text-base')}>
              {p.guest_name}
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row.id} role="row" className="contents">
            <SheetGutter>{row.number}</SheetGutter>
            {players.map((p) => (
              <div key={p.id} role="cell" className={cn('flex items-center justify-center border-t border-border tabular-nums', rowHeight(beside, dense, money))}>
                {row.cells[p.id] && <Cell cell={row.cells[p.id]} money={money} beside={beside} dense={dense} />}
              </div>
            ))}
          </div>
        ))}
        {children}
      </div>
    </div>
  );
}

function rowHeight(beside: boolean, dense: boolean, money: boolean): string {
  if (beside) return dense ? 'h-14' : 'h-[4.5rem]';
  if (!money) return dense ? 'h-[3.125rem]' : 'h-14';
  return dense ? 'h-[3.875rem]' : 'h-[4.375rem]';
}

/** Columna del número de ronda; queda fija al desplazar la hoja de lado. */
export function SheetGutter({ children, header = false, className }: { children?: ReactNode; header?: boolean; className?: string }) {
  return (
    <div role={header ? 'columnheader' : 'rowheader'} className={cn('sticky left-0 z-10 flex items-center justify-center bg-background text-sm font-semibold text-muted-foreground tabular-nums', !header && 'border-t border-border', className)}>
      {children}
    </div>
  );
}

/** Reenganche: recuadro con insignia. Solo se dice la puntuación con la que vuelve. */
export function ReentryBadge({ inline = false, small = false }: { inline?: boolean; small?: boolean }) {
  return (
    <span role="img" aria-label="Reenganche" className={cn('grid shrink-0 place-items-center rounded-full bg-primary text-primary-foreground', small ? 'h-[0.9375rem] w-[0.9375rem]' : 'h-[1.125rem] w-[1.125rem]', !inline && (small ? 'absolute -left-1 -top-2' : 'absolute -left-1.5 -top-[7px]'))}>
      <RotateCcw className={small ? 'h-2.5 w-2.5' : 'h-[11px] w-[11px]'} strokeWidth={3.2} />
    </span>
  );
}

function Cell({ cell, money, beside, dense }: { cell: SheetCell; money: boolean; beside: boolean; dense: boolean }) {
  const { points, total, reentered, won, balance } = cell;
  return (
    <span
      className={cn(
        'relative flex items-center justify-center rounded-[0.625rem]',
        beside ? cn('gap-1.5 px-1.5', dense ? 'h-[2.875rem]' : 'h-[3.625rem]') : cn('w-full max-w-[3.25rem] flex-col gap-[3px]', dense ? 'h-[calc(100%-6px)]' : 'h-[calc(100%-10px)]'),
        won && 'bg-marker',
        reentered && 'ring-2 ring-inset ring-foreground',
      )}
    >
      {reentered && <ReentryBadge small={!beside} />}
      <span className={cn('tracking-[-0.03em]', won || reentered ? 'font-extrabold' : 'font-semibold', beside ? (dense ? 'text-2xl' : 'text-[1.75rem]') : dense ? 'text-lg' : 'text-xl', 'leading-none')}>
        {total}
      </span>
      <span className={cn('flex flex-col tracking-[-0.03em]', beside ? 'items-start gap-1' : 'items-center gap-[3px]')}>
        <span className={cn('text-xs font-semibold', !won && 'text-muted-foreground', 'leading-none')}>+{points}</span>
        {money && <span className="text-xs font-bold leading-none proportional-nums">{signed(balance)}</span>}
      </span>
    </span>
  );
}

/** Qué es cada número de la casilla. */
export function SheetLegend({ money }: { money: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2.5 text-sm text-muted-foreground">
      <span><b className="text-lg leading-none text-foreground">110</b> acumulado</span>
      <span><b className="text-foreground">+12</b> puntos de la ronda</span>
      {money && <span><b className="text-foreground">−0,10</b> saldo en euros</span>}
      <span className="flex items-center gap-1.5"><ReentryBadge inline /> reenganche</span>
    </p>
  );
}
