import { useState, useMemo, useEffect } from 'react';
import { Search, X, Dices, Check, ArrowLeft } from 'lucide-react';
import { useStore } from '../store/useStore';
import { PlayerScore } from '../types';
import { computeTotal, leaders, matchCategories, withScore, type Scores } from '../utils/scoring';
import { SUPREMACY_TYPES, isDuelPadGame as detectDuelPadGame } from '../utils/duelPad';
import { cn } from '../utils/cn';
import { coverUrls } from '../utils/covers';
import { EmptyState } from './EmptyState';
import { GameImage } from './GameImage';
import { PageHeader } from './PageHeader';
import { ScoreTable, TotalCell, scoreColumns } from './ScoreTable';
import { Shelves, countPlays } from './Shelves';
import { WinnerPicker, type SpecialVictory } from './WinnerPicker';

type PlayStep = 'selectGame' | 'selectPlayers' | 'configure' | 'scoring';

export default function PlaySession() {
  const { games, players, matches, addMatch, setTab, selectedGameId: preSelectedGameId, setSelectedGameId: clearStoreSelectedGameId } = useStore();
  const [step, setStep] = useState<PlayStep>(preSelectedGameId ? 'selectPlayers' : 'selectGame');
  const [selectedGameId, setSelectedGameId] = useState(preSelectedGameId || '');
  // Consumir la preselección UNA sola vez: si el usuario sale de "Jugar" a
  // mitad del flujo y vuelve días después, no debe arrancar con un juego
  // zombi de una sesión anterior.
  useEffect(() => {
    if (preSelectedGameId) clearStoreSelectedGameId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [activeExpansionIds, setActiveExpansionIds] = useState<string[]>([]);
  const [firstPlayerId, setFirstPlayerId] = useState('');
  const [playerScores, setPlayerScores] = useState<Record<string, Scores>>({});
  const [special, setSpecial] = useState<SpecialVictory | null>(null);
  const [winnerId, setWinnerId] = useState('');
  const [gameSearch, setGameSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'name-asc' | 'plays' | 'duration-asc' | 'duration-desc' | 'favorites'>('favorites');

  const selectedGame = games.find(g => g.id === selectedGameId);
  const expansions = games.filter(g => g.baseGameId === selectedGameId);
  const baseGames = games.filter(g => !g.isExpansion || !games.some(b => b.id === g.baseGameId));

  const filteredBaseGames = baseGames.filter(g => {
    const matchSearch = g.name.toLowerCase().includes(gameSearch.toLowerCase());
    const matchFavorite = !favoritesOnly || !!g.isFavorite;
    return matchSearch && matchFavorite;
  });
  const plays = useMemo(() => countPlays(matches), [matches]);
  const sortedBaseGames = [...filteredBaseGames].sort((a, b) => {
    switch (sortBy) {
      case 'plays': return (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'es');
      case 'name-asc': return a.name.localeCompare(b.name, 'es');
      case 'duration-asc': return (a.duration ?? Infinity) - (b.duration ?? Infinity);
      case 'duration-desc': return (b.duration ?? 0) - (a.duration ?? 0);
      case 'favorites':
        return (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0) || a.name.localeCompare(b.name, 'es');
    }
  });

  const allCategories = useMemo(
    () => selectedGame
      ? matchCategories(selectedGame, activeExpansionIds.map(eid => games.find(g => g.id === eid)))
      : [],
    [selectedGame, activeExpansionIds, games],
  );

  const allSpecialVictoryTypes = useMemo(() => {
    if (!selectedGame) return [];
    let types = [...(selectedGame.specialVictoryTypes || [])];
    activeExpansionIds.forEach(eid => {
      const exp = games.find(g => g.id === eid);
      if (exp?.specialVictoryTypes) types = [...types, ...exp.specialVictoryTypes];
    });
    return Array.from(new Set(types));
  }, [selectedGame, activeExpansionIds, games]);

  const hasSpecialVictory = selectedGame?.allowSpecialVictory || activeExpansionIds.some(eid => games.find(g => g.id === eid)?.allowSpecialVictory);

  // Puntuaciones, expansiones y ganador pertenecen a un juego concreto: al
  // elegir otro no pueden arrastrarse.
  const chooseGame = (id: string) => {
    if (id !== selectedGameId) {
      setSelectedGameId(id);
      setActiveExpansionIds([]);
      setPlayerScores({});
      setSpecial(null);
      setWinnerId('');
    }
    setStep('selectPlayers');
  };

  const togglePlayer = (id: string) => {
    if (selectedPlayerIds.includes(id)) {
      setSelectedPlayerIds(prev => prev.filter(x => x !== id));
      setFirstPlayerId(prev => (prev === id ? '' : prev));
      setWinnerId(prev => (prev === id ? '' : prev));
      setSpecial(prev => (prev?.playerId === id ? null : prev));
      setPlayerScores(prev => { const n = { ...prev }; delete n[id]; return n; });
    } else {
      setSelectedPlayerIds(prev => [...prev, id]);
    }
  };

  const toggleExpansion = (id: string) => {
    setActiveExpansionIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    // La victoria especial marcada podía venir de la expansión que se quita.
    setSpecial(null);
  };

  const randomFirstPlayer = () => {
    if (selectedPlayerIds.length === 0) return;
    const idx = Math.floor(Math.random() * selectedPlayerIds.length);
    setFirstPlayerId(selectedPlayerIds[idx]);
  };

  const updateScore = (playerId: string, catId: string, value: number | undefined) => {
    setPlayerScores(prev => ({ ...prev, [playerId]: withScore(prev[playerId], catId, value) }));
  };

  const isDuelPadGame = useMemo(
    () => (selectedGame ? detectDuelPadGame(selectedGame) : false),
    [selectedGame]
  );

  const getPlayerTotal = (playerId: string): number =>
    selectedGame ? computeTotal(selectedGame, allCategories, playerScores[playerId] || {}) : 0;

  const specialTypes = isDuelPadGame
    ? Array.from(new Set([...SUPREMACY_TYPES, ...allSpecialVictoryTypes]))
    : hasSpecialVictory ? allSpecialVictoryTypes : [];
  const missingWinner = !!special && !special.playerId;

  const tiedIds = selectedPlayerIds.length > 0
    ? leaders(selectedPlayerIds.map(pid => ({ playerId: pid, total: getPlayerTotal(pid) })))
    : [];

  const currentWinnerId = special ? special.playerId : winnerId || tiedIds[0] || '';

  // Al puntuar, la barra de guardar sustituye a la navegación.
  useEffect(() => {
    document.body.classList.toggle('hide-nav', step === 'scoring');
    document.getElementById('root')?.scrollTo({ top: 0, behavior: 'auto' });
    return () => document.body.classList.remove('hide-nav');
  }, [step]);

  const handleFinish = () => {
    if (missingWinner) return;
    const finalScores: PlayerScore[] = selectedPlayerIds.map(pid => ({
      playerId: pid,
      scores: playerScores[pid] || {},
      total: getPlayerTotal(pid),
      specialVictory: special?.playerId === pid ? special.type : undefined,
    }));

    addMatch({
      gameId: selectedGameId,
      date: new Date().toISOString(),
      playerIds: selectedPlayerIds,
      activeExpansionIds,
      playerScores: finalScores,
      winnerId: currentWinnerId || undefined,
      firstPlayerId: firstPlayerId || undefined,
    });

    setStep('selectGame');
    setSelectedGameId('');
    setSelectedPlayerIds([]);
    setActiveExpansionIds([]);
    setFirstPlayerId('');
    setPlayerScores({});
    setSpecial(null);
    setWinnerId('');
    setGameSearch('');
    setFavoritesOnly(false);
    setTab('history');
  };

  if (step === 'selectGame') {
    const sorts = [
      ['favorites', 'Favoritos primero'],
      ['plays', 'Más jugados'],
      ['name-asc', 'Nombre'],
      ['duration-asc', 'Más cortos'],
      ['duration-desc', 'Más largos'],
    ] as const;
    return (
      <div className="space-y-5">
        <PageHeader title="¿A qué jugamos?" subtitle="Coge una caja de la estantería" />

        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input value={gameSearch} onChange={e => setGameSearch(e.target.value)} placeholder="Buscar en la estantería"
            aria-label="Buscar juego" className="input-field h-12 rounded-full !px-12" />
          {gameSearch && (
            <button onClick={() => setGameSearch('')} aria-label="Borrar búsqueda" className="absolute right-0.5 top-0.5 flex h-11 w-11 items-center justify-center"><X className="h-5 w-5" /></button>
          )}
        </div>

        <div className="chip-row">
          {sorts.map(([key, label]) => (
            <button key={key} onClick={() => setSortBy(key)} aria-pressed={sortBy === key} className={cn('chip', sortBy === key && 'chip-active')}>{label}</button>
          ))}
          <button onClick={() => setFavoritesOnly(v => !v)} aria-pressed={favoritesOnly} className={cn('chip', favoritesOnly && 'chip-active')}>Solo favoritos</button>
        </div>

        <Shelves games={sortedBaseGames} plays={plays} onOpen={chooseGame} />

        {sortedBaseGames.length === 0 && (
          <EmptyState title={games.length === 0 ? 'La estantería está vacía' : 'Ningún juego coincide'}>
            {games.length === 0 ? 'Añade un juego en la Ludoteca para poder jugar.' : 'Prueba con otro nombre o quita el filtro.'}
          </EmptyState>
        )}
      </div>
    );
  }

  if (step === 'selectPlayers') {
    return (
      <div className="space-y-5">
        <PageHeader title="¿Quién juega?" subtitle={selectedGame?.name} onBack={() => setStep('selectGame')} />

        {players.length === 0 ? (
          <EmptyState title="Aún no hay jugadores">
            <button onClick={() => setTab('players')} className="btn btn-primary mt-2">Añadir jugadores</button>
          </EmptyState>
        ) : (
          <>
            <div className="divide-y divide-border border-y border-border">
              {players.map(player => {
                const sel = selectedPlayerIds.includes(player.id);
                return (
                  <button key={player.id} onClick={() => togglePlayer(player.id)} aria-pressed={sel}
                    className="flex min-h-16 w-full items-center gap-3 text-left">
                    <span aria-hidden className="h-8 w-3.5 shrink-0 rounded-[5px]" style={{ backgroundColor: player.color }} />
                    <span className={cn('min-w-0 flex-1 truncate text-xl', sel ? 'font-extrabold tracking-[-0.02em]' : 'font-medium')}>{player.name}</span>
                    <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', sel ? 'bg-marker' : 'border-[1.5px] border-input')}>
                      {sel && <Check className="h-5 w-5" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
            <button onClick={() => setStep('configure')} disabled={selectedPlayerIds.length === 0} className="btn btn-lg btn-primary w-full">
              {selectedPlayerIds.length === 0 ? 'Elige quién juega' : `Seguir con ${selectedPlayerIds.length} ${selectedPlayerIds.length === 1 ? 'jugador' : 'jugadores'}`}
            </button>
          </>
        )}
      </div>
    );
  }

  const selectedPlayers = players.filter(p => selectedPlayerIds.includes(p.id));

  if (step === 'configure') {
    return (
      <div className="space-y-7">
        <PageHeader title="Antes de empezar" subtitle={selectedGame?.name} onBack={() => setStep('selectPlayers')} />

        {expansions.length > 0 && (
          <section>
            <h2 className="heading mb-2.5">Expansiones en la mesa</h2>
            <div className="flex flex-wrap gap-2">
              {expansions.map(exp => {
                const on = activeExpansionIds.includes(exp.id);
                return (
                  <button key={exp.id} onClick={() => toggleExpansion(exp.id)} aria-pressed={on} className={cn('chip', on && 'chip-active')}>
                    {on && <Check className="h-4 w-4" strokeWidth={3} />} {exp.name}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section>
          <h2 className="heading mb-2.5">¿Quién empieza?</h2>
          <div className="flex flex-wrap gap-2">
            {selectedPlayers.map(p => (
              <button key={p.id} onClick={() => setFirstPlayerId(firstPlayerId === p.id ? '' : p.id)} aria-pressed={firstPlayerId === p.id}
                className={cn('chip', firstPlayerId === p.id && 'chip-marker')}>
                {p.name}
              </button>
            ))}
          </div>
          <button onClick={randomFirstPlayer} className="btn btn-secondary mt-3 w-full">
            <Dices className="h-5 w-5" /> Que lo decida el azar
          </button>
        </section>

        <button onClick={() => setStep('scoring')} className="btn btn-lg btn-primary w-full">Empezar partida</button>
      </div>
    );
  }

  // Aviso de empate, en cuanto hay puntos: sin elección manual gana el primero.
  const hasScores = Object.values(playerScores).some(scores => Object.keys(scores).length > 0);
  const isTie = !special && !winnerId && hasScores && tiedIds.length > 1;
  const totals = Object.fromEntries(selectedPlayerIds.map(pid => [pid, getPlayerTotal(pid)]));
  // En los demás juegos una victoria especial no necesita puntos.
  const showTable = isDuelPadGame || !special;
  const totalsInBar = showTable && selectedPlayers.length <= 3;
  const { width, gap } = scoreColumns(selectedPlayers.length);

  return (
    <div className="space-y-7">
      <div className="space-y-4">
        <div className={cn('relative -mx-[1.125rem] -mt-[max(1.25rem,env(safe-area-inset-top))] overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-2xl', coverUrls(selectedGame).length > 0 ? 'h-40 sm:h-56' : 'h-20')}>
          <GameImage game={selectedGame} bare />
          <button onClick={() => setStep('configure')} aria-label="Volver"
            className="icon-btn absolute left-4 top-[max(1rem,env(safe-area-inset-top))] bg-background">
            <ArrowLeft className="h-5 w-5" strokeWidth={2.4} />
          </button>
        </div>
        <div>
          <h1 className="text-[1.75rem] font-extrabold leading-[1.05] tracking-[-0.035em]">{selectedGame?.name}</h1>
          {activeExpansionIds.length > 0 && (
            <p className="mt-1 text-base text-muted-foreground">Con {activeExpansionIds.map(id => games.find(g => g.id === id)?.name).join(', ')}</p>
          )}
        </div>
        {showTable && (
          <ScoreTable
            players={selectedPlayers}
            categories={allCategories}
            scores={playerScores}
            totals={totals}
            winnerId={currentWinnerId}
            onChange={updateScore}
            allowNegative={!isDuelPadGame}
            showTotal={!totalsInBar}
          />
        )}
      </div>

      <WinnerPicker
        players={selectedPlayers}
        winnerId={currentWinnerId}
        onWinner={pid => special ? setSpecial({ ...special, playerId: pid }) : setWinnerId(winnerId === pid ? '' : pid)}
        special={special}
        specialTypes={specialTypes}
        onSpecial={setSpecial}
        tiedAt={isTie ? totals[tiedIds[0]] : undefined}
      />

      <div className="action-bar">
        <div className="mx-auto flex max-w-3xl items-center justify-between" style={{ columnGap: gap }}>
          <button onClick={handleFinish} disabled={missingWinner} className={cn('btn btn-lg btn-primary', totalsInBar ? 'px-7' : 'flex-1')}>
            {totalsInBar ? 'Guardar' : 'Guardar partida'}
          </button>
          {totalsInBar && (
            <div className="grid" style={{ columnGap: gap, gridTemplateColumns: `repeat(${selectedPlayers.length}, ${width}px)` }}>
              {selectedPlayers.map(p => <TotalCell key={p.id} value={totals[p.id]} wins={p.id === currentWinnerId} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
