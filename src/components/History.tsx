import { useMemo, useState } from 'react';
import { Crown, Pencil, Trash2, Save, X, Target, ScrollText, Spade, ArrowLeft, CalendarDays } from 'lucide-react';
import { useStore } from '../store/useStore';
import { useRemigioStore } from '../store/useRemigioStore';
import { sessionPhase, statusLabel } from '../remigio/engine';
import { cn } from '../utils/cn';
import { useModalLock } from '../utils/useModalLock';
import { ModalOverlay } from './ui/ModalOverlay';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Game, Player, PlayerScore, ScoreCategory } from '../types';
import { computeTotal, leaders, matchCategories, sameScores, withScore, type Scores } from '../utils/scoring';
import { GameImage } from './GameImage';
import { ScoreInput } from './ScoreInput';
import {
  DUEL_PAD_ROW_LABELS,
  SUPREMACY_TYPES,
  getDuelPadRowStyle,
  isDuelPadCategoryKind,
  isDuelPadGame,
  supremacyMetaFor,
} from '../utils/duelPad';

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
  sup: { playerId: string; type: string } | null;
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

  const formatDate = (d: string) => {
    const date = new Date(d);
    return date.toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
      ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
      hour: '2-digit',
      minute: '2-digit',
    });
  };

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

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="text-3xl font-extrabold tracking-tight text-foreground">Historial</h2>
          <p className="text-sm text-muted-foreground">{matches.length + remigioSessions.length} partidas registradas</p>
        </div>
      </div>

      {/* Filter chips estilo reproductor */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        <button onClick={() => setFilterGameId('')} className={`chip whitespace-nowrap ${!filterGameId ? 'chip-active' : ''}`}>Todas</button>
        <button onClick={() => setFilterGameId('remigio')} className={`chip whitespace-nowrap ${filterGameId === 'remigio' ? 'chip-active' : ''}`}>🃏 Remigio</button>
        {baseGames.map(g => (
          <button key={g.id} onClick={() => setFilterGameId(g.id)}
            className={`chip whitespace-nowrap ${filterGameId === g.id ? 'chip-active' : ''}`}>
            {g.name}
          </button>
        ))}
      </div>

      {/* Track-list: cada partida como una "canción" con índice y duración */}
      <div className="glass-card overflow-hidden divide-y divide-border">
        {entries.map((entry, idx) => {
          if (entry.kind === 'remigio') {
            const session = remigioSessions.find(s => s.id === entry.id);
            if (!session) return null;
            const winner = session.players.find(p => p.id === session.winner_id);
            return (
              <button key={`r-${session.id}`} onClick={() => openRemigio(session.id)}
                className="w-full flex items-center gap-3 p-3 text-left hover:bg-secondary/60 transition-colors animate-fade-in">
                <span className="text-xs font-bold text-muted-foreground w-6 text-center tabular-nums">{String(idx + 1).padStart(2, '0')}</span>
                <div className="w-12 h-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                  <Spade className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">Remigio · {session.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {statusLabel(sessionPhase(session))} · {session.rounds.length} rondas {winner ? `· ${winner.guest_name}` : ''}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums shrink-0">{formatDate(session.created_at)}</span>
              </button>
            );
          }

          const match = matches.find(m => m.id === entry.id);
          if (!match) return null;
          const game = games.find(g => g.id === match.gameId);
          const winner = players.find(p => p.id === match.winnerId);

          return (
            <button key={match.id} onClick={() => setDetailId(match.id)}
              className="w-full flex items-center gap-3 p-3 text-left hover:bg-secondary/60 transition-colors animate-fade-in">
              <span className="text-xs font-bold text-muted-foreground w-6 text-center tabular-nums">{String(idx + 1).padStart(2, '0')}</span>
              <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-gradient-to-br from-zinc-100 to-zinc-200">
                <GameImage game={game} compact />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{game?.name || 'Juego eliminado'}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {winner ? `${winner.name} · ` : ''}{match.playerIds.length} {match.playerIds.length === 1 ? 'jugador' : 'jugadores'}
                  {match.activeExpansionIds.length > 0 ? ` · +${match.activeExpansionIds.length}` : ''}
                </p>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums shrink-0">{formatDate(match.date)}</span>
            </button>
          );
        })}
      </div>

      {entries.length === 0 && (
        <div className="text-center py-16 glass-card">
          <ScrollText className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
          <p className="text-muted-foreground font-medium">No hay partidas registradas</p>
        </div>
      )}

      {/* Match Detail Modal — portal a <body> para que position:fixed no lo
          ancle al contenido scrolleado (bug iOS/WebKit). */}
      {detailMatch && detailGame && (
        <ModalOverlay onClick={closeDetail}>
          <div className="modal-panel p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <button onClick={closeDetail}
                className="w-9 h-9 rounded-full bg-card border border-border flex items-center justify-center text-foreground">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="text-center leading-tight">
                <p className="text-[11px] uppercase tracking-widest text-muted-foreground font-semibold">Partida</p>
                <p className="text-sm font-bold text-foreground">
                  {(editDraft ? games.find(g => g.id === editDraft.gameId) : detailGame)?.name}
                </p>
              </div>
              <button onClick={closeDetail}
                className="w-9 h-9 rounded-full bg-card border border-border text-foreground flex items-center justify-center">
                <X className="h-4 w-4" />
              </button>
            </div>

            {!editDraft && (
              <>
                <p className="text-xs text-muted-foreground mb-1 text-center">{formatDate(detailMatch.date)}</p>
                {detailMatch.activeExpansionIds.length > 0 && (
                  <p className="text-xs text-muted-foreground mb-2 text-center">
                    + {detailMatch.activeExpansionIds.map(id => games.find(g => g.id === id)?.name).join(', ')}
                  </p>
                )}

                {detailMatch.firstPlayerId && (
                  <p className="text-xs text-muted-foreground mb-3 flex items-center justify-center gap-1">
                    <Target className="h-3.5 w-3.5" /> Primer turno: <span className="text-foreground font-semibold">{players.find(p => p.id === detailMatch.firstPlayerId)?.name}</span>
                  </p>
                )}
              </>
            )}

            {/* ----- Panel de edición completa ----- */}
            {editDraft && (() => {
              const draftGame = games.find(g => g.id === editDraft.gameId) ?? detailGame;
              const sameGame = editDraft.gameId === detailMatch.gameId;
              const currentWinner = draftWinner(editDraft, draftGame);
              const gameOptions = [
                { id: detailGame.id, name: detailGame.name },
                ...baseGames.filter(g => g.id !== detailGame.id).map(g => ({ id: g.id, name: g.name })),
              ];
              const supOptions: string[] = draftGame.specialVictoryTypes?.length
                ? draftGame.specialVictoryTypes
                : [...SUPREMACY_TYPES];
              const supWithoutWinner = !!editDraft.sup && !editDraft.sup.playerId;

              return (
                <div className="space-y-3 mb-4">
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" /> Fecha y hora
                    </label>
                    <input type="datetime-local" value={editDraft.date}
                      onChange={e => updateDraft({ date: e.target.value })}
                      className="input-field text-sm" />
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Juego</label>
                    <select value={editDraft.gameId}
                      onChange={e => changeDraftGame(e.target.value)}
                      className="input-field text-sm">
                      {gameOptions.map(g => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>
                    {!sameGame && (
                      <p className="text-[11px] text-amber-600 mt-1">El juego cambió: introduce de nuevo las puntuaciones.</p>
                    )}
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Jugadores</label>
                    <div className="flex flex-wrap gap-1.5">
                      {players.map(p => {
                        const sel = editDraft.playerIds.includes(p.id);
                        return (
                          <button key={p.id} type="button" onClick={() => toggleDraftPlayer(p.id)}
                            className={`chip text-xs ${sel ? 'chip-active' : ''}`}>
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Ganador</label>
                    {(isDuelPadGame(draftGame) || !!draftGame.specialVictoryTypes?.length) && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        <button type="button"
                          onClick={() => updateDraft({ sup: null })}
                          className={`chip text-xs ${!editDraft.sup ? 'chip-active' : ''}`}>
                          Por puntos
                        </button>
                        {supOptions.map(t => (
                          <button key={t} type="button"
                            onClick={() => updateDraft({ sup: editDraft.sup?.type === t ? null : { playerId: '', type: t } })}
                            className={`chip text-xs ${editDraft.sup?.type === t ? 'bg-amber-500 text-white border-transparent' : ''}`}>
                            ⚡ {t}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {editDraft.playerIds.map(pid => {
                        const player = players.find(p => p.id === pid);
                        if (!player) return null;
                        const isWin = currentWinner === pid;
                        return (
                          <button key={pid} type="button"
                            onClick={() => {
                              if (editDraft.sup) {
                                updateDraft({ sup: { ...editDraft.sup, playerId: pid } });
                              } else {
                                updateDraft({ winnerId: editDraft.winnerId === pid ? '' : pid });
                              }
                            }}
                            className={cn('chip text-xs', isWin && 'bg-amber-500 text-white border-transparent')}>
                            <Crown className="h-3 w-3 inline mr-1 -mt-0.5" />{player.name}
                          </button>
                        );
                      })}
                    </div>
                    {supWithoutWinner && (
                      <p className="text-[11px] text-amber-600 mt-1">Elige qué jugador ganó por esta victoria.</p>
                    )}
                  </div>
                </div>
              );
            })()}

            {(() => {
              const draftGame = editDraft ? (games.find(g => g.id === editDraft.gameId) ?? detailGame) : detailGame;
              const cats = categoriesOf(draftGame);
              if (isDuelPadGame(draftGame)) {
                const rows = (editDraft ? editDraft.playerIds : detailMatch.playerIds).map(pid => {
                  const stored = detailMatch.playerScores.find(ps => ps.playerId === pid);
                  return {
                    playerId: pid,
                    scores: editDraft ? (editDraft.scores[pid] || {}) : (stored?.scores || {}),
                    total: editDraft ? draftTotal(editDraft, draftGame, cats, pid) : stored?.total || 0,
                  };
                });
                return (
                  <>
                    <DuelPadReadonly
                      game={draftGame}
                      categories={cats}
                      playerRows={rows}
                      allPlayers={players}
                      winnerId={editDraft ? draftWinner(editDraft, draftGame) : detailMatch.winnerId}
                      editingScores={editDraft ? editDraft.scores : null}
                      onScoreChange={setDraftScore}
                    />
                    {!editDraft && <DuelSupremacySummary match={detailMatch} allPlayers={players} />}
                  </>
                );
              }

              // Filas construidas SIEMPRE a partir de la lista de jugadores
              // mostrados (no de las puntuaciones almacenadas): así, al añadir
              // un jugador nuevo durante la edición, su fila aparece con inputs.
              const shownIds = editDraft ? editDraft.playerIds : detailMatch.playerIds;
              const singleCategory = cats.length === 1 ? cats[0] : undefined;
              const rowTotal = (pid: string): number =>
                editDraft
                  ? draftTotal(editDraft, draftGame, cats, pid)
                  : detailMatch.playerScores.find(ps => ps.playerId === pid)?.total || 0;
              const currentWinnerId = editDraft
                ? draftWinner(editDraft, draftGame)
                : detailMatch.winnerId;

              const rows = shownIds
                .map(pid => {
                  const player = players.find(p => p.id === pid);
                  if (!player) return null;
                  const stored = detailMatch.playerScores.find(ps => ps.playerId === pid);
                  const scores = editDraft ? (editDraft.scores[pid] || {}) : (stored?.scores || {});
                  const specialVictory = editDraft
                    ? (editDraft.sup?.playerId === pid ? editDraft.sup.type : undefined)
                    : stored?.specialVictory;
                  return { playerId: pid, player, scores, total: rowTotal(pid), specialVictory };
                })
                .filter((r): r is NonNullable<typeof r> => !!r);
              // Al editar el orden es fijo: si no, las filas saltan al teclear.
              if (!editDraft) rows.sort((a, b) => b.total - a.total);

              return (
                <div className="space-y-2 mb-4">
                  {rows.map((row, idx) => (
                    <div key={row.playerId} className={cn('rounded-2xl p-3 border', row.playerId === currentWinnerId ? 'bg-amber-50 border-amber-200' : 'bg-secondary border-border')}>
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-lg">{editDraft ? '' : idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
                        <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold"
                          style={{ backgroundColor: row.player.color }}>
                          {row.player.name.charAt(0).toUpperCase()}
                        </div>
                        <span className="text-foreground font-bold text-sm flex-1">{row.player.name}</span>
                        <span className="text-lg font-black text-foreground">
                          {row.specialVictory ? `⚡ ${row.specialVictory}` : row.total}
                        </span>
                      </div>

                      {!singleCategory && !row.specialVictory && (
                        <div className="grid grid-cols-3 gap-1">
                          {cats.map(cat => (
                            <div key={cat.id} className="text-center">
                              <span className="text-[10px] text-muted-foreground block truncate">{cat.name}</span>
                              {editDraft ? (
                                <ScoreInput
                                  aria-label={`${cat.name} de ${row.player.name}`}
                                  value={editDraft.scores[row.playerId]?.[cat.id]}
                                  onCommit={v => setDraftScore(row.playerId, cat.id, v)}
                                  className="w-full input-field text-center px-1 py-1 text-xs" />
                              ) : (
                                <span className="text-xs text-foreground font-bold">{row.scores[cat.id] || 0}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {singleCategory && editDraft && !row.specialVictory && (
                        <ScoreInput
                          aria-label={`Puntuación de ${row.player.name}`}
                          value={editDraft.scores[row.playerId]?.[singleCategory.id]}
                          onCommit={v => setDraftScore(row.playerId, singleCategory.id, v)}
                          placeholder="Puntuación total"
                          className="input-field text-center text-sm py-2" />
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}

            <div className="flex gap-2 mt-4">
              {editDraft ? (
                <>
                  <button onClick={() => setEditDraft(null)} className="btn btn-secondary flex-1 py-3">Cancelar</button>
                  <button
                    onClick={saveEdit}
                    disabled={editDraft.playerIds.length === 0 || (!!editDraft.sup && !editDraft.sup.playerId)}
                    className="btn btn-success flex-1 py-3 disabled:opacity-50 disabled:pointer-events-none">
                    <Save className="h-4 w-4" /> Guardar
                  </button>
                </>
              ) : (
                <>
                  <button onClick={startEdit} className="btn btn-secondary flex-1 py-3"><Pencil className="h-4 w-4" /> Editar</button>
                  <button onClick={() => setConfirmDelete(true)} className="btn btn-danger py-3 px-5"><Trash2 className="h-4 w-4" /></button>
                </>
              )}
            </div>
          </div>
        </ModalOverlay>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Eliminar partida"
        description="¿Estás seguro de que quieres eliminar esta partida? Esta acción no se puede deshacer."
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

function DuelSupremacySummary({
  match,
  allPlayers,
}: {
  match: { playerScores: Array<{ playerId: string; specialVictory?: string }> };
  allPlayers: Player[];
}) {
  const winnerEntry = match.playerScores.find(ps => ps.specialVictory);
  if (!winnerEntry) return null;
  const supMeta = supremacyMetaFor(winnerEntry.specialVictory || '');
  const style = supMeta ? getDuelPadRowStyle(supMeta) : null;
  const winner = allPlayers.find(p => p.id === winnerEntry.playerId);
  if (!winner || !style) return null;

  return (
    <div className="mt-3 mb-4 rounded-2xl border border-border overflow-hidden">
      <div
        className="flex items-center gap-3 px-3 py-2.5 text-white"
        style={{ backgroundColor: style.bg }}
      >
        <span
          className="inline-flex items-center justify-center shrink-0 rounded"
          style={{ backgroundColor: 'rgba(255,255,255,0.18)', width: 26, height: 26 }}
        >
          {style.icon}
        </span>
        <span className="text-xs font-bold uppercase tracking-wider flex-1">
          {winnerEntry.specialVictory}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-white/20 px-2 py-0.5 rounded-full">
          <Crown className="h-3 w-3" /> {winner.name}
        </span>
      </div>
    </div>
  );
}

function DuelPadReadonly({
  game,
  categories,
  playerRows,
  allPlayers,
  winnerId,
  editingScores,
  onScoreChange,
}: {
  game: Game;
  categories: ScoreCategory[];
  playerRows: Array<{ playerId: string; scores: Record<string, number>; total: number }>;
  allPlayers: Player[];
  winnerId?: string;
  editingScores?: Record<string, Record<string, number>> | null;
  onScoreChange?: (playerId: string, catId: string, value: number | undefined) => void;
}) {
  const totalOf = (pid: string): number => playerRows.find(r => r.playerId === pid)?.total || 0;

  const matchPlayers = playerRows
    .map(r => ({ ...r, player: allPlayers.find(p => p.id === r.playerId)! }))
    .filter(r => r.player);
  // Al editar el orden es fijo: si no, las columnas saltan al teclear.
  if (!editingScores) matchPlayers.sort((a, b) => b.total - a.total);

  const headerStyle = getDuelPadRowStyle('wonder_header');

  // Ancho mínimo por columna + scroll horizontal solo con muchos jugadores.
  const tableMinWidth = `${90 + matchPlayers.length * 64}px`;

  return (
    <div className="overflow-hidden rounded-2xl border border-black/20 mb-4">
      <div className="overflow-x-auto">
        <div style={{ minWidth: tableMinWidth }}>
      <div
        className="grid items-stretch border-b-2 border-black/40"
        style={{
          backgroundColor: headerStyle.bg,
          color: '#FFFFFF',
          gridTemplateColumns: `minmax(0, 1.6fr) repeat(${matchPlayers.length}, minmax(0, 1fr))`,
        }}
      >
        <div className="flex items-center justify-center py-3 px-2">
          <span className="text-xs font-bold uppercase tracking-wider">{game.name}</span>
        </div>
        {matchPlayers.map(r => (
          <div key={r.player.id} className="flex flex-col items-center justify-center py-3 px-1 border-l border-white/20">
            <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold mb-1"
              style={{ backgroundColor: r.player.color }}>
              {r.player.name.charAt(0).toUpperCase()}
            </div>
            <span className="text-[11px] font-bold truncate max-w-full">
              {r.playerId === winnerId ? '🏆 ' : ''}
              {r.player.name}
            </span>
          </div>
        ))}
      </div>
      {categories.map(cat => {
        const meta = cat.metadata;
        if (!meta || !isDuelPadCategoryKind(meta)) {
          return (
            <div
              key={cat.id}
              className="grid items-stretch border-b border-black/10 last:border-b-0"
              style={{ gridTemplateColumns: `minmax(0, 1.6fr) repeat(${matchPlayers.length}, minmax(0, 1fr))` }}
            >
              <div className="flex items-center gap-2 py-2 px-3 bg-secondary text-foreground">
                <span className="text-[10px] font-bold uppercase tracking-wider truncate">{cat.name}</span>
              </div>
              {matchPlayers.map(r => (
                <div key={r.player.id} className="border-l border-black/10 flex items-center justify-center py-2 px-1">
                  {editingScores && onScoreChange ? (
                    <ScoreInput
                      allowNegative={false}
                      aria-label={`${cat.name} de ${r.player.name}`}
                      value={editingScores[r.player.id]?.[cat.id]}
                      onCommit={v => onScoreChange(r.player.id, cat.id, v)}
                      className="w-full input-field text-center px-1 py-1 text-xs" />
                  ) : (
                    <span className="text-sm font-bold text-foreground tabular-nums">{r.scores[cat.id] || 0}</span>
                  )}
                </div>
              ))}
            </div>
          );
        }

        const style = getDuelPadRowStyle(meta);
        const isDark = meta === 'wonder_total' || meta === 'wonder_supremacia_militar' || meta === 'wonder_supremacia_cientifica' || meta === 'wonder_supremacia_civil';
        const isTotal = meta === 'wonder_total';

        return (
          <div
            key={cat.id}
            className="grid items-stretch border-b border-black/10 last:border-b-0"
            style={{ gridTemplateColumns: `minmax(0, 1.6fr) repeat(${matchPlayers.length}, minmax(0, 1fr))` }}
          >
            <div
              className="flex items-center gap-2 py-2 px-3"
              style={{ backgroundColor: style.bg, color: isDark ? '#FFFFFF' : '#0F172A' }}
            >
              <span
                className="inline-flex items-center justify-center shrink-0 rounded"
                style={{ backgroundColor: style.iconBg, width: 28, height: 28 }}
              >
                {style.icon}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider truncate">
                {cat.name || DUEL_PAD_ROW_LABELS[meta]}
              </span>
            </div>
            {matchPlayers.map(r => {
              if (isTotal) {
                return (
                  <div
                    key={r.player.id}
                    className="border-l border-white/20 flex items-center justify-center py-2 px-1 tabular-nums font-black text-base"
                    style={{ backgroundColor: style.bg, color: '#FFFFFF' }}
                  >
                    {totalOf(r.playerId)}
                  </div>
                );
              }
              return (
                <div
                  key={r.player.id}
                  className="border-l border-black/10 flex items-center justify-center py-1.5 px-1"
                  style={{ backgroundColor: style.bg }}
                >
                  {editingScores && onScoreChange ? (
                    <ScoreInput
                      allowNegative={false}
                      aria-label={`${cat.name || DUEL_PAD_ROW_LABELS[meta]} de ${r.player.name}`}
                      value={editingScores[r.player.id]?.[cat.id]}
                      onCommit={v => onScoreChange(r.player.id, cat.id, v)}
                      className={cn(
                        'w-full text-center px-1 py-1 text-xs tabular-nums rounded bg-transparent border border-black/15',
                        isDark && 'text-white border-white/30'
                      )}
                      style={{ color: isDark ? '#FFFFFF' : '#0F172A' }}
                    />
                  ) : (
                    <span
                      className={cn('text-sm font-bold tabular-nums', isDark ? 'text-white' : 'text-foreground')}
                      style={{ color: isDark ? '#FFFFFF' : '#0F172A' }}
                    >
                      {r.scores[cat.id] || 0}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
        </div>
      </div>
    </div>
  );
}
