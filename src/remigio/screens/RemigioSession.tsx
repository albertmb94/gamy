import { useEffect, useMemo, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ModalOverlay } from '../../components/ui/ModalOverlay';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState } from '../../components/EmptyState';
import { useRemigioStore } from '../../store/useRemigioStore';
import { plural, price } from '../../utils/format';
import { buildSheet, replaySession, sessionPhase } from '../engine';
import type { RemigioSession as Session } from '../types';
import { FinalAccounts, RunningAccounts, playsForMoney } from '../components/Accounts';
import { RoundEntry } from '../components/RoundEntry';
import { Sheet, SheetGutter } from '../components/Sheet';

/** Con más rondas, las filas se estrechan para no perder de vista el final. */
const ROOMY_ROUNDS = 6;

function rules(s: Session): string {
  const stakes = [
    s.price_per_round > 0 && `ronda ${price(s.price_per_round)}`,
    s.price_per_game > 0 && `partida ${price(s.price_per_game)}`,
    s.price_per_reentry > 0 && `reenganche ${price(s.price_per_reentry)}`,
  ].filter(Boolean).join(', ');
  return `A ${s.target_score}.${stakes ? ` ${stakes.charAt(0).toUpperCase()}${stakes.slice(1)}` : ' Sin dinero'}`;
}

export function RemigioSession({ sessionId }: { sessionId: string }) {
  const { sessions, setStatus, remove, goList, goNew, addRound, updateLastRound } = useRemigioStore();
  const session = sessions.find((s) => s.id === sessionId);
  const [entry, setEntry] = useState<'add' | 'correct' | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const sheet = useMemo(() => (session ? buildSheet(session) : []), [session]);
  const beforeLast = useMemo(
    () => (session && entry === 'correct' ? replaySession(session, session.rounds.slice(0, -1)) : null),
    [session, entry],
  );
  const playing = !!session && sessionPhase(session) !== 'finished';

  // En una partida larga, lo que importa es la última ronda.
  useEffect(() => {
    if (playing && !entry) endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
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
  const isPaused = phase === 'paused';
  const roundCount = session.rounds.length;
  const last = session.rounds[roundCount - 1];
  const winner = session.players.find((p) => p.id === session.winner_id);

  if (entry === 'correct' && beforeLast && last) {
    return (
      <RoundEntry
        base={beforeLast}
        initial={Object.fromEntries(last.scores.map((s) => [s.game_player_id, String(s.points)]))}
        title={`Corregir ronda ${last.round_number}`}
        submitLabel="Guardar corrección"
        onCancel={() => setEntry(null)}
        onSubmit={(points, winnerId) => { updateLastRound(session.id, points, winnerId); setEntry(null); }}
      />
    );
  }
  if (entry === 'add') {
    return (
      <RoundEntry
        base={session}
        title={`Ronda ${roundCount + 1}`}
        submitLabel="Cerrar ronda"
        onCancel={() => setEntry(null)}
        onSubmit={(points, winnerId) => { addRound(session.id, points, winnerId); setEntry(null); }}
      />
    );
  }

  const money = playsForMoney(session);
  const canCorrect = roundCount > 0;
  const close = (action: () => void) => () => { setMenu(false); action(); };

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title={winner ? `Gana ${winner.guest_name}` : session.name}
        subtitle={winner ? `${plural(roundCount, 'ronda', 'rondas')}, ${plural(winner.current_score, 'punto', 'puntos')}. ${session.name}` : rules(session)}
        onBack={goList}
        action={<button onClick={() => setMenu(true)} aria-label="Opciones de la partida" className="icon-btn"><MoreHorizontal className="h-6 w-6" strokeWidth={2.6} /></button>}
      />

      <div className="mb-6 mt-5 space-y-6">
        <Sheet players={session.players} rows={sheet} dense={winner ? roundCount > 3 : roundCount > ROOMY_ROUNDS}>
          {playing && (
            <>
              <SheetGutter>{roundCount + 1}</SheetGutter>
              {session.players.map((p) => (
                <div key={p.id} className="flex h-[3.25rem] items-center justify-center border-t border-border">
                  {p.status === 'active' && <span className="mx-1 h-10 w-full max-w-[4.125rem] rounded-lg bg-secondary" />}
                </div>
              ))}
              {money && roundCount > 0 && <RunningAccounts session={session} />}
            </>
          )}
        </Sheet>
        {!playing && money && <FinalAccounts session={session} />}
      </div>

      <div ref={endRef} />
      <div className="sticky bottom-0 z-20 -mx-[1.125rem] mt-auto bg-background px-[1.125rem] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2">
        {phase === 'finished' ? (
          <div className="flex gap-2">
            <button onClick={goNew} className="btn btn-lg btn-primary flex-1 px-3">Partida nueva</button>
            {canCorrect && <button onClick={() => setEntry('correct')} className="btn btn-lg btn-secondary flex-1 px-3">Corregir ronda {last.round_number}</button>}
          </div>
        ) : isPaused ? (
          <button onClick={() => setStatus(session.id, 'in_progress')} className="btn btn-lg btn-marker w-full">Reanudar partida</button>
        ) : (
          <button onClick={() => setEntry('add')} className="btn btn-lg btn-primary w-full">Apuntar ronda {roundCount + 1}</button>
        )}
      </div>

      {menu && (
        <ModalOverlay onClick={() => setMenu(false)} top>
          <div role="dialog" aria-modal="true" aria-label="Opciones de la partida" className="modal-panel space-y-2 p-5" onClick={(e) => e.stopPropagation()}>
            {winner && <p className="pb-2 text-base text-muted-foreground">{rules(session)}</p>}
            {canCorrect && (
              <button onClick={close(() => setEntry('correct'))} className="btn btn-lg btn-secondary w-full">Corregir ronda {last.round_number}</button>
            )}
            {phase === 'in_progress' && (
              <button onClick={close(() => setStatus(session.id, 'paused'))} className="btn btn-lg btn-secondary w-full">Pausar partida</button>
            )}
            <button onClick={close(() => setConfirmDelete(true))} className="btn btn-lg btn-danger w-full">Eliminar partida</button>
            <button onClick={() => setMenu(false)} className="btn btn-lg w-full">Cerrar</button>
          </div>
        </ModalOverlay>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Eliminar partida"
        description={`Se borrarán «${session.name}», sus rondas y sus cuentas. Esta acción no se puede deshacer.`}
        confirmText="Eliminar"
        destructive
        onConfirm={() => { setConfirmDelete(false); remove(session.id); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
