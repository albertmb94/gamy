import { useState } from 'react';
import { Search, Plus, SlidersHorizontal, Star, Heart, X, Pencil, Trash2, Swords } from 'lucide-react';
import { useStore } from '../store/useStore';
import { Game, GameType, ScoringTemplate, ScoreCategory } from '../types';
import { v4 as uuid } from 'uuid';
import { cn } from '../utils/cn';
import { coverUrls } from '../utils/covers';
import { plural } from '../utils/format';
import { EmptyState } from './EmptyState';
import { GameImage } from './GameImage';
import { PageHeader } from './PageHeader';
import { Shelves, countPlays } from './Shelves';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { buildDuelPadCategories, isDuelPadGame } from '../utils/duelPad';
import { useModalLock } from '../utils/useModalLock';
import { ModalOverlay } from './ui/ModalOverlay';

const ALL_TYPES: GameType[] = ['Estrategia', 'Cartas', 'Filler', 'Cooperativo', 'Dados', 'Puzzle', 'Construcción', 'Negociación', 'Destreza', 'Familiar', 'Abstracto', 'Duel'];

const DURATION_RANGES = [
  { label: 'Todos', min: 0, max: 9999 },
  { label: 'Hasta 15 min', min: 0, max: 15 },
  { label: '16 a 30', min: 16, max: 30 },
  { label: '31 a 45', min: 31, max: 45 },
  { label: '46 a 60', min: 46, max: 60 },
  { label: '61 a 90', min: 61, max: 90 },
  { label: 'Más de 90', min: 91, max: 9999 },
];

