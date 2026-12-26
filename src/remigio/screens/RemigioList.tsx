import { Plus, Settings } from 'lucide-react';
import { EmptyState } from '../../components/EmptyState';
import { PageHeader } from '../../components/PageHeader';
import { useRemigioStore } from '../../store/useRemigioStore';
import { shortDate } from '../../utils/dates';
import { plural } from '../../utils/format';
import { sessionPhase } from '../engine';
import type { RemigioSession } from '../types';

function ActiveSession({ session, onOpen }: { session: RemigioSession; onOpen: () => void }) {
  const paused = sessionPhase(session) === 'paused';
  const ahead = [...session.players].sort((a, b) => a.current_score - b.current_score);
  return (
    <button onClick={onOpen} className="panel block w-full p-4 text-left">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-xl font-extrabold tracking-[-0.02em]">{session.name}</span>
          <span className="text-sm text-muted-foreground">{shortDate(session.created_at)}, {plural(session.rounds.length, 'ronda', 'rondas')}</span>
        </span>
        <span className="mark shrink-0 text-sm">{paused ? 'En pausa' : 'Seguir'}</span>
      </span>
      <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-base">
        {ahead.map((p) => (
          <span key={p.id}>{p.guest_name} <span className="font-extrabold tabular-nums">{p.current_score}</span></span>
        ))}
      </span>
    </button>
  );
}

export function RemigioList() {
  const { sessions, goNew, goSettings, openSession } = useRemigioStore();
  const active = sessions.filter((s) => s.status !== 'finished');
  const finished = sessions.filter((s) => s.status === 'finished');

  return (
    <div className="space-y-6 pb-[calc(7rem+env(safe-area-inset-bottom))]">
      <PageHeader
        title="Remigio"
        subtitle={plural(sessions.length, 'partida', 'partidas')}
        action={
          <div className="flex gap-2">
            <button onClick={goSettings} aria-label="Ajustes de remigio" className="icon-btn h-12 w-12"><Settings className="h-5 w-5" /></button>
            <button onClick={goNew} className="btn btn-marker h-12"><Plus className="h-5 w-5" strokeWidth={2.6} /> Partida</button>
          </div>
        }
      />

      {active.length > 0 && (
        <section className="space-y-3">
          <h2 className="heading">Sin terminar</h2>
          {active.map((s) => <ActiveSession key={s.id} session={s} onOpen={() => openSession(s.id)} />)}
        </section>
      )}

      {finished.length > 0 && (
        <section>
          <h2 className="heading mb-2">Terminadas</h2>
          <div className="divide-y divide-border border-y border-border">
            {finished.map((s) => {
              const winner = s.players.find((p) => p.id === s.winner_id);
              return (
                <button key={s.id} onClick={() => openSession(s.id)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-base font-bold">{s.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {shortDate(s.created_at)}, {plural(s.players.length, 'jugador', 'jugadores')}, {plural(s.rounds.length, 'ronda', 'rondas')}
                    </span>
                  </span>
                  {winner && <span className="mark max-w-[40%] shrink-0 truncate text-sm">{winner.guest_name}</span>}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {sessions.length === 0 && (
        <EmptyState title="Aún no hay partidas">
          <button onClick={goNew} className="btn btn-primary mt-2">Empezar la primera</button>
        </EmptyState>
      )}
    </div>
  );
}
