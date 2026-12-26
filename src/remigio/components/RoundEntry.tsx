import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Delete } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { cn } from '../../utils/cn';
import { signed } from '../../utils/format';
import { applyRound, buildSheet, getRoundBalance, playsForMoney } from '../engine';
import type { RemigioSession } from '../types';
import { ReentryBadge, Sheet, SheetGutter, SheetLegend, useSheetLayout } from './Sheet';

const MAX_DIGITS = 3;
/** "Ana, Bruno y Carla"; ante i, "e": "Ana e Irene". */
const listNames = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${/^h?[ií]/i.test(names[names.length - 1]) ? 'e' : 'y'} ${names[names.length - 1]}`;
/** En móvil el teclado manda: se ven las rondas anteriores que quepan. */
const visibleRounds = (height: number) => Math.min(6, Math.max(1, Math.floor((height - 690) / 70)));
type Points = { playerId: string; points: number }[];

/**
 * Apuntar (o corregir) una ronda sobre la propia hoja, con teclado propio: el
 * del sistema taparía media tabla. Si falta exactamente un jugador, ese cierra.
 * En tablet apaisada es la pantalla de juego: la hoja entera y el teclado al lado.
 */
export function RoundEntry({
  base,
  initial = {},
  submitLabel,
  title,
  header,
  note,
  onStart,
  onSubmit,
  onCancel,
}: {
  /** La partida justo antes de esta ronda. */
  base: RemigioSession;
  initial?: Record<string, string>;
  submitLabel: string;
  title: string;
  /** Cabecera de la partida, para cuando la hoja se queda en pantalla. */
  header: ReactNode;
  /** Lo que se lee junto al teclado mientras no hay avisos. */
  note?: ReactNode;
  /** Primera cifra escrita: la ronda está a medias. */
  onStart?: () => void;
  onSubmit: (points: Points, winnerId?: string) => void;
  /** Sin él, la hoja es la pantalla de juego y no hay nada que cancelar. */
  onCancel?: () => void;
}) {
  const playing = base.players.filter((p) => p.status === 'active');
  const { wide, short, height, beside } = useSheetLayout(playing.length);
  const [values, setValues] = useState(initial);
  const [current, setCurrent] = useState(playing[0]?.id ?? '');
  // Al entrar en una casilla ya escrita, la primera cifra la sustituye.
  const [replace, setReplace] = useState(true);
  const [error, setError] = useState('');
  const cells = useRef(new Map<string, HTMLButtonElement>());

  const money = playsForMoney(base);
  const showResult = !wide || playing.some((p) => values[p.id]);
  const blank = playing.filter((p) => !values[p.id]);
  const closer = blank.length === 1 ? blank[0] : undefined;
  const points: Points = playing.map((p) => ({ playerId: p.id, points: Number(values[p.id] || 0) }));

  const history = useMemo(() => buildSheet(base), [base]);
  // Lo que pasaría al cerrar la ronda, calculado por el mismo motor.
  const after = blank.length <= 1 ? applyRound(base, points, { preferredWinnerId: closer?.id }) : null;

  const select = (id: string) => {
    setCurrent(id);
    setReplace(true);
    cells.current.get(id)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  };
  const type = (digit: string) => {
    setError('');
    onStart?.();
    setValues((v) => {
      const next = ((replace ? '' : v[current] ?? '') + digit).replace(/^0+(?=\d)/, '');
      return next.length > MAX_DIGITS ? v : { ...v, [current]: next };
    });
    setReplace(false);
  };
  const erase = () => {
    setError('');
    setValues((v) => ({ ...v, [current]: replace ? '' : (v[current] ?? '').slice(0, -1) }));
    setReplace(false);
  };
  const next = () => select(playing[(playing.findIndex((p) => p.id === current) + 1) % playing.length].id);

  const submit = () => {
    if (blank.length > 1) {
      setError(`Faltan los puntos de ${blank.length} jugadores. Solo quien cierra puede quedar en blanco.`);
      return;
    }
    onSubmit(points, closer?.id);
  };

  // Con teclado físico: cifras, borrar y Enter para pasar al siguiente.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"], [role="alertdialog"], .modal-overlay')) return;
    if (/^\d$/.test(e.key)) type(e.key);
    else if (e.key === 'Backspace') erase();
    else if (e.key === 'Enter' && (e.target === document.body || (e.target as HTMLElement).closest('[data-cell]'))) next();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // Todos los que se reenganchan a la vez vuelven con la misma puntuación.
  const back = (after?.players ?? [])
    .filter((p) => p.reentry_count > (base.players.find((x) => x.id === p.id)?.reentry_count ?? 0));
  const messages = back.length > 0
    ? [`${listNames(back.map((p) => p.guest_name))} se ${back.length === 1 ? 'reengancha' : 'reenganchan'} con ${back[0].current_score}`]
    : [];
  if (after?.status === 'finished') {
    messages.push(`Con esta ronda gana ${after.players.find((p) => p.id === after.winner_id)?.guest_name} y termina la partida`);
  }

  const sheet = (
    <Sheet players={playing} rows={wide ? history : history.slice(-visibleRounds(height))} money={money} beside={beside} fill={wide} follow={showResult}
      dense={wide ? history.length * 72 > height - (short ? 290 : 332) : !beside && playing.length > 6}>
      <SheetGutter className={cn('flex-col items-stretch justify-start text-center text-foreground', wide && 'bottom-0 z-30')}>
        <span className={cn('flex shrink-0 items-center justify-center', beside ? 'h-[4.5rem]' : 'h-16')}>{base.rounds.length + 1}</span>
        {showResult && <span className="flex-1 border-t-4 border-foreground" />}
      </SheetGutter>
      {playing.map((p) => {
        const value = values[p.id];
        const closes = closer?.id === p.id || value === '0';
        const result = after?.players.find((x) => x.id === p.id);
        const reentered = !!result && result.reentry_count > p.reentry_count;
        const total = result?.current_score ?? p.current_score + Number(value || 0);
        return (
          <div key={p.id} className={cn('border-t border-border bg-background', wide && 'sticky bottom-0 z-20')}>
            <div className={cn('py-1.5', beside ? 'px-1.5' : 'px-0.5')}>
              <button
                type="button"
                data-cell
                ref={(el) => { if (el) cells.current.set(p.id, el); else cells.current.delete(p.id); }}
                onClick={() => select(p.id)}
                aria-pressed={current === p.id}
                aria-label={`Puntos de ${p.guest_name}: ${closes ? '0, cierra' : value || 'sin apuntar'}`}
                className={cn(
                  'block w-full rounded-xl font-extrabold tabular-nums',
                  beside ? 'h-[3.75rem] text-[1.625rem] tracking-[-0.03em]' : 'h-[3.25rem] text-lg tracking-[-0.05em]',
                  closes ? 'bg-marker' : current === p.id ? 'bg-background' : 'bg-secondary',
                  current === p.id && 'ring-[3px] ring-inset ring-foreground',
                )}
              >
                {closes ? '0' : value ? `+${value}` : ''}
              </button>
            </div>
            {/* Cómo queda cada uno al cerrar la ronda. */}
            {showResult && (
              <div className="flex h-20 items-center justify-center border-t-4 border-foreground tabular-nums">
                <span className={cn('relative flex flex-col items-center gap-1.5 rounded-[0.625rem] py-2', beside ? 'px-2' : 'px-1', reentered && 'ring-2 ring-inset ring-foreground')}>
                  {reentered && <ReentryBadge small={!beside} />}
                  <span className={cn('font-extrabold tracking-[-0.03em]', beside ? 'text-[1.75rem]' : 'text-xl', 'leading-none')}>{total}</span>
                  {money && <span className={cn('font-bold tracking-[-0.03em] proportional-nums', beside ? 'text-base' : 'text-xs', 'leading-none')}>{after ? signed(getRoundBalance(after, p.id)) : '\u00a0'}</span>}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </Sheet>
  );

  const notices = (
    <div aria-live="polite" className="space-y-2">
      {error ? (
        <p role="alert" className="text-base font-semibold leading-snug text-destructive">{error}</p>
      ) : messages.map((m) => (
        <p key={m} className="rounded-2xl bg-primary px-4 py-3 text-base font-semibold leading-snug text-primary-foreground">{m}</p>
      ))}
    </div>
  );

  const keypad = (
    <>
      <div className="grid grid-cols-3 gap-[7px]">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Key key={d} short={short} onPress={() => type(d)}>{d}</Key>)}
        <Key short={short} onPress={erase} label="Borrar" className="bg-transparent"><Delete className="mx-auto h-6 w-6" /></Key>
        <Key short={short} onPress={() => type('0')}>0</Key>
        <Key short={short} onPress={next} className="bg-marker text-base">Siguiente</Key>
      </div>
      <button type="button" onClick={submit} className="btn btn-lg btn-primary mt-2.5 w-full">{submitLabel}</button>
    </>
  );

  if (wide) {
    return (
      <div className="flex h-full flex-col gap-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {header}
        <div className="flex min-h-0 flex-1 gap-[1.625rem]">
          <div className="flex min-w-0 flex-1 flex-col justify-between">
            {sheet}
            {!short && <SheetLegend money={money} />}
          </div>
          <div className="no-scrollbar flex w-[17.625rem] shrink-0 flex-col gap-3 overflow-y-auto">
            <div>
              <h2 className="heading">{title}</h2>
              <p className="text-sm text-muted-foreground">Deja en blanco a quien cierra</p>
            </div>
            {notices}
            {!short && !error && messages.length === 0 && note}
            <div className="mt-auto">
              {keypad}
              {onCancel && <button type="button" onClick={onCancel} className="btn mt-1 w-full">Cancelar</button>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <div className="mb-3">
        <PageHeader title={title} subtitle="Deja en blanco a quien cierra" onBack={onCancel} />
      </div>
      {sheet}
      <div className="my-3">{notices}</div>
      <div className="sticky bottom-0 z-20 -mx-[1.125rem] mt-auto bg-background px-[1.125rem] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto max-w-md">{keypad}</div>
      </div>
    </div>
  );
}

function Key({ onPress, label, short, className, children }: { onPress: () => void; label?: string; short: boolean; className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onPress} aria-label={label}
      className={cn('rounded-full bg-secondary text-2xl font-bold active:scale-[0.97]', short ? 'h-11' : 'h-[3.125rem]', className)}>
      {children}
    </button>
  );
}
