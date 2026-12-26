import { useMemo, useState } from 'react';
import { Pencil, Trash2, Check } from 'lucide-react';
import { useStore } from '../store/useStore';
import { ACHIEVEMENTS } from '../utils/achievements';
import { cn } from '../utils/cn';
import { plural } from '../utils/format';
import { EmptyState } from './EmptyState';
import { HistoryTabs } from './HistoryTabs';
import { PageHeader } from './PageHeader';
import { ConfirmDialog } from './ui/ConfirmDialog';

const COLORS = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316', '#14B8A6', '#6366F1'];

export default function Players() {
  const { players, matches, playerAchievements, addPlayer, updatePlayer, deletePlayer } = useStore();
  const [newName, setNewName] = useState('');
  const [selectedColor, setSelectedColor] = useState(COLORS[0]);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const handleAdd = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (!addPlayer(trimmed, selectedColor)) {
      setError(`Ya existe un jugador llamado "${trimmed}".`);
      return;
    }
    setError('');
    setNewName('');
    setSelectedColor(COLORS[(players.length + 1) % COLORS.length]);
  };

  const saveRename = (playerId: string) => {
    const ok = updatePlayer(playerId, { name: editName });
    if (ok) {
      setError('');
      setEditId(null);
    } else {
      setError(editName.trim() ? 'Ya existe otro jugador con ese nombre.' : 'El nombre no puede quedar vacío.');
    }
  };

  // Ordenar jugadores por victorias para una vista tipo "ranking"
  const sortedPlayers = useMemo(() => {
    const winsByPlayer = new Map<string, number>();
    for (const m of matches) {
      if (m.winnerId) winsByPlayer.set(m.winnerId, (winsByPlayer.get(m.winnerId) || 0) + 1);
    }
    return [...players].sort((a, b) => (winsByPlayer.get(b.id) || 0) - (winsByPlayer.get(a.id) || 0));
  }, [players, matches]);

  return (
    <div className="space-y-5">
      <PageHeader title="Jugadores" subtitle={plural(players.length, 'jugador', 'jugadores')} />
      <HistoryTabs />

      {players.length > 0 ? (
        <ul className="divide-y divide-border border-b border-border">
          {sortedPlayers.map(player => {
            const playerMatches = matches.filter(m => m.playerIds.includes(player.id));
            const wins = playerMatches.filter(m => m.winnerId === player.id).length;
            const unlocked = playerAchievements.filter(a => a.playerId === player.id && ACHIEVEMENTS[a.achievementId]);
            return (
              <li key={player.id} className="flex items-center gap-3 py-3.5">
                <span aria-hidden className="h-11 w-3.5 shrink-0 rounded-[5px]" style={{ backgroundColor: player.color }} />
                {editId === player.id ? (
                  <div className="flex flex-1 gap-2">
                    <input value={editName} onChange={e => setEditName(e.target.value)} aria-label={`Nombre de ${player.name}`} autoFocus
                      onKeyDown={e => { if (e.key === 'Enter') saveRename(player.id); if (e.key === 'Escape') setEditId(null); }}
                      className="input-field min-w-0 flex-1" />
                    <button onClick={() => saveRename(player.id)} aria-label="Guardar nombre" className="btn btn-primary w-12 px-0"><Check className="h-5 w-5" /></button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xl font-extrabold tracking-[-0.02em]">{player.name}</p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {playerMatches.length === 0 ? 'Sin partidas todavía' : <><span className="mark">{plural(wins, 'victoria', 'victorias')}</span> en {plural(playerMatches.length, 'partida', 'partidas')}</>}
                      </p>
                    </div>
                    {unlocked.length > 0 && (
                      <span className="flex items-center gap-1.5">
                        {unlocked.map(a => <span key={a.achievementId} role="img" aria-label={ACHIEVEMENTS[a.achievementId].name} title={ACHIEVEMENTS[a.achievementId].name}>{ACHIEVEMENTS[a.achievementId].icon}</span>)}
                      </span>
                    )}
                    <button aria-label={`Cambiar el nombre de ${player.name}`} onClick={() => { setError(''); setEditId(player.id); setEditName(player.name); }}
                      className="flex h-11 w-9 items-center justify-center text-muted-foreground hover:text-foreground"><Pencil className="h-5 w-5" /></button>
                    <button aria-label={`Eliminar a ${player.name}`} onClick={() => setDeleteTarget(player.id)}
                      className="-mr-2 flex h-11 w-9 items-center justify-center text-muted-foreground hover:text-destructive"><Trash2 className="h-5 w-5" /></button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="Aún no hay jugadores">Añade a quien se siente a la mesa.</EmptyState>
      )}

      {error && <p role="alert" className="text-base font-semibold text-destructive">{error}</p>}

      <section className="rule pt-4">
        <h2 className="heading mb-3">Añadir jugador</h2>
        <div className="flex gap-2">
          <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nombre" aria-label="Nombre del jugador"
            onKeyDown={e => e.key === 'Enter' && handleAdd()} className="input-field min-w-0 flex-1" />
          <button onClick={handleAdd} disabled={!newName.trim()} className="btn btn-primary">Añadir</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {COLORS.map((c, i) => (
            <button key={c} aria-label={`Color ${i + 1}`} aria-pressed={selectedColor === c} onClick={() => setSelectedColor(c)}
              className={cn('flex h-11 w-11 items-center justify-center rounded-xl', selectedColor === c && 'ring-[3px] ring-foreground ring-offset-2')}
              style={{ backgroundColor: c }} />
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Eliminar jugador"
        description={(() => {
          const n = deleteTarget ? matches.filter(m => m.playerIds.includes(deleteTarget)).length : 0;
          return n > 0
            ? `Se eliminarán también sus logros y las ${n} partidas en las que jugó, que desaparecerán del historial de todos. Esta acción no se puede deshacer.`
            : 'Esta acción no se puede deshacer.';
        })()}
        confirmText="Eliminar"
        cancelText="Cancelar"
        destructive
        onConfirm={() => {
          if (deleteTarget) deletePlayer(deleteTarget);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}