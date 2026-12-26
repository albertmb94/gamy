import { useState, useMemo } from 'react';
import { useStore } from '../store/useStore';
import { useRemigioStore } from '../store/useRemigioStore';
import { getBalance } from '../remigio/engine';
import { GameType } from '../types';
import { ACHIEVEMENTS } from '../utils/achievements';
import { cn } from '../utils/cn';
import { plural, signed } from '../utils/format';
import { EmptyState } from './EmptyState';
import { HistoryTabs } from './HistoryTabs';
import { PageHeader } from './PageHeader';

const ALL_TYPES: GameType[] = ['Estrategia', 'Cartas', 'Filler', 'Cooperativo', 'Dados', 'Puzzle', 'Construcción', 'Negociación', 'Destreza', 'Familiar', 'Abstracto', 'Duel'];

type StatsView = 'global' | 'game' | 'type' | 'remigio' | 'achievements';

export default function Stats() {
  const { players, matches, games, playerAchievements } = useStore();
  const remigioSessions = useRemigioStore(s => s.sessions);
  const [view, setView] = useState<StatsView>('global');
  const [filterGameId, setFilterGameId] = useState('');
  const [filterType, setFilterType] = useState<GameType | ''>('');
  const [filterExpansionId, setFilterExpansionId] = useState('');

  const baseGames = games.filter(g => !g.isExpansion);
  const filterExpansions = filterGameId ? games.filter(g => g.baseGameId === filterGameId) : [];

  const filteredMatches = useMemo(() => {
    return matches.filter(m => {
      if (view === 'game' && filterGameId && m.gameId !== filterGameId) return false;
      if (view === 'game' && filterExpansionId && !m.activeExpansionIds.includes(filterExpansionId)) return false;
      if (view === 'type' && filterType) {
        const game = games.find(g => g.id === m.gameId);
        if (!game || !game.types.includes(filterType)) return false;
      }
      return true;
    });
  }, [matches, view, filterGameId, filterType, filterExpansionId, games]);

  const rankings = useMemo(() => {
    return players.map(player => {
      const pMatches = filteredMatches.filter(m => m.playerIds.includes(player.id));
      const wins = pMatches.filter(m => m.winnerId === player.id).length;
      const losses = pMatches.length - wins;
      const winRate = pMatches.length > 0 ? (wins / pMatches.length) * 100 : 0;
      const totalPoints = pMatches.reduce((sum, m) => {
        const ps = m.playerScores.find(s => s.playerId === player.id);
        return sum + (ps?.total || 0);
      }, 0);
      const avgPoints = pMatches.length > 0 ? totalPoints / pMatches.length : 0;

      const sorted = [...pMatches].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      let bestStreak = 0;
      let currentStreak = 0;
      sorted.forEach(m => {
        if (m.winnerId === player.id) { currentStreak++; bestStreak = Math.max(bestStreak, currentStreak); }
        else currentStreak = 0;
      });

      return { player, total: pMatches.length, wins, losses, winRate, totalPoints, avgPoints, bestStreak };
    }).sort((a, b) => b.wins - a.wins || b.winRate - a.winRate);
  }, [players, filteredMatches]);

  const remigioRanking = useMemo(() => {
    const byName = new Map<string, { name: string; partidas: number; wins: number; rounds: number; balance: number }>();
    for (const s of remigioSessions) {
      for (const p of s.players) {
        const key = p.guest_name.trim().toLowerCase();
        if (!key) continue;
        const e = byName.get(key) ?? { name: p.guest_name.trim(), partidas: 0, wins: 0, rounds: 0, balance: 0 };
        e.partidas += 1;
        if (s.winner_id === p.id) e.wins += 1;
        e.rounds += p.total_rounds_won;
        e.balance += getBalance(s, p.id);
        byName.set(key, e);
      }
    }
    for (const e of byName.values()) e.balance = Math.round(e.balance * 100) / 100 || 0;
    return [...byName.values()].sort((a, b) => b.balance - a.balance || b.wins - a.wins);
  }, [remigioSessions]);

  const TABS: { key: StatsView; label: string }[] = [
    { key: 'global', label: 'General' },
    { key: 'game', label: 'Por juego' },
    { key: 'type', label: 'Por tipo' },
    { key: 'remigio', label: 'Remigio' },
    { key: 'achievements', label: 'Logros' },
  ];

  const boardGames = view === 'global' || view === 'game' || view === 'type';

  return (
    <div className="space-y-5">
      <PageHeader title="Ranking" subtitle={view === 'remigio' ? plural(remigioSessions.length, 'partida de remigio', 'partidas de remigio') : plural(filteredMatches.length, 'partida', 'partidas')} />
      <HistoryTabs />

      <div className="chip-row">
        {TABS.map(({ key, label }) => (
          <button key={key} onClick={() => { setView(key); setFilterGameId(''); setFilterType(''); setFilterExpansionId(''); }}
            aria-pressed={view === key} className={cn('chip', view === key && 'chip-active')}>
            {label}
          </button>
        ))}
      </div>

      {view === 'game' && (
        <div className="space-y-2">
          <select value={filterGameId} onChange={e => { setFilterGameId(e.target.value); setFilterExpansionId(''); }}
            aria-label="Juego" className="input-field">
            <option value="">Todos los juegos</option>
            {baseGames.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          {filterExpansions.length > 0 && (
            <select value={filterExpansionId} onChange={e => setFilterExpansionId(e.target.value)} aria-label="Expansión" className="input-field">
              <option value="">Con o sin expansiones</option>
              {filterExpansions.map(e => <option key={e.id} value={e.id}>Con {e.name}</option>)}
            </select>
          )}
        </div>
      )}

      {view === 'type' && (
        <div className="chip-row">
          {ALL_TYPES.map(t => (
            <button key={t} onClick={() => setFilterType(filterType === t ? '' : t)} aria-pressed={filterType === t}
              className={cn('chip', filterType === t && 'chip-marker')}>
              {t}
            </button>
          ))}
        </div>
      )}

      {boardGames && (rankings.length === 0 ? (
        <EmptyState title="Aún no hay jugadores">Añádelos en la pestaña Jugadores.</EmptyState>
      ) : (
        <ol className="rule divide-y divide-border">
          {rankings.map((r, idx) => (
            <li key={r.player.id} className="py-4">
              <RankLine position={idx + 1} name={r.player.name} score={String(r.wins)} unit={r.wins === 1 ? 'victoria' : 'victorias'} leads={idx === 0 && r.wins > 0} />
              {r.total > 0 ? (
                <Facts items={[
                  ['Partidas', String(r.total)],
                  ['Gana', `${r.winRate.toFixed(0)} %`],
                  ['Media', r.avgPoints.toLocaleString('es-ES', { maximumFractionDigits: 1 })],
                  ['Mejor racha', String(r.bestStreak)],
                ]} />
              ) : <p className="mt-1 pl-9 text-base text-muted-foreground">Sin partidas</p>}
            </li>
          ))}
        </ol>
      ))}

      {view === 'remigio' && (remigioRanking.length === 0 ? (
        <EmptyState title="Aún no hay partidas de remigio" />
      ) : (
        <ol className="rule divide-y divide-border">
          {remigioRanking.map((r, idx) => (
            <li key={r.name} className="py-4">
              <RankLine position={idx + 1} name={r.name} score={signed(r.balance)} unit="€" leads={idx === 0 && r.balance > 0} />
              <Facts items={[['Partidas', String(r.partidas)], ['Ganadas', String(r.wins)], ['Rondas ganadas', String(r.rounds)]]} />
            </li>
          ))}
        </ol>
      ))}

      {view === 'achievements' && (
        <ul className="rule divide-y divide-border">
          {Object.entries(ACHIEVEMENTS).map(([id, info]) => {
            const unlocked = players.filter(p => playerAchievements.some(a => a.achievementId === id && a.playerId === p.id));
            return (
              <li key={id} className="flex gap-3.5 py-4">
                <span aria-hidden className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', unlocked.length > 0 ? 'bg-marker' : 'bg-secondary text-muted-foreground')}>{info.icon}</span>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold leading-tight">{info.name}</h3>
                  <p className="text-base text-muted-foreground">{info.description}</p>
                  <p className="mt-1 text-base font-semibold">{unlocked.length > 0 ? unlocked.map(p => p.name).join(', ') : 'Nadie todavía'}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RankLine({ position, name, score, unit, leads }: { position: number; name: string; score: string; unit: string; leads: boolean }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="w-6 shrink-0 text-base font-semibold text-muted-foreground tabular-nums">{position}</span>
      <span className="min-w-0 flex-1 truncate text-2xl font-extrabold tracking-[-0.03em]">{name}</span>
      <span className={cn('shrink-0 rounded-lg px-2 py-0.5 tabular-nums', leads && 'bg-marker')}>
        <span className="text-2xl font-extrabold tracking-[-0.03em]">{score}</span> <span className="text-sm font-semibold">{unit}</span>
      </span>
    </div>
  );
}

function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 pl-9 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="flex gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
