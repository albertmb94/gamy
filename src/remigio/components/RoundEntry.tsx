import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Delete, RotateCcw } from 'lucide-react';
import { cn } from '../../utils/cn';
import { price } from '../../utils/format';
import { applyRound, buildSheet } from '../engine';
import type { RemigioSession } from '../types';
import { Sheet, SheetGutter, isNarrow } from './Sheet';

const MAX_DIGITS = 3;
/** Rondas anteriores a la vista; en pantallas bajas, el teclado deja sitio para una. */
const visibleRounds = () => (window.innerHeight < 740 ? 1 : 2);
type Points = { playerId: string; points: number }[];

/**
 * Apuntar (o corregir) una ronda sobre la propia hoja, con teclado propio: el
 * del sistema taparía media tabla. Si falta exactamente un jugador, ese cierra.
 */
export function RoundEntry({
  base,
  initial = {},
  submitLabel,
  title,
  onSubmit,
  onCancel,
}: {
  /** La partida justo antes de esta ronda. */
  base: RemigioSession;
  initial?: Record<string, string>;
  submitLabel: string;
  title: string;
  onSubmit: (points: Points, winnerId?: string) => void;
  onCancel: () => void;
}) {
  const playing = base.players.filter((p) => p.status === 'active');
  const [values, setValues] = useState(initial);
  const [current, setCurrent] = useState(playing[0]?.id ?? '');
  // Al entrar en una casilla ya escrita, la primera cifra la sustituye.
  const [replace, setReplace] = useState(true);
  const [error, setError] = useState('');
  const cells = useRef(new Map<string, HTMLButtonElement>());

  const narrow = isNarrow(playing.length);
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
    if (e.ctrlKey || e.metaKey || e.altKey) return;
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

  const messages = after
    ? after.players.flatMap((p) => {
        const before = base.players.find((x) => x.id === p.id)!;
        if (p.reentry_count === before.reentry_count) return [];
        const reached = before.current_score + (points.find((x) => x.playerId === p.id)?.points ?? 0);
        const cost = base.price_per_reentry > 0 ? `, ${price(base.price_per_reentry)}` : '';
        return [`${p.guest_name} llega a ${reached}: vuelve con ${p.current_score} y suma un reenganche${cost}.`];
      })
    : [];
  if (after?.status === 'finished') {
    messages.push(`Con esta ronda gana ${after.players.find((p) => p.id === after.winner_id)?.guest_name} y termina la partida.`);
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="mb-4 flex items-start gap-3">
        <button onClick={onCancel} aria-label="Volver a la hoja" className="icon-btn"><ArrowLeft className="h-5 w-5" strokeWidth={2.4} /></button>
        <div>
          <h1 className="pt-1 text-[1.75rem] font-extrabold leading-[1.1] tracking-[-0.035em]">{title}</h1>
          <p className="mt-0.5 text-base text-muted-foreground">Deja en blanco a quien cierra</p>
        </div>
      </header>

      <Sheet players={playing} rows={history.slice(-visibleRounds())}>
        <SheetGutter>{base.rounds.length + 1}</SheetGutter>
        {playing.map((p) => {
          const value = values[p.id];
          const closes = closer?.id === p.id || value === '0';
          return (
            <div key={p.id} className={cn('border-t border-border py-1', narrow ? 'px-0.5' : 'px-1')}>
              <button
                type="button"
                data-cell
                ref={(el) => { if (el) cells.current.set(p.id, el); else cells.current.delete(p.id); }}
                onClick={() => select(p.id)}
                aria-pressed={current === p.id}
                aria-label={`Puntos de ${p.guest_name}: ${closes ? '0, cierra' : value || 'sin apuntar'}`}
                className={cn(
                  'h-[3.25rem] w-full rounded-xl font-extrabold tabular-nums',
                  narrow ? 'text-lg tracking-[-0.05em]' : 'text-2xl tracking-[-0.03em]',
                  closes ? 'bg-marker' : current === p.id ? 'bg-background' : 'bg-secondary',
                  current === p.id && 'ring-[3px] ring-inset ring-foreground',
                )}
              >
                {closes ? '0' : value ? `+${value}` : ''}
              </button>
            </div>
          );
        })}
        <SheetGutter header />
        {playing.map((p) => {
          const result = after?.players.find((x) => x.id === p.id);
          const total = result?.current_score ?? p.current_score + Number(values[p.id] || 0);
          const reentered = !!result && result.reentry_count > p.reentry_count;
          return (
            <div key={p.id} className="rule pt-1.5 text-center tabular-nums">
              <span className={cn('block font-extrabold tracking-[-0.03em]', narrow ? 'text-lg' : 'text-2xl', 'leading-tight')}>{total}</span>
              {reentered && (
                <span className="inline-flex items-center text-xs font-bold leading-none tracking-[-0.03em]">
                  <RotateCcw className="h-3 w-3" strokeWidth={2.8} />{p.current_score + Number(values[p.id] || 0)}
                </span>
              )}
            </div>
          );
        })}
      </Sheet>

      <div aria-live="polite" className="my-3 space-y-2">
        {error ? (
          <p role="alert" className="text-base font-semibold text-destructive">{error}</p>
        ) : messages.map((m) => (
          <p key={m} className="rounded-2xl bg-primary px-4 py-3 text-base font-semibold leading-snug text-primary-foreground">{m}</p>
        ))}
      </div>

      <div className="sticky bottom-0 z-20 -mx-[1.125rem] mt-auto bg-background px-[1.125rem] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto max-w-md">
          <div className="grid grid-cols-3 gap-[7px]">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Key key={d} onPress={() => type(d)}>{d}</Key>)}
            <Key onPress={erase} label="Borrar" className="bg-transparent"><Delete className="mx-auto h-6 w-6" /></Key>
            <Key onPress={() => type('0')}>0</Key>
            <Key onPress={next} className="bg-marker text-lg">Siguiente</Key>
          </div>
          <button type="button" onClick={submit} className="btn btn-lg btn-primary mt-2.5 w-full">{submitLabel}</button>
        </div>
      </div>
    </div>
  );
}

function Key({ onPress, label, className, children }: { onPress: () => void; label?: string; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onPress} aria-label={label}
      className={cn('h-[3.125rem] rounded-full bg-secondary text-2xl font-bold active:scale-[0.97]', className)}>
      {children}
    </button>
  );
}
