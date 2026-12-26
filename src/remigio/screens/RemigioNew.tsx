import { useState } from 'react';
import { Plus, Minus, Settings } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useRemigioStore } from '../../store/useRemigioStore';
import { useRemigioDefaults, REMIGIO_MAX_PLAYERS, REMIGIO_MIN_PLAYERS } from '../../store/useRemigioDefaults';
import { lastPrices } from '../engine';
import { IntegerField, MoneyField } from '../components/NumberDraftInput';

export function RemigioNew() {
  const { sessions, create, openSession, goList, goSettings } = useRemigioStore();
  const defaults = useRemigioDefaults();

  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [targetScore, setTargetScore] = useState(defaults.defaultTargetScore);
  // Los ajustes son de cada dispositivo: si aquí no hay precios, valen los de
  // la última partida con dinero, que sí se sincroniza.
  const [remembered] = useState(() =>
    defaults.defaultPricePerRound || defaults.defaultPricePerGame || defaults.defaultPricePerReentry ? null : lastPrices(sessions));
  const [pricePerRound, setPricePerRound] = useState(remembered?.round ?? defaults.defaultPricePerRound);
  const [pricePerGame, setPricePerGame] = useState(remembered?.game ?? defaults.defaultPricePerGame);
  const [pricePerReentry, setPricePerReentry] = useState(remembered?.reentry ?? defaults.defaultPricePerReentry);
  const [names, setNames] = useState<string[]>(() => {
    const stored = defaults.defaultPlayerNames;
    const count = Math.max(2, stored.length || 3);
    return Array.from({ length: count }, (_, i) => stored[i] ?? '');
  });
  const [error, setError] = useState('');

  const setNameAt = (i: number, v: string) =>
    setNames((arr) => arr.map((n, idx) => (idx === i ? v : n)));
  const addPlayer = () => setNames((arr) => (arr.length < REMIGIO_MAX_PLAYERS ? [...arr, ''] : arr));
  const removePlayer = () => setNames((arr) => (arr.length > REMIGIO_MIN_PLAYERS ? arr.slice(0, -1) : arr));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNames = names.map((n) => n.trim()).filter(Boolean);
    if (cleanNames.length < REMIGIO_MIN_PLAYERS) {
      setError(`Añade al menos ${REMIGIO_MIN_PLAYERS} jugadores`);
      return;
    }
    if (new Set(cleanNames.map((n) => n.toLowerCase())).size !== cleanNames.length) {
      setError('Hay nombres repetidos: distingue a cada jugador.');
      return;
    }
    if (cleanNames.length > maxPlayers) {
      setError(`Tienes ${cleanNames.length} jugadores pero el máximo es ${maxPlayers}`);
      return;
    }
    setError('');
    const id = create({
      name: name.trim() || 'Partida de Remigio',
      maxPlayers,
      targetScore,
      pricePerRound,
      pricePerGame,
      pricePerReentry,
      playerNames: cleanNames,
    });
    openSession(id);
  };

  return (
    <div className="space-y-6 pb-[calc(1.75rem+env(safe-area-inset-bottom))]">
      <PageHeader title="Partida nueva" onBack={goList}
        action={<button onClick={goSettings} aria-label="Valores por defecto" className="icon-btn"><Settings className="h-5 w-5" /></button>} />

      <form onSubmit={handleSubmit} className="space-y-8">
        <section className="space-y-4">
          <div>
            <h2 className="heading">Reglas y precios</h2>
            <p className="text-base text-muted-foreground">{remembered ? 'Con los precios de vuestra última partida. ' : ''}Pon 0 € en lo que no juguéis con dinero.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Nombre de la partida</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Partida del sábado" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="maxPlayers">Máx. jugadores</Label>
              <IntegerField id="maxPlayers" min={REMIGIO_MIN_PLAYERS} max={REMIGIO_MAX_PLAYERS}
                value={maxPlayers}
                onCommit={(n) => setMaxPlayers(Math.min(REMIGIO_MAX_PLAYERS, Math.max(REMIGIO_MIN_PLAYERS, n)))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="targetScore">Puntos objetivo</Label>
              <IntegerField id="targetScore" min={1} value={targetScore}
                onCommit={(n) => { if (n > 0) setTargetScore(n); }} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Al llegar a {targetScore} ya te reenganchas.</p>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label htmlFor="ppr">€ por ronda</Label>
              <MoneyField id="ppr" value={pricePerRound} onCommit={setPricePerRound} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ppg">€ por partida</Label>
              <MoneyField id="ppg" value={pricePerGame} onCommit={setPricePerGame} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ppre">€ reenganche</Label>
              <MoneyField id="ppre" value={pricePerReentry} onCommit={setPricePerReentry} />
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div>
            <h2 className="heading">Jugadores</h2>
            <p className="text-base text-muted-foreground">De 2 a 8, en el orden en que os sentáis.</p>
          </div>
          {names.map((n, i) => (
            <div key={i} className="space-y-1.5">
              <Label htmlFor={`player-${i}`}>Jugador {i + 1}</Label>
              <Input id={`player-${i}`} value={n} onChange={(e) => setNameAt(i, e.target.value)} placeholder={`Nombre del jugador ${i + 1}`} required={i < 2} />
            </div>
          ))}
          <div className="flex gap-2 pt-2">
            <Button type="button" variant="outline" onClick={removePlayer} disabled={names.length <= 2}>
              <Minus className="h-5 w-5" />
              Quitar
            </Button>
            <Button type="button" variant="outline" onClick={addPlayer} disabled={names.length >= 8}>
              <Plus className="h-5 w-5" />
              Añadir
            </Button>
          </div>
        </section>

        {error && <p role="alert" className="text-base font-semibold text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full">Empezar partida</Button>
      </form>
    </div>
  );
}