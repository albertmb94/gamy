import { useMemo, useRef, useEffect, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ModalOverlay } from '../../components/ui/ModalOverlay';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState } from '../../components/EmptyState';
import { useRemigioStore } from '../../store/useRemigioStore';
import { plural, price } from '../../utils/format';
import { buildSheet, lastPrices, playsForMoney, replaySession, sessionPhase, withTargetOver } from '../engine';
import type { RemigioSession as Session } from '../types';
import { PaymentsList, PaymentsTable, PendingNote, RoundStrip, Transfers } from '../components/Summary';
import { PricesDialog } from '../components/PricesDialog';
import { RoundEntry } from '../components/RoundEntry';
import { Sheet, SheetGutter, useSheetLayout } from '../components/Sheet';

/** Con más rondas, las filas se estrechan para no perder de vista el final. */
const ROOMY_ROUNDS = 6;

function rules(s: Session): string {
  const { price_per_round: round, price_per_game: game, price_per_reentry: reentry } = s;
  if (!playsForMoney(s)) return `A ${s.target_score}. Sin precios`;
  if (round === game && game === reentry) return `A ${s.target_score}. Todo a ${price(round)}`;
  const stakes = [
    round > 0 && `ronda ${price(round)}`,
    game > 0 && `partida ${price(game)}`,
    reentry > 0 && `reenganche ${price(reentry)}`,
  ].filter(Boolean).join(', ');
  return `A ${s.target_score}. ${stakes.charAt(0).toUpperCase()}${stakes.slice(1)}`;
}

