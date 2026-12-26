import { cn } from '../../utils/cn';
import { price, signed } from '../../utils/format';
import { getAccount, getBalance, transactionLabel, type RemigioAccount } from '../engine';
import type { RemigioSession } from '../types';
import { SheetGutter, isNarrow } from './Sheet';

export const playsForMoney = (s: RemigioSession): boolean =>
  s.price_per_round > 0 || s.price_per_game > 0 || s.price_per_reentry > 0;

/** Saldo provisional al pie de la hoja, en sus mismas columnas. */
export function RunningAccounts({ session }: { session: RemigioSession }) {
  return (
    <>
      <div className="rule col-span-full mt-5 pt-2.5">
        <h2 className="heading sticky left-2 inline-block pl-1.5">Cuentas hasta ahora</h2>
      </div>
      <SheetGutter header />
      {session.players.map((p) => (
        <div key={p.id} className={cn('pt-1 text-center font-bold', isNarrow(session.players.length) ? 'text-sm tracking-[-0.05em]' : 'text-xl tracking-[-0.03em]')}>{signed(getBalance(session, p.id))}</div>
      ))}
    </>
  );
}

const LINES: [keyof RemigioAccount, label: string, short: string][] = [
  ['roundsWon', 'Rondas ganadas', 'Rondas +'],
  ['roundsLost', 'Rondas perdidas', 'Rondas −'],
  ['game', 'Partida', 'Partida'],
  ['reentries', 'Reenganches', 'Reeng.'],
];

/** Desglose final: de dónde sale lo que gana o paga cada uno. */
export function FinalAccounts({ session }: { session: RemigioSession }) {
  const accounts = session.players.map((p) => ({ player: p, account: getAccount(session, p.id) }));
  const nameOf = (id?: string) => session.players.find((p) => p.id === id)?.guest_name ?? '';
  const total = (playerId: string, value: number) => (
    <span className={cn('whitespace-nowrap rounded-md px-1 py-0.5 text-base font-extrabold tracking-[-0.03em]', playerId === session.winner_id && 'bg-marker')}>{signed(value)}</span>
  );
  const head = 'pb-1 text-sm font-bold';
  const muted = 'font-semibold text-muted-foreground';
  const strong = 'border-t-[3px] border-foreground pt-2';

  return (
    <section>
      <h2 className="heading rule pt-2.5">Cuentas en euros</h2>
      {isNarrow(session.players.length) ? (
        // Mucha gente: un jugador por fila, que siempre cabe.
        <table className="mt-1.5 w-full table-fixed text-center text-sm tracking-[-0.03em]">
          <thead>
            <tr className="text-xs">
              <th scope="col" className="w-[24%]"><span className="sr-only">Jugador</span></th>
              {LINES.map(([key, label, short]) => <th key={key} scope="col" title={label} className={cn('px-1 pb-1 align-bottom leading-tight', muted)}>{short}</th>)}
              <th scope="col" className="w-[18%] pb-1 align-bottom font-extrabold">Total</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map(({ player, account }) => (
              <tr key={player.id} className="border-t border-border">
                <th scope="row" className="truncate py-2 text-left font-bold">{player.guest_name}</th>
                {LINES.map(([key]) => <td key={key}>{signed(account[key])}</td>)}
                <td>{total(player.id, account.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="mt-1.5 w-full table-fixed text-center text-sm">
          <thead>
            <tr>
              <th scope="col" className="w-28"><span className="sr-only">Concepto</span></th>
              {accounts.map(({ player }) => <th key={player.id} scope="col" className={cn('truncate', head)}>{player.guest_name}</th>)}
            </tr>
          </thead>
          <tbody>
            {LINES.map(([key, label]) => (
              <tr key={key}>
                <th scope="row" className={cn('whitespace-nowrap py-1.5 text-left text-xs', muted)}>{label}</th>
                {accounts.map(({ player, account }) => <td key={player.id}>{signed(account[key])}</td>)}
              </tr>
            ))}
            <tr>
              <th scope="row" className={cn('text-left text-lg font-extrabold', strong)}>Total</th>
              {accounts.map(({ player, account }) => <td key={player.id} className={strong}>{total(player.id, account.total)}</td>)}
            </tr>
          </tbody>
        </table>
      )}

      <details className="mt-4 border-y border-border">
        <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold">Quién paga a quién, pago a pago</summary>
        <ul className="space-y-1.5 pb-4 text-sm">
          {session.transactions.map((t) => (
            <li key={t.id} className="flex justify-between gap-3">
              <span><span className="text-muted-foreground">{transactionLabel(t)}:</span> {nameOf(t.game_player_id)} paga a {nameOf(t.recipient_id)}</span>
              <span className="shrink-0 font-bold tabular-nums">{price(t.amount)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
