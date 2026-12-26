import { useMemo, useState } from 'react';
import { Pencil, Trash2, X, Spade } from 'lucide-react';
import { useStore } from '../store/useStore';
import { useRemigioStore } from '../store/useRemigioStore';
import { sessionPhase, statusLabel } from '../remigio/engine';
import { cn } from '../utils/cn';
import { longDate, shortDate } from '../utils/dates';
import { plural } from '../utils/format';
import { useModalLock } from '../utils/useModalLock';
import { ModalOverlay } from './ui/ModalOverlay';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Game, MatchRecord, PlayerScore, ScoreCategory } from '../types';
import { computeTotal, leaders, matchCategories, sameScores, withScore, type Scores } from '../utils/scoring';
import { SUPREMACY_TYPES, isDuelPadGame } from '../utils/duelPad';
import { EmptyState } from './EmptyState';
import { GameImage } from './GameImage';
import { HistoryTabs } from './HistoryTabs';
import { PageHeader } from './PageHeader';
import { PlayPile } from './PlayPile';
import { ScoreTable } from './ScoreTable';
import { countPlays } from './Shelves';
import { WinnerPicker, type SpecialVictory } from './WinnerPicker';

type Entry =
  | { kind: 'match'; date: string; id: string }
  | { kind: 'remigio'; date: string; id: string };

/** Borrador de edición completa de una partida. */
interface MatchEditDraft {
  gameId: string;
  date: string; // valor para input datetime-local (hora local)
  playerIds: string[];
  scores: Record<string, Scores>;
  /** Elegido a mano; vacío = quien tenga más puntos. */
  winnerId: string;
  sup: SpecialVictory | null;
}

/** Partidas cuyo juego ya no existe: se pueden abrir, corregir y borrar. */
function missingGame(id: string): Game {
  return {
    id,
    name: 'Juego eliminado',
    types: [],
    isExpansion: false,
    expansionIds: [],
    scoringTemplate: { type: 'simple', categories: [] },
    createdAt: '',
  };
}

/** ISO → valor válido para <input type="datetime-local"> en hora local. */
function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "50 – 44" entre dos (primero quien gana); si no, los puntos de quien gana. */
function pointsText(match: MatchRecord): string {
  const rows = [...match.playerScores].sort((a, b) =>
    Number(b.playerId === match.winnerId) - Number(a.playerId === match.winnerId) || b.total - a.total);
  if (rows.length === 0) return '';
  return rows.length === 2 ? `${rows[0].total} – ${rows[1].total}` : plural(rows[0].total, 'punto', 'puntos');
}