export function RemigioSession({ sessionId }: { sessionId: string }) {
  const { sessions, setStatus, setPrices, applyTargetRule, remove, goList, goNew, addRound, updateLastRound } = useRemigioStore();
  const session = sessions.find((s) => s.id === sessionId);
  const [entry, setEntry] = useState<'add' | 'correct' | null>(null);
  /** Partida terminada: la hoja, en vez del resumen de pagos. */
  const [showSheet, setShowSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editPrices, setEditPrices] = useState(false);
  const [confirmRule, setConfirmRule] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const { wide, beside } = useSheetLayout(session?.players.length ?? 2);

  const sheet = useMemo(() => (session ? buildSheet(session) : []), [session]);
  const beforeLast = useMemo(
    () => (session && entry === 'correct' ? replaySession(session, session.rounds.slice(0, -1)) : null),
    [session, entry],
  );
  const oldRule = useMemo(() => !!session && withTargetOver(session) !== null, [session]);
  const playing = !!session && sessionPhase(session) !== 'finished';

  // En una partida larga, lo que importa es la última ronda.
  useEffect(() => {
    const main = endRef.current?.closest('main');
    if (playing && !entry) main?.scrollTo({ top: main.scrollHeight });
  }, [playing, entry, sheet.length]);

  if (!session) {
    return (
      <div className="space-y-5">
        <PageHeader title="Partida" onBack={goList} />
        <EmptyState title="Esta partida ya no existe" />
      </div>
    );
  }

  const phase = sessionPhase(session);
  const roundCount = session.rounds.length;
  const last = session.rounds[roundCount - 1];
  const winner = session.players.find((p) => p.id === session.winner_id);
  const money = playsForMoney(session);
  const canCorrect = roundCount > 0;
  const summary = phase === 'finished' && money && !showSheet;
  const close = (action: () => void) => () => { setMenu(false); action(); };

  const finishedActions = (
    <>
      <button onClick={goNew} className="btn btn-lg btn-primary flex-1 px-3">Partida nueva</button>
      {canCorrect && <button onClick={() => setEntry('correct')} className="btn btn-lg btn-secondary flex-1 px-3">Corregir ronda {last.round_number}</button>}
    </>
  );

  const header = (
    <PageHeader
      title={winner ? `Gana ${winner.guest_name}` : session.name}
      subtitle={winner ? `${plural(roundCount, 'ronda', 'rondas')}, ${plural(winner.current_score, 'punto', 'puntos')}. ${session.name}` : rules(session)}
      onBack={phase === 'finished' && money && showSheet ? () => setShowSheet(false) : goList}
      action={
        <div className="flex items-center gap-2">
          {wide && phase === 'finished' && !entry && <div className="flex gap-2">{finishedActions}</div>}
          <button onClick={() => setMenu(true)} aria-label="Opciones de la partida" className="icon-btn"><MoreHorizontal className="h-6 w-6" strokeWidth={2.6} /></button>
        </div>
      }
    />
  );

  const noPrices = (
    <section className="rounded-[1.125rem] bg-marker p-4">
      <h2 className="heading">Esta partida se apuntó sin precios</h2>
      <p className="mb-3 mt-1 text-base leading-snug">Ponlos ahora y salen los pagos de {roundCount === 1 ? 'la ronda' : `las ${roundCount} rondas`}.</p>
      <button onClick={() => setEditPrices(true)} className="btn btn-primary w-full max-w-xs">Poner precios</button>
    </section>
  );

  const screen = () => {
    if (entry === 'correct' && beforeLast && last) {
      return (
        <RoundEntry
          key={`correct-${last.id}`}
          base={beforeLast}
          initial={Object.fromEntries(last.scores.map((s) => [s.game_player_id, String(s.points)]))}
          title={`Corregir ronda ${last.round_number}`}
          submitLabel="Guardar corrección"
          header={header}
          onCancel={() => setEntry(null)}
          onSubmit={(points, winnerId) => { updateLastRound(session.id, points, winnerId); setEntry(null); setShowSheet(false); }}
        />
      );
    }
    // En tablet, la hoja siempre tiene la ronda siguiente lista para apuntar.
    if (entry === 'add' || (wide && (phase === 'in_progress' || phase === 'waiting'))) {
      return (
        <RoundEntry
          key={`add-${roundCount}`}
          base={session}
          title={`Ronda ${roundCount + 1}`}
          submitLabel={`Cerrar ronda ${roundCount + 1}`}
          header={header}
          note={money && roundCount > 0 && <PendingNote session={session} />}
          onStart={() => setEntry('add')}
          onCancel={wide ? undefined : () => setEntry(null)}
          onSubmit={(points, winnerId) => { addRound(session.id, points, winnerId); setEntry(null); }}
        />
      );
    }

    if (summary) {
      return (
        <div className="flex min-h-full flex-col">
          {header}
          <section className="mt-4">
            <h2 className="heading rule pb-1.5 pt-2.5">Pagos de la partida</h2>
            {wide ? <PaymentsTable session={session} /> : <PaymentsList session={session} />}
          </section>
          {wide ? (
            <div className="mt-auto grid grid-cols-[1fr_20rem] items-start gap-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6">
              <Transfers session={session} />
              <RoundStrip session={session} onOpen={() => setShowSheet(true)} />
            </div>
          ) : (
            <>
              <div className="mt-4"><Transfers session={session} /></div>
              <button onClick={() => setShowSheet(true)} className="btn mx-auto mt-4 underline underline-offset-4">Ver la hoja de rondas</button>
              <Footer><div className="flex gap-2">{finishedActions}</div></Footer>
            </>
          )}
        </div>
      );
    }

    return (
      <div className="flex min-h-full flex-col">
        {header}
        <div className="mb-6 mt-4 space-y-5">
          <Sheet players={session.players} rows={sheet} money={money} beside={beside} dense={phase === 'finished' ? roundCount > 4 : roundCount > ROOMY_ROUNDS}>
            {playing && (
              <>
                <SheetGutter>{roundCount + 1}</SheetGutter>
                {session.players.map((p) => (
                  <div key={p.id} className="flex h-[3.25rem] items-center justify-center border-t border-border">
                    {p.status === 'active' && <span className="mx-1 h-10 w-full max-w-[4.125rem] rounded-lg bg-secondary" />}
                  </div>
                ))}
              </>
            )}
          </Sheet>
          {playing && money && roundCount > 0 && <PendingNote session={session} />}
          {!playing && !money && noPrices}
        </div>
        <div ref={endRef} />
        {phase === 'finished' ? !wide && <Footer><div className="flex gap-2">{finishedActions}</div></Footer>
          : phase === 'paused' ? <Footer><button onClick={() => setStatus(session.id, 'in_progress')} className="btn btn-lg btn-marker w-full">Reanudar partida</button></Footer>
          : <Footer><button onClick={() => setEntry('add')} className="btn btn-lg btn-primary w-full">Apuntar ronda {roundCount + 1}</button></Footer>}
      </div>
    );
  };

  return (
    <>
      {screen()}

      {menu && (
        <ModalOverlay onClick={() => setMenu(false)} top>
          <div role="dialog" aria-modal="true" aria-label="Opciones de la partida" className="modal-panel space-y-2 p-5" onClick={(e) => e.stopPropagation()}>
            {winner && <p className="pb-2 text-base text-muted-foreground">{rules(session)}</p>}
            {canCorrect && (
              <button onClick={close(() => setEntry('correct'))} className="btn btn-lg btn-secondary w-full">Corregir ronda {last.round_number}</button>
            )}
            <button onClick={close(() => setEditPrices(true))} className="btn btn-lg btn-secondary w-full">{money ? 'Cambiar precios' : 'Poner precios'}</button>
            {oldRule && (
              <button onClick={close(() => setConfirmRule(true))} className="btn btn-lg btn-secondary w-full">Contar {session.target_score} como reenganche</button>
            )}
            {phase === 'in_progress' && (
              <button onClick={close(() => { setEntry(null); setStatus(session.id, 'paused'); })} className="btn btn-lg btn-secondary w-full">Pausar partida</button>
            )}
            <button onClick={close(() => setConfirmDelete(true))} className="btn btn-lg btn-danger w-full">Eliminar partida</button>
            <button onClick={() => setMenu(false)} className="btn btn-lg w-full">Cerrar</button>
          </div>
        </ModalOverlay>
      )}

      {editPrices && (
        <PricesDialog
          session={session}
          suggested={lastPrices(sessions)}
          onSave={(prices) => { setEditPrices(false); setPrices(session.id, prices); }}
          onClose={() => setEditPrices(false)}
        />
      )}

      <ConfirmDialog
        open={confirmRule}
        title={`Contar ${session.target_score} como reenganche`}
        description={`Esta partida es de cuando solo contaba pasar de ${session.target_score}. Se rehacen puntos, reenganches y saldos; lo apuntado en cada ronda no cambia.`}
        confirmText="Recalcular"
        onConfirm={() => { setConfirmRule(false); setEntry(null); applyTargetRule(session.id); }}
        onCancel={() => setConfirmRule(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Eliminar partida"
        description={`Se borrarán «${session.name}», sus rondas y sus cuentas. Esta acción no se puede deshacer.`}
        confirmText="Eliminar"
        destructive
        onConfirm={() => { setConfirmDelete(false); remove(session.id); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

/** Botones siempre a mano, al pie de la pantalla. */
function Footer({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 -mx-[1.125rem] mt-auto bg-background px-[1.125rem] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2">
      {children}
    </div>
  );
}