function StarRating({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="-ml-2 flex">
      {[1, 2, 3, 4, 5].map(s => (
        <button
          key={s}
          type="button"
          aria-label={`Dificultad ${s} de 5`}
          aria-pressed={value === s}
          onClick={() => onChange(value === s ? 0 : s)}
          className="flex h-11 w-11 items-center justify-center"
        >
          <Star className={cn('h-6 w-6', s <= value ? 'fill-current' : 'text-muted-foreground')} />
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="heading mb-3">{title}</h3>
      {children}
    </section>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-base font-medium">
      {label}
      <span className={cn('flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors', checked ? 'bg-primary' : 'bg-input')}>
        <span className={cn('h-6 w-6 rounded-full transition-transform', checked ? 'translate-x-6 bg-marker' : 'bg-white')} />
      </span>
    </button>
  );
}

// ---- Game Form ----
function GameForm({ gameToEdit, onClose }: { gameToEdit?: Game; onClose: () => void }) {
  const { games, addGame, updateGame } = useStore();
  useModalLock(true);
  const [name, setName] = useState(gameToEdit?.name || '');
  const [imageUrl, setImageUrl] = useState(gameToEdit?.imageUrl || '');
  const [types, setTypes] = useState<GameType[]>(gameToEdit?.types || []);
  const [isExpansion, setIsExpansion] = useState(gameToEdit?.isExpansion || false);
  const [baseGameId, setBaseGameId] = useState(gameToEdit?.baseGameId || '');
  const [scoringType, setScoringType] = useState<'simple' | 'complex'>(gameToEdit?.scoringTemplate.type || 'simple');
  const [draftCategories, setCategories] = useState<ScoreCategory[]>(
    gameToEdit?.scoringTemplate.type === 'complex' ? gameToEdit.scoringTemplate.categories : []
  );
  const [allowSpecialVictory, setAllowSpecialVictory] = useState(gameToEdit?.allowSpecialVictory || false);
  const [specialVictoryTypes, setSpecialVictoryTypes] = useState<string[]>(gameToEdit?.specialVictoryTypes || []);
  const [newSVT, setNewSVT] = useState('');
  const [difficulty, setDifficulty] = useState(gameToEdit?.difficulty || 0);
  const [duration, setDuration] = useState(gameToEdit?.duration || 0);
  const [newCatName, setNewCatName] = useState('');
  const [formError, setFormError] = useState('');

  const baseGames = games.filter(g => !g.isExpansion && g.id !== gameToEdit?.id);

  const toggleType = (t: GameType) => {
    setTypes(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  };

  const addCategoryFromText = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    setCategories(prev => [...prev, { id: uuid(), name: trimmed, metadata: 'general' }]);
    setNewCatName('');
  };

  const updateCategory = (idx: number, updates: Partial<ScoreCategory>) => {
    setCategories(prev => prev.map((c, i) => i === idx ? { ...c, ...updates } : c));
  };

  const removeCategory = (idx: number) => {
    setCategories(prev => prev.filter((_, i) => i !== idx));
  };

  const applyDuelPadPreset = () => {
    if (!name.trim()) setName('7 Wonders Duel');
    if (!imageUrl.trim()) setImageUrl('/images/7wonders-duel.jpg');
    if (!types.includes('Duel')) setTypes(prev => [...prev, 'Duel']);
    if (!types.includes('Cartas')) setTypes(prev => [...prev, 'Cartas']);
    setScoringType('complex');
    setCategories(buildDuelPadCategories());
    setAllowSpecialVictory(true);
    if (specialVictoryTypes.length === 0) {
      setSpecialVictoryTypes(['Supremacía Militar', 'Supremacía Científica', 'Supremacía Civil']);
    }
    setDifficulty(3);
    setDuration(30);
  };

  const handleSave = () => {
    if (!name.trim()) { setFormError('El nombre es obligatorio'); return; }
    if (isExpansion && !baseGameId) { setFormError('Elige el juego base de la expansión'); return; }
    // Una categoría escrita sin pulsar "+" también cuenta.
    const pending = newCatName.trim();
    const categories = [
      ...draftCategories.filter(c => c.name.trim()),
      ...(pending ? [{ id: uuid(), name: pending, metadata: 'general' as const }] : []),
    ];
    if (scoringType === 'complex' && categories.length === 0) {
      setFormError('Añade al menos una categoría de puntuación');
      return;
    }
    setFormError('');
    // Solo el Duel usa su bloc: el 7 Wonders normal (3-7 jugadores) no.
    const isDuelPad =
      isDuelPadGame({ name, scoringTemplate: { type: 'complex', categories: [] } }) ||
      categories.some(c => c.metadata?.startsWith('wonder_'));
    const template: ScoringTemplate = scoringType === 'simple'
      ? { type: 'simple', categories: [{ id: 'total', name: 'Total' }] }
      : { type: 'complex', categories, ...(isDuelPad ? { layout: 'duel-pad' as const } : {}) };

    const payload = {
      name: name.trim(),
      imageUrl: imageUrl.trim() || undefined,
      types,
      isExpansion,
      baseGameId: isExpansion ? baseGameId : undefined,
      scoringTemplate: template,
      allowSpecialVictory,
      specialVictoryTypes: allowSpecialVictory ? specialVictoryTypes : undefined,
      difficulty: difficulty || undefined,
      duration: duration || undefined,
    };

    if (gameToEdit) {
      const ok = updateGame(gameToEdit.id, payload);
      if (!ok) {
        // Colisión de nombre: no se renombra para no borrar otro juego por dedup.
        setFormError('Ya existe otro juego con ese nombre.');
        return;
      }
    } else if (!addGame(payload)) {
      setFormError('Ya existe un juego con ese nombre.');
      return;
    }
    onClose();
  };

  return (
    <ModalOverlay onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={gameToEdit ? 'Editar juego' : 'Juego nuevo'} className="modal-panel p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-[1.75rem] font-extrabold tracking-[-0.035em]">{gameToEdit ? 'Editar juego' : 'Juego nuevo'}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="icon-btn"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-8">
          <Section title="Información básica">
            <div className="space-y-3">
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Nombre del juego"
                className="input-field" />
              <input value={imageUrl} onChange={e => setImageUrl(e.target.value)} placeholder="URL de imagen o /images/mi-juego.jpg"
                className="input-field" />
              {imageUrl && (
                <div className="aspect-[11/6] w-44 rounded-lg overflow-hidden bg-secondary">
                  <img src={imageUrl} alt="" className="w-full h-full object-cover" onError={e => (e.currentTarget.style.display = 'none')} />
                </div>
              )}
            </div>
          </Section>

          <Section title="Dificultad y duración">
            <div className="space-y-3">
              <StarRating value={difficulty} onChange={setDifficulty} />
              <div className="flex items-center gap-2 flex-wrap">
                <input type="number" inputMode="numeric" value={duration || ''} onChange={e => setDuration(parseInt(e.target.value) || 0)}
                  placeholder="Minutos" className="input-field max-w-28 text-center" />
                {[15, 30, 45, 60, 90, 120].map(m => (
                  <button key={m} type="button" onClick={() => setDuration(m)}
                    className={`chip ${duration === m ? 'chip-active' : ''}`}>
                    {m} min
                  </button>
                ))}
              </div>
            </div>
          </Section>

          <Section title="Tipo de juego">
            <div className="flex flex-wrap gap-2">
              {ALL_TYPES.map(t => (
                <button key={t} onClick={() => toggleType(t)}
                  className={`chip ${types.includes(t) ? 'chip-active' : ''}`}>
                  {t}
                </button>
              ))}
            </div>
          </Section>

          <Section title="Configuración">
            <div className="space-y-3">
              <Switch checked={isExpansion} onChange={setIsExpansion} label="Es una expansión" />

              {isExpansion && (
                <select value={baseGameId} onChange={e => setBaseGameId(e.target.value)}
                  className="input-field">
                  <option value="">Seleccionar juego base...</option>
                  {baseGames.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              )}

              <p className="pt-1 text-sm font-semibold">Puntuación</p>
              <div className="flex gap-2">
                <button onClick={() => setScoringType('simple')}
                  className={`btn flex-1 ${scoringType === 'simple' ? 'btn-primary' : 'btn-secondary'}`}>
                  Un total
                </button>
                <button onClick={() => setScoringType('complex')}
                  className={`btn flex-1 ${scoringType === 'complex' ? 'btn-primary' : 'btn-secondary'}`}>
                  Por categorías
                </button>
              </div>

              <button type="button" onClick={applyDuelPadPreset}
                className="w-full btn btn-secondary">
                <Swords className="h-4 w-4" /> Usar plantilla 7 Wonders Duel
              </button>
            </div>
          </Section>

          {scoringType === 'complex' && (
            <Section title="Categorías de puntuación">
              <div className="space-y-2">
                {draftCategories.map((cat, idx) => (
                  <div key={cat.id} className="flex gap-2 items-center">
                    <input value={cat.name} onChange={e => updateCategory(idx, { name: e.target.value })}
                      placeholder="Categoría" className="input-field min-w-0 flex-1" />
                    <select value={cat.metadata || 'general'} onChange={e => updateCategory(idx, { metadata: e.target.value as ScoreCategory['metadata'] })}
                      aria-label={`Tipo de ${cat.name || 'categoría'}`} className="input-field w-32 shrink-0">
                      <option value="general">General</option>
                      <option value="militar">Militar</option>
                      <option value="ciencia">Ciencia</option>
                      <option value="comercio">Comercio</option>
                      <option value="civil">Civil</option>
                      <option value="gremio">Gremio</option>
                      <option value="maravilla">Maravilla</option>
                      <option value="moneda">Moneda</option>
                      <option value="progreso">Progreso</option>
                      <option value="politica">Política</option>
                      <option value="wonder_civil">7WD · Azul</option>
                      <option value="wonder_comercio">7WD · Verde</option>
                      <option value="wonder_recurso">7WD · Amarilla</option>
                      <option value="wonder_gremio">7WD · Morada</option>
                      <option value="wonder_moneda">7WD · Moneda V</option>
                      <option value="wonder_derrota">7WD · Derrota</option>
                      <option value="wonder_militar">7WD · Militar</option>
                      <option value="wonder_progreso">7WD · Progreso</option>
                      <option value="wonder_dioses">7WD · Dioses</option>
                      <option value="wonder_senado">7WD · Senado</option>
                      <option value="wonder_supremacia_militar">7WD · Supremacía M.</option>
                      <option value="wonder_supremacia_cientifica">7WD · Supremacía C.</option>
                      <option value="wonder_supremacia_civil">7WD · Supremacía V.</option>
                      <option value="wonder_total">7WD · Total</option>
                    </select>
                    <button onClick={() => removeCategory(idx)} aria-label="Quitar" className="btn btn-danger w-11 shrink-0 px-0"><X className="h-5 w-5" /></button>
                  </div>
                ))}
                <div className="flex gap-2 items-center">
                  <input value={newCatName} onChange={e => setNewCatName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCategoryFromText(); } }}
                    placeholder="Nueva categoría..." className="input-field min-w-0 flex-1" />
                  <button onClick={addCategoryFromText} aria-label="Añadir" className="btn btn-primary w-11 shrink-0 px-0"><Plus className="h-5 w-5" /></button>
                </div>
              </div>
            </Section>
          )}

          <Section title="Victoria especial">
            <div className="space-y-3">
              <Switch checked={allowSpecialVictory} onChange={setAllowSpecialVictory} label="Permitir victoria especial" />

              {allowSpecialVictory && (
                <div className="space-y-2">
                  {specialVictoryTypes.map((svt) => (
                    <div key={svt} className="flex gap-2 items-center">
                      <span className="flex-1 input-field">{svt}</span>
                      <button onClick={() => setSpecialVictoryTypes(prev => prev.filter(x => x !== svt))} aria-label="Quitar" className="btn btn-danger w-11 shrink-0 px-0"><X className="h-5 w-5" /></button>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input value={newSVT} onChange={e => setNewSVT(e.target.value)} placeholder="Ej: Supremacía Militar"
                      className="input-field min-w-0 flex-1" />
                    <button onClick={() => { const t = newSVT.trim(); if (t && !specialVictoryTypes.includes(t)) { setSpecialVictoryTypes(p => [...p, t]); setNewSVT(''); } }}
                      aria-label="Añadir" className="btn btn-primary w-11 shrink-0 px-0"><Plus className="h-5 w-5" /></button>
                  </div>
                </div>
              )}
            </div>
          </Section>
        </div>

        {formError && (
          <p role="alert" className="mt-6 text-center text-base font-semibold text-destructive">{formError}</p>
        )}
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="btn btn-lg btn-secondary flex-1">Cancelar</button>
          <button onClick={handleSave} className="btn btn-lg btn-primary flex-1">
            {gameToEdit ? 'Guardar cambios' : 'Crear juego'}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}

// ---- Game Detail (estilo álbum) ----
function GameDetail({ game, onOpen, onClose }: { game: Game; onOpen: (id: string) => void; onClose: () => void }) {
  const { games, matches, players, deleteGame, setEditingGameId, setShowGameForm, toggleFavorite, setTab, setSelectedGameId } = useStore();
  useModalLock(true);
  const expansions = games.filter(g => g.baseGameId === game.id);
  const baseGame = game.isExpansion ? games.find(g => g.id === game.baseGameId) : null;
  const gameMatches = matches.filter(m =>
    game.isExpansion ? m.activeExpansionIds.includes(game.id) || m.gameId === game.id : m.gameId === game.id,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const lostMatches = matches.filter(m => m.gameId === game.id || expansions.some(e => e.id === m.gameId)).length;

  const winnerCounts: Record<string, number> = {};
  gameMatches.forEach(m => { if (m.winnerId) winnerCounts[m.winnerId] = (winnerCounts[m.winnerId] || 0) + 1; });
  const topWinnerId = Object.entries(winnerCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topWinner = players.find(p => p.id === topWinnerId);

  const handleEdit = () => {
    setEditingGameId(game.id);
    setShowGameForm(true);
  };

  const handleDelete = () => {
    onClose();
    deleteGame(game.id);
  };

  const handlePlay = () => {
    // Una expansión se juega desde su juego base.
    setSelectedGameId(baseGame?.id ?? game.id);
    setTab('play');
    onClose();
  };

  return (
    <ModalOverlay onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={game.name} className="modal-panel" onClick={e => e.stopPropagation()}>
        <div className={cn('relative', coverUrls(game).length > 0 ? 'aspect-[2/1]' : 'h-24')}>
          <GameImage game={game} bare />
          <button onClick={onClose} aria-label="Cerrar" className="icon-btn absolute left-4 top-4 bg-background"><X className="h-5 w-5" /></button>
          <button
            onClick={() => toggleFavorite(game.id)}
            aria-pressed={!!game.isFavorite}
            aria-label={game.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            className={cn('icon-btn absolute right-4 top-4', game.isFavorite ? 'bg-marker' : 'bg-background')}>
            <Heart className={cn('h-5 w-5', game.isFavorite && 'fill-current')} />
          </button>
        </div>
        <div className="h-1 bg-foreground" />

        <div className="p-5">
          <h2 className="text-[2rem] font-extrabold leading-[1.05] tracking-[-0.035em]">{game.name}</h2>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted-foreground">
            <span className="mark">{plural(gameMatches.length, 'partida', 'partidas')}</span>
            {!!game.duration && <span>{game.duration} min</span>}
            {!!game.difficulty && <span>Dificultad {game.difficulty} de 5</span>}
          </p>
          {game.types.length > 0 && <p className="mt-1.5 text-base text-muted-foreground">{game.types.join(', ')}</p>}
          {baseGame && (
            <p className="mt-1.5 text-base text-muted-foreground">
              Expansión de{' '}
              <button onClick={() => onOpen(baseGame.id)} className="font-semibold text-foreground underline underline-offset-2">{baseGame.name}</button>
            </p>
          )}

          <div className="mt-5 flex gap-2">
            <button onClick={handlePlay} className="btn btn-lg btn-primary flex-1">Jugar</button>
            <button onClick={handleEdit} aria-label={`Editar ${game.name}`} className="btn btn-lg btn-secondary w-14 px-0"><Pencil className="h-5 w-5" /></button>
            <button onClick={() => setConfirmDelete(true)} aria-label={`Eliminar ${game.name}`} className="btn btn-lg btn-danger w-14 px-0"><Trash2 className="h-5 w-5" /></button>
          </div>

          <dl className="mt-6 divide-y divide-border border-t border-border text-base">
            {topWinner && (
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-muted-foreground">Quien más gana</dt>
                <dd className="text-right font-semibold">{topWinner.name}, {plural(winnerCounts[topWinner.id], 'victoria', 'victorias')}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4 py-3">
              <dt className="shrink-0 text-muted-foreground">Puntuación</dt>
              <dd className="text-right font-semibold">
                {game.scoringTemplate.type === 'simple'
                  ? 'Un total'
                  : game.scoringTemplate.categories.filter(c => c.metadata !== 'wonder_total').map(c => c.name).join(', ')}
              </dd>
            </div>
            {game.allowSpecialVictory && !!game.specialVictoryTypes?.length && (
              <div className="flex justify-between gap-4 py-3">
                <dt className="shrink-0 text-muted-foreground">Victoria especial</dt>
                <dd className="text-right font-semibold">{game.specialVictoryTypes.join(', ')}</dd>
              </div>
            )}
          </dl>

          {expansions.length > 0 && (
            <div className="mt-4">
              <h3 className="heading mb-2">Expansiones</h3>
              <div className="flex flex-wrap gap-2">
                {expansions.map(e => (
                  <button key={e.id} onClick={() => onOpen(e.id)} className="chip">{e.name}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title={`Eliminar "${game.name}"`}
        description={[
          expansions.length > 0 && `También sus expansiones (${expansions.map(e => e.name).join(', ')}).`,
          lostMatches > 0 && `Se borrarán ${lostMatches} ${lostMatches === 1 ? 'partida' : 'partidas'} del historial.`,
          'Esta acción no se puede deshacer.',
        ].filter(Boolean).join(' ')}
        confirmText="Eliminar"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </ModalOverlay>
  );
}

// ---- Library Main ----
type SortKey = 'plays' | 'name-asc' | 'name-desc' | 'duration-asc' | 'duration-desc' | 'difficulty-asc' | 'difficulty-desc' | 'favorites' | 'recent';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'name-asc', label: 'Nombre, A a Z' },
  { key: 'name-desc', label: 'Nombre, Z a A' },
  { key: 'plays', label: 'Más jugados' },
  { key: 'favorites', label: 'Favoritos primero' },
  { key: 'recent', label: 'Últimos añadidos' },
  { key: 'duration-asc', label: 'Más cortos' },
  { key: 'duration-desc', label: 'Más largos' },
  { key: 'difficulty-asc', label: 'Más fáciles' },
  { key: 'difficulty-desc', label: 'Más difíciles' },
];

function compareGames(a: Game, b: Game, sortBy: SortKey, plays: Map<string, number>): number {
  switch (sortBy) {
    case 'plays':
      return (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'es');
    case 'name-asc': return a.name.localeCompare(b.name, 'es');
    case 'name-desc': return b.name.localeCompare(a.name, 'es');
    case 'duration-asc': return (a.duration ?? Infinity) - (b.duration ?? Infinity);
    case 'duration-desc': return (b.duration ?? 0) - (a.duration ?? 0);
    case 'difficulty-asc': return (a.difficulty ?? Infinity) - (b.difficulty ?? Infinity);
    case 'difficulty-desc': return (b.difficulty ?? 0) - (a.difficulty ?? 0);
    case 'favorites':
      return (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0) || a.name.localeCompare(b.name, 'es');
    case 'recent':
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  }
}

export default function Library() {
  const { games, matches, showGameForm, editingGameId, setShowGameForm, setEditingGameId, toggleFavorite } = useStore();
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<GameType | ''>('');
  const [filterDifficulty, setFilterDifficulty] = useState(0);
  const [filterDurationIdx, setFilterDurationIdx] = useState(0);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('name-asc');
  // Se guarda el id, no el juego: así el detalle refleja favoritos y ediciones.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedGame = games.find(g => g.id === selectedId);
  const [showFilters, setShowFilters] = useState(false);

  // Las expansiones viven dentro de su juego base; sin él, aparecen sueltas.
  const baseGames = games.filter(g => !g.isExpansion || !games.some(b => b.id === g.baseGameId));
  const filtered = baseGames.filter(g => {
    const matchSearch = g.name.toLowerCase().includes(search.toLowerCase());
    const matchType = !filterType || g.types.includes(filterType);
    const matchDifficulty = !filterDifficulty || (g.difficulty || 0) === filterDifficulty;
    const dur = DURATION_RANGES[filterDurationIdx];
    const matchDuration = filterDurationIdx === 0 || ((g.duration || 0) >= dur.min && (g.duration || 0) <= dur.max);
    const matchFavorite = !favoritesOnly || !!g.isFavorite;
    return matchSearch && matchType && matchDifficulty && matchDuration && matchFavorite;
  });
  const plays = countPlays(matches);
  const sorted = [...filtered].sort((a, b) => compareGames(a, b, sortBy, plays));
  const expansionCounts = new Map<string, number>();
  for (const g of games) if (g.baseGameId) expansionCounts.set(g.baseGameId, (expansionCounts.get(g.baseGameId) ?? 0) + 1);

  const gameToEdit = editingGameId ? games.find(g => g.id === editingGameId) : undefined;
  const activeFiltersCount = (filterType ? 1 : 0) + (filterDifficulty ? 1 : 0) + (filterDurationIdx ? 1 : 0) + (favoritesOnly ? 1 : 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ludoteca"
        subtitle={`${plural(baseGames.length, 'juego', 'juegos')}, ${plural(matches.length, 'partida', 'partidas')}`}
        action={
          <button onClick={() => { setEditingGameId(null); setShowGameForm(true); }} className="btn btn-marker h-12">
            <Plus className="h-5 w-5" strokeWidth={2.6} /> Juego
          </button>
        }
      />

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar en la estantería"
            aria-label="Buscar juego" className="input-field h-12 rounded-full !pl-12" />
        </div>
        <button onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} aria-label="Ordenar y filtrar"
          className={cn('icon-btn relative h-12 w-12', showFilters && 'bg-primary text-primary-foreground hover:bg-primary')}>
          <SlidersHorizontal className="h-5 w-5" />
          {activeFiltersCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-marker text-xs font-bold text-foreground">
              {activeFiltersCount}
            </span>
          )}
        </button>
      </div>

      {showFilters && (
        <div className="space-y-4 border-b-[1.5px] border-border pb-5">
          <FilterRow title="Ordenar">
            {SORT_OPTIONS.map(opt => (
              <button key={opt.key} onClick={() => setSortBy(opt.key)} aria-pressed={sortBy === opt.key}
                className={cn('chip', sortBy === opt.key && 'chip-active')}>{opt.label}</button>
            ))}
          </FilterRow>
          <FilterRow title="Tipo">
            <button onClick={() => setFavoritesOnly(v => !v)} aria-pressed={favoritesOnly}
              className={cn('chip', favoritesOnly && 'chip-active')}>
              <Heart className={cn('h-4 w-4', favoritesOnly && 'fill-current')} /> Solo favoritos
            </button>
            {ALL_TYPES.map(t => (
              <button key={t} onClick={() => setFilterType(filterType === t ? '' : t)} aria-pressed={filterType === t}
                className={cn('chip', filterType === t && 'chip-active')}>{t}</button>
            ))}
          </FilterRow>
          <FilterRow title="Dificultad">
            {[1, 2, 3, 4, 5].map(d => (
              <button key={d} onClick={() => setFilterDifficulty(filterDifficulty === d ? 0 : d)} aria-pressed={filterDifficulty === d}
                aria-label={`Dificultad ${d} de 5`} className={cn('chip', filterDifficulty === d && 'chip-active')}>
                {d} <Star className="h-4 w-4 fill-current" />
              </button>
            ))}
          </FilterRow>
          <FilterRow title="Duración">
            {DURATION_RANGES.slice(1).map((range, i) => (
              <button key={range.label} onClick={() => setFilterDurationIdx(filterDurationIdx === i + 1 ? 0 : i + 1)}
                aria-pressed={filterDurationIdx === i + 1} className={cn('chip', filterDurationIdx === i + 1 && 'chip-active')}>
                {range.label}
              </button>
            ))}
          </FilterRow>
          {activeFiltersCount > 0 && (
            <button onClick={() => { setFilterType(''); setFilterDifficulty(0); setFilterDurationIdx(0); setFavoritesOnly(false); }}
              className="min-h-11 text-base font-semibold underline underline-offset-4">
              Quitar filtros
            </button>
          )}
        </div>
      )}

      <Shelves games={sorted} plays={plays} expansions={expansionCounts} onOpen={setSelectedId} onToggleFavorite={toggleFavorite} />

      {sorted.length === 0 && (
        <EmptyState title={games.length === 0 ? 'La estantería está vacía' : 'Ningún juego coincide'}>
          {games.length === 0 ? 'Añade tu primer juego para empezar.' : 'Prueba con otro nombre o quita algún filtro.'}
        </EmptyState>
      )}

      {selectedGame && <GameDetail key={selectedGame.id} game={selectedGame} onOpen={setSelectedId} onClose={() => setSelectedId(null)} />}
      {showGameForm && <GameForm gameToEdit={gameToEdit} onClose={() => setShowGameForm(false)} />}
    </div>
  );
}

function FilterRow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">{title}</p>
      <div className="chip-row">{children}</div>
    </div>
  );
}