export default function History() {
  const { matches, games, players, deleteMatch, updateMatch } = useStore();
  const remigioSessions = useRemigioStore(s => s.sessions);
  const openRemigioModule = useRemigioStore(s => s.openModule);
  const openRemigioSession = useRemigioStore(s => s.openSession);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<MatchEditDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [filterGameId, setFilterGameId] = useState('');

  const baseGames = games.filter(g => !g.isExpansion || matches.some(m => m.gameId === g.id));
  const sortedMatches = useMemo(
    () => [...matches].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [matches],
  );

  const filteredMatches = useMemo(() => sortedMatches.filter(m => {
    if (filterGameId && m.gameId !== filterGameId && filterGameId !== 'remigio') return false;
    if (filterGameId === 'remigio') return false;
    return true;
  }), [sortedMatches, filterGameId]);

  // La pila es del año en curso; en enero, hasta que se juegue, la de siempre.
  const year = new Date().getFullYear();
  const pile = useMemo(() => {
    const thisYear = matches.filter(m => new Date(m.date).getFullYear() === year);
    return { ofYear: thisYear.length > 0, plays: countPlays(thisYear.length > 0 ? thisYear : matches) };
  }, [matches, year]);

  const showRemigio = filterGameId === '' || filterGameId === 'remigio';
  const entries: Entry[] = useMemo(() => {
    const base: Entry[] = [
      ...filteredMatches.map(m => ({ kind: 'match' as const, date: m.date, id: m.id })),
      ...(showRemigio ? remigioSessions.map(s => ({ kind: 'remigio' as const, date: s.created_at, id: s.id })) : []),
    ];
    return base.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [filteredMatches, showRemigio, remigioSessions]);

  const openRemigio = (id: string) => { openRemigioModule(); openRemigioSession(id); };

  const detailMatch = detailId ? matches.find(m => m.id === detailId) : null;
  const detailGame = detailMatch
    ? games.find(g => g.id === detailMatch.gameId) ?? missingGame(detailMatch.gameId)
    : null;

  // Bloquea el scroll de fondo mientras el detalle/edición está abierto.
  useModalLock(!!detailMatch);

  const closeDetail = () => { setDetailId(null); setEditDraft(null); };

  /** Categorías que puntúan; al cambiar de juego no se arrastran expansiones. */
  const categoriesOf = (game: Game): ScoreCategory[] =>
    matchCategories(
      game,
      detailMatch && game.id === detailMatch.gameId
        ? detailMatch.activeExpansionIds.map(eid => games.find(g => g.id === eid))
        : [],
    );

  /**
   * Total de un jugador en el borrador. Si no se han tocado sus puntos se
   * respeta el guardado: la plantilla del juego puede haber cambiado desde
   * entonces y recalcularlo lo dejaría a 0.
   */
  const draftTotal = (draft: MatchEditDraft, game: Game, cats: ScoreCategory[], pid: string): number => {
    const scores = draft.scores[pid] || {};
    const stored = detailMatch?.playerScores.find(ps => ps.playerId === pid);
    if (stored && draft.gameId === detailMatch?.gameId && sameScores(stored.scores, scores)) return stored.total;
    return computeTotal(game, cats, scores);
  };

  const draftWinner = (draft: MatchEditDraft, game: Game): string => {
    if (draft.sup) return draft.sup.playerId;
    if (draft.winnerId) return draft.winnerId;
    if (draft.playerIds.length === 0) return '';
    const cats = categoriesOf(game);
    const ahead = leaders(draft.playerIds.map(pid => ({ playerId: pid, total: draftTotal(draft, game, cats, pid) })));
    // Un empate resuelto a mano se respeta mientras siga habiendo empate.
    return ahead.find(pid => pid === detailMatch?.winnerId) ?? ahead[0];
  };

  // ----- Edición completa de partidas -----

  const startEdit = () => {
    if (!detailMatch) return;
    const scores: Record<string, Record<string, number>> = {};
    detailMatch.playerScores.forEach(ps => {
      scores[ps.playerId] = { ...ps.scores };
    });
    // Un ganador que va en cabeza por puntos se deja en automático: si se
    // corrige una puntuación, el ganador se actualiza con ella.
    const byPoints = detailMatch.playerScores.length > 0 ? leaders(detailMatch.playerScores) : [];
    const isAutomatic = byPoints.some(pid => pid === detailMatch.winnerId);
    const supEntry = detailMatch.playerScores.find(ps => ps.specialVictory);
    setEditDraft({
      gameId: detailMatch.gameId,
      date: toLocalInputValue(detailMatch.date),
      playerIds: [...detailMatch.playerIds],
      scores,
      winnerId: isAutomatic ? '' : detailMatch.winnerId || '',
      sup: supEntry ? { playerId: supEntry.playerId, type: supEntry.specialVictory as string } : null,
    });
  };

  const updateDraft = (patch: Partial<MatchEditDraft>) =>
    setEditDraft(prev => (prev ? { ...prev, ...patch } : prev));

  const toggleDraftPlayer = (pid: string) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      const has = prev.playerIds.includes(pid);
      const playerIds = has ? prev.playerIds.filter(x => x !== pid) : [...prev.playerIds, pid];
      const scores = { ...prev.scores };
      if (has) delete scores[pid];
      else scores[pid] = {};
      let { winnerId, sup } = prev;
      if (has) {
        if (winnerId === pid) winnerId = '';
        if (sup?.playerId === pid) sup = null;
      }
      return { ...prev, playerIds, scores, winnerId, sup };
    });
  };

  const changeDraftGame = (gameId: string) => {
    setEditDraft(prev => {
      if (!prev || prev.gameId === gameId) return prev;
      // Cambiar de juego invalida puntuaciones, ganador y supremacía:
      // las categorías ya no coinciden.
      const scores: Record<string, Record<string, number>> = {};
      prev.playerIds.forEach(pid => { scores[pid] = {}; });
      return { ...prev, gameId, scores, winnerId: '', sup: null };
    });
  };

  const setDraftScore = (pid: string, catId: string, value: number | undefined) => {
    setEditDraft(prev => prev ? ({
      ...prev,
      scores: { ...prev.scores, [pid]: withScore(prev.scores[pid], catId, value) },
    }) : prev);
  };

  const saveEdit = () => {
    if (!detailMatch || !editDraft) return;
    const sameGame = editDraft.gameId === detailMatch.gameId;
    const editGame = games.find(g => g.id === editDraft.gameId) ?? (sameGame ? detailGame : null);
    if (!editGame || editDraft.playerIds.length === 0) return;
    const allCats = categoriesOf(editGame);

    const playerScores: PlayerScore[] = editDraft.playerIds.map(pid => ({
      playerId: pid,
      scores: editDraft.scores[pid] || {},
      total: draftTotal(editDraft, editGame, allCats, pid),
      specialVictory: editDraft.sup && editDraft.sup.playerId === pid ? editDraft.sup.type : undefined,
    }));

    const winnerId = draftWinner(editDraft, editGame);
    const firstPlayerId = detailMatch.firstPlayerId;

    const parsedDate = new Date(editDraft.date);

    updateMatch(detailMatch.id, {
      gameId: editDraft.gameId,
      date: isNaN(parsedDate.getTime()) ? detailMatch.date : parsedDate.toISOString(),
      playerIds: editDraft.playerIds,
      activeExpansionIds: sameGame ? detailMatch.activeExpansionIds : [],
      playerScores,
      winnerId: winnerId || undefined,
      firstPlayerId: firstPlayerId && editDraft.playerIds.includes(firstPlayerId) ? firstPlayerId : undefined,
    });
    setEditDraft(null);
  };

  const editGame = editDraft && detailGame ? games.find(g => g.id === editDraft.gameId) ?? detailGame : null;
  const shownGame = editGame ?? detailGame;
  const shownCategories = shownGame ? categoriesOf(shownGame) : [];
  const shownIds = editDraft ? editDraft.playerIds : detailMatch?.playerIds ?? [];
  const totals: Record<string, number> = {};
  const shownScores: Record<string, Scores> = {};
  for (const pid of shownIds) {
    const stored = detailMatch?.playerScores.find(ps => ps.playerId === pid);
    totals[pid] = editDraft && shownGame ? draftTotal(editDraft, shownGame, shownCategories, pid) : stored?.total ?? 0;
    shownScores[pid] = editDraft ? editDraft.scores[pid] ?? {} : stored?.scores ?? {};
  }
  const shownPlayers = shownIds
    .map(pid => players.find(p => p.id === pid))
    .filter((p): p is NonNullable<typeof p> => !!p);
  // Al editar el orden es fijo: si no, las columnas saltan al teclear.
  if (!editDraft) shownPlayers.sort((a, b) => totals[b.id] - totals[a.id]);
  const shownWinnerId = editDraft && editGame ? draftWinner(editDraft, editGame) : detailMatch?.winnerId ?? '';
  const storedSpecial = detailMatch?.playerScores.find(ps => ps.specialVictory);
  const firstPlayer = players.find(p => p.id === detailMatch?.firstPlayerId);
  const isDuel = !!shownGame && isDuelPadGame(shownGame);
  const hasSpecial = !!(editDraft ? editDraft.sup : storedSpecial);

  const chips = [
    { id: '', name: 'Todas' },
    { id: 'remigio', name: 'Remigio' },
    ...baseGames.filter(g => matches.some(m => m.gameId === g.id)).map(g => ({ id: g.id, name: g.name })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Historial" subtitle={plural(matches.length + remigioSessions.length, 'partida', 'partidas')} />
      <HistoryTabs />

      {matches.length > 0 && (
        <section>
          <h2 className="heading">{pile.ofYear ? `Vuestra pila de ${year}` : 'Vuestra pila'}</h2>
          <p className="mb-3 text-base text-muted-foreground">Cuanto más gruesa la caja, más partidas</p>
          <PlayPile games={baseGames} plays={pile.plays} selectedId={filterGameId} onSelect={setFilterGameId} />
        </section>
      )}

      <div className="chip-row">
        {chips.map(c => (
          <button key={c.id} onClick={() => setFilterGameId(c.id)} aria-pressed={filterGameId === c.id}
            className={cn('chip', filterGameId === c.id && 'chip-active')}>{c.name}</button>
        ))}
      </div>

      <div className="divide-y divide-border border-y border-border">
        {entries.map(entry => {
          if (entry.kind === 'remigio') {
            const session = remigioSessions.find(s => s.id === entry.id);
            if (!session) return null;
            const winner = session.players.find(p => p.id === session.winner_id);
            return (
              <HistoryRow key={`r-${session.id}`} onClick={() => openRemigio(session.id)}
                thumb={<span className="flex h-full w-full items-center justify-center bg-primary text-primary-foreground"><Spade className="h-5 w-5 fill-current" /></span>}
                title="Remigio" detail={`${shortDate(session.created_at)}, ${session.name}`}
                winner={winner?.guest_name ?? statusLabel(sessionPhase(session))} won={!!winner}
                result={plural(session.rounds.length, 'ronda', 'rondas')} />
            );
          }
          const match = matches.find(m => m.id === entry.id);
          if (!match) return null;
          const game = games.find(g => g.id === match.gameId);
          const extra = match.activeExpansionIds.length;
          const special = match.playerScores.find(ps => ps.specialVictory)?.specialVictory;
          return (
            <HistoryRow key={match.id} onClick={() => setDetailId(match.id)}
              thumb={<GameImage game={game} compact />}
              title={game?.name ?? 'Juego eliminado'}
              detail={[shortDate(match.date), special, extra > 0 && plural(extra, 'expansión', 'expansiones')].filter(Boolean).join(', ')}
              winner={players.find(p => p.id === match.winnerId)?.name} won
              result={special ? undefined : pointsText(match)} />
          );
        })}
      </div>

      {entries.length === 0 && (
        <EmptyState title="Aún no hay partidas">Cuando guardes una, aparecerá aquí.</EmptyState>
      )}

      {/* Portal a <body> para que position:fixed no lo ancle al contenido
          scrolleado (bug iOS/WebKit). */}
      {detailMatch && detailGame && shownGame && (
        <ModalOverlay onClick={closeDetail}>
          <div role="dialog" aria-modal="true" aria-label={`Partida de ${shownGame.name}`} className="modal-panel space-y-6 p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[1.75rem] font-extrabold leading-[1.05] tracking-[-0.035em]">{editDraft ? 'Corregir partida' : shownGame.name}</h2>
                {!editDraft && (
                  <div className="mt-1.5 space-y-0.5 text-base text-muted-foreground">
                    <p>{longDate(detailMatch.date)}</p>
                    {detailMatch.activeExpansionIds.length > 0 && (
                      <p>Con {detailMatch.activeExpansionIds.map(id => games.find(g => g.id === id)?.name ?? 'una expansión eliminada').join(', ')}</p>
                    )}
                    {firstPlayer && <p>Empezó {firstPlayer.name}</p>}
                  </div>
                )}
              </div>
              <button onClick={closeDetail} aria-label="Cerrar" className="icon-btn"><X className="h-5 w-5" /></button>
            </div>

            {editDraft && (
              <div className="space-y-4">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold">Fecha y hora</span>
                  <input type="datetime-local" value={editDraft.date} onChange={e => updateDraft({ date: e.target.value })} className="input-field" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold">Juego</span>
                  <select value={editDraft.gameId} onChange={e => changeDraftGame(e.target.value)} className="input-field">
                    {[detailGame, ...baseGames.filter(g => g.id !== detailGame.id)].map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  {editDraft.gameId !== detailMatch.gameId && (
                    <span className="mt-1.5 block text-sm font-semibold">Has cambiado de juego: vuelve a apuntar los puntos.</span>
                  )}
                </label>
                <div>
                  <p className="mb-1.5 text-sm font-semibold">Jugadores</p>
                  <div className="flex flex-wrap gap-2">
                    {players.map(p => {
                      const sel = editDraft.playerIds.includes(p.id);
                      return (
                        <button key={p.id} type="button" aria-pressed={sel} onClick={() => toggleDraftPlayer(p.id)}
                          className={cn('chip', sel && 'chip-active')}>{p.name}</button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {!editDraft && storedSpecial?.specialVictory && (
              <p className="text-lg font-semibold">
                <span className="mark">{players.find(p => p.id === storedSpecial.playerId)?.name}</span> gana por {storedSpecial.specialVictory.toLowerCase()}
              </p>
            )}

            {/* Fuera del bloc de 7 Wonders Duel, una victoria especial no lleva puntos. */}
            {shownPlayers.length > 0 && (isDuel || !hasSpecial || shownPlayers.some(p => totals[p.id] !== 0)) && (
              <ScoreTable
                players={shownPlayers}
                categories={shownCategories}
                scores={shownScores}
                totals={totals}
                winnerId={shownWinnerId}
                onChange={editDraft ? setDraftScore : undefined}
                allowNegative={!isDuel}
              />
            )}

            {editDraft && (
              <WinnerPicker
                players={shownPlayers}
                winnerId={shownWinnerId}
                onWinner={pid => editDraft.sup
                  ? updateDraft({ sup: { ...editDraft.sup, playerId: pid } })
                  : updateDraft({ winnerId: editDraft.winnerId === pid ? '' : pid })}
                special={editDraft.sup}
                specialTypes={shownGame.specialVictoryTypes?.length ? shownGame.specialVictoryTypes : isDuel ? [...SUPREMACY_TYPES] : editDraft.sup ? [editDraft.sup.type] : []}
                onSpecial={sup => updateDraft({ sup })}
              />
            )}

            <div className="flex gap-2">
              {editDraft ? (
                <>
                  <button onClick={() => setEditDraft(null)} className="btn btn-lg btn-secondary flex-1">Cancelar</button>
                  <button onClick={saveEdit} disabled={editDraft.playerIds.length === 0 || (!!editDraft.sup && !editDraft.sup.playerId)}
                    className="btn btn-lg btn-primary flex-1">Guardar</button>
                </>
              ) : (
                <>
                  <button onClick={startEdit} className="btn btn-lg btn-secondary flex-1"><Pencil className="h-5 w-5" /> Corregir</button>
                  <button onClick={() => setConfirmDelete(true)} aria-label="Eliminar partida" className="btn btn-lg btn-danger w-14 px-0"><Trash2 className="h-5 w-5" /></button>
                </>
              )}
            </div>
          </div>
        </ModalOverlay>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Eliminar partida"
        description="Desaparecerá del historial y del ranking. Esta acción no se puede deshacer."
        confirmText="Eliminar"
        cancelText="Cancelar"
        destructive
        onConfirm={() => {
          if (detailMatch) deleteMatch(detailMatch.id);
          setConfirmDelete(false);
          closeDetail();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function HistoryRow({ onClick, thumb, title, detail, winner, won, result }: {
  onClick: () => void;
  thumb: React.ReactNode;
  title: string;
  detail: string;
  winner?: string;
  /** false = `winner` es el estado de una partida sin terminar. */
  won: boolean;
  result?: string;
}) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left">
      <span className="h-10 w-[4.5rem] shrink-0 overflow-hidden rounded-[7px]">{thumb}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-bold">{title}</span>
        <span className="block truncate text-sm text-muted-foreground">{detail}</span>
      </span>
      <span className="max-w-[40%] shrink-0 text-right">
        {winner && <span className={won ? 'mark max-w-full truncate align-bottom text-sm' : 'text-sm font-semibold'}>{winner}</span>}
        {result && <span className="block truncate text-sm font-bold tabular-nums">{result}</span>}
      </span>
    </button>
  );
}
