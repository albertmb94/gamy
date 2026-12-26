import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';
import { plural, price, signed } from '../../utils/format';
import { getAccount, settleUp, type RemigioAccount } from '../engine';
import type { RemigioPlayer, RemigioSession } from '../types';

const LINES: [keyof RemigioAccount, string][] = [
  ['roundsWon', 'Rondas ganadas'],
  ['roundsLost', 'Rondas perdidas'],
  ['game', 'Partida'],
  ['reentries', 'Reenganches'],
];

const nameOf = (s: RemigioSession, id?: string) => s.players.find((p) => p.id === id)?.guest_name ?? '';

/** De quien más gana a quien más paga. */
const byResult = (s: RemigioSession) =>
  s.players.map((player) => ({ player, account: getAccount(s, player.id) })).sort((a, b) => b.account.total - a.account.total);

function Result({ session, player, value, className }: { session: RemigioSession; player: RemigioPlayer; value: number; className?: string }) {
  return (
    <span className={cn('inline-block whitespace-nowrap rounded-lg px-1.5 py-1 font-extrabold tracking-[-0.03em]', player.id === session.winner_id && 'bg-marker', className, 'leading-none')}>
      {signed(value)}
    </span>
  );
}

/** Tablet: la tabla completa, un jugador por fila. */
export function PaymentsTable({ session }: { session: RemigioSession }) {
  const money = (v: number) => <span className={cn(v > 0 ? 'font-bold' : v < 0 && 'text-muted-foreground')}>{signed(v)}</span>;
  return (
    <table className="w-full table-fixed text-center text-lg tracking-[-0.02em]">
      <thead>
        <tr className="text-sm text-muted-foreground">
          <th scope="col" className="w-[15%]"><span className="sr-only">Jugador</span></th>
          <th scope="col" className="pb-2 font-semibold">Puntos</th>
          {LINES.map(([key, label]) => <th key={key} scope="col" className="pb-2 font-semibold">{label}</th>)}
          <th scope="col" className="pb-2 font-extrabold text-foreground">Resultado</th>
        </tr>
      </thead>
      <tbody>
        {byResult(session).map(({ player, account }) => (
          <tr key={player.id} className="h-[3.625rem]">
            <th scope="row" className="truncate border-t border-border text-left text-xl font-extrabold">{player.guest_name}</th>
            <td className="border-t border-border">{player.current_score}</td>
            {LINES.map(([key]) => <td key={key} className="border-t border-border">{money(account[key])}</td>)}
            <td className="border-t border-border"><Result session={session} player={player} value={account.total} className="text-2xl" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Móvil: lo mismo, con el desglose bajo cada nombre. */
export function PaymentsList({ session }: { session: RemigioSession }) {
  return (
    <ul>
      {byResult(session).map(({ player, account }) => {
        const parts: [string, number][] = [
          ['Rondas', Math.round((account.roundsWon + account.roundsLost) * 100) / 100 || 0],
          ['Partida', account.game],
          ['Reeng.', account.reentries],
        ];
        return (
          <li key={player.id} className="flex items-center justify-between gap-2 border-t border-border py-2">
            <span className="min-w-0">
              <span className="flex items-baseline gap-2">
                <span className="truncate text-lg font-extrabold leading-tight tracking-[-0.02em]">{player.guest_name}</span>
                <span className="shrink-0 text-sm text-muted-foreground">{plural(player.current_score, 'punto', 'puntos')}</span>
              </span>
              <span className="flex flex-wrap gap-x-2.5 text-xs text-muted-foreground">
                {parts.filter(([, v]) => v !== 0).map(([label, v]) => <span key={label}>{label} {signed(v)}</span>)}
              </span>
            </span>
            <Result session={session} player={player} value={account.total} className="shrink-0 text-xl" />
          </li>
        );
      })}
    </ul>
  );
}

/** Quién paga a quién, con los menos pagos posibles. */
export function Transfers({ session }: { session: RemigioSession }) {
  const transfers = settleUp(session);
  // En un móvil, dos columnas solo si los nombres caben.
  const short = session.players.every((p) => p.guest_name.length <= 5);
  return (
    <section>
      <h2 className="heading rule pb-1.5 pt-2.5">Para quedar en paz</h2>
      {transfers.length === 0 ? (
        <p className="text-base text-muted-foreground">Nadie debe nada.</p>
      ) : (
        <ul className={cn('grid gap-x-6 sm:grid-cols-2', short && 'grid-cols-2')}>
          {transfers.map((t) => (
            <li key={t.from + t.to} className="flex items-baseline justify-between gap-1.5 border-t border-border py-2 text-sm sm:text-base">
              <span className="min-w-0 truncate"><b>{nameOf(session, t.from)}</b> a <b>{nameOf(session, t.to)}</b></span>
              <b className="shrink-0">{price(t.amount)}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Quién cerró cada ronda; lleva a la hoja completa. */
export function RoundStrip({ session, onOpen }: { session: RemigioSession; onOpen: () => void }) {
  return (
    <section>
      <h2 className="heading rule pb-2.5 pt-2.5">{session.rounds.length === 1 ? 'La ronda' : `Las ${session.rounds.length} rondas`}</h2>
      <button onClick={onOpen} aria-label="Ver la hoja con todas las rondas" className="block w-full text-left">
        <span className="grid grid-cols-7 gap-1.5">
          {session.rounds.map((r) => (
            <span key={r.id} className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg bg-secondary leading-none">
              <span className="text-xs text-muted-foreground">{r.round_number}</span>
              <span className="text-sm font-extrabold">{nameOf(session, r.winner_id).slice(0, 2)}</span>
            </span>
          ))}
        </span>
        <span className="mt-2 block text-sm text-muted-foreground">Quién cerró cada una. Toca para ver la hoja.</span>
      </button>
    </section>
  );
}

/** Lo que aún no está en el saldo porque depende de quién gane. */
export function PendingNote({ session, className }: { session: RemigioSession; className?: string }) {
  const { price_per_game: game, price_per_reentry: reentry } = session;
  if (game <= 0 && reentry <= 0) return null;
  const count = session.players.reduce((sum, p) => sum + p.reentry_count, 0);
  const parts: ReactNode[] = [
    game > 0 && `${price(game)} de cada uno`,
    reentry > 0 && `${price(reentry)} por cada reenganche de los demás`,
  ].filter(Boolean);
  return (
    <p className={cn('rounded-2xl bg-secondary px-3.5 py-3 text-sm leading-snug', className)}>
      Al terminar, quien gane cobra además {parts.join(' y ')}.{reentry > 0 && count > 0 && ` Van ${count}.`}
    </p>
  );
}
