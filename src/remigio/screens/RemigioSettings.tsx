import { useState } from 'react';
import { Plus, Minus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useRemigioDefaults, REMIGIO_DEFAULTS } from '../../store/useRemigioDefaults';
import { useRemigioStore } from '../../store/useRemigioStore';
import { IntegerField, MoneyField } from '../components/NumberDraftInput';

type Notice = 'saved' | 'reset' | null;

export function RemigioSettings() {
  const goList = useRemigioStore((s) => s.goList);
  const stored = useRemigioDefaults();

  const [pricePerRound, setPricePerRound] = useState(stored.defaultPricePerRound);
  const [pricePerGame, setPricePerGame] = useState(stored.defaultPricePerGame);
  const [pricePerReentry, setPricePerReentry] = useState(stored.defaultPricePerReentry);
  const [targetScore, setTargetScore] = useState(stored.defaultTargetScore);
  const [playerNames, setPlayerNames] = useState<string[]>(
    stored.defaultPlayerNames.length > 0 ? stored.defaultPlayerNames : [''],
  );
  const [notice, setNotice] = useState<Notice>(null);

  const handleSave = () => {
    stored.setDefaults({
      defaultPricePerRound: pricePerRound,
      defaultPricePerGame: pricePerGame,
      defaultPricePerReentry: pricePerReentry,
      defaultTargetScore: targetScore,
      defaultPlayerNames: playerNames.map((n) => n.trim()).filter((n) => n !== ''),
    });
    setNotice('saved');
  };

  const handleReset = () => {
    stored.resetDefaults();
    // Reflejar los valores canónicos reales del store (no literales sueltos).
    setPricePerRound(REMIGIO_DEFAULTS.defaultPricePerRound);
    setPricePerGame(REMIGIO_DEFAULTS.defaultPricePerGame);
    setPricePerReentry(REMIGIO_DEFAULTS.defaultPricePerReentry);
    setTargetScore(REMIGIO_DEFAULTS.defaultTargetScore);
    setPlayerNames(REMIGIO_DEFAULTS.defaultPlayerNames.length > 0 ? [...REMIGIO_DEFAULTS.defaultPlayerNames] : ['']);
    setNotice('reset');
  };

  const addPlayerName = () => setPlayerNames((arr) => [...arr, '']);
  const removePlayerName = (i: number) =>
    setPlayerNames((arr) => {
      const next = arr.filter((_, idx) => idx !== i);
      return next.length > 0 ? next : [''];
    });
  const updatePlayerName = (i: number, value: string) =>
    setPlayerNames((arr) => arr.map((n, idx) => (idx === i ? value : n)));

  return (
    <div className="space-y-8 pb-[calc(1.75rem+env(safe-area-inset-bottom))]">
      <PageHeader title="Ajustes de remigio" onBack={goList} />

      <section className="space-y-4">
        <div>
          <h2 className="heading">Valores por defecto</h2>
          <p className="text-base text-muted-foreground">Se rellenarán automáticamente al crear una nueva partida.</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="targetScore">Puntos objetivo</Label>
            <IntegerField
              id="targetScore"
              value={targetScore}
              onCommit={(n) => { if (n > 0) setTargetScore(n); }}
              min={1}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="pricePerRound">€ por ronda</Label>
            <MoneyField
              id="pricePerRound"
              value={pricePerRound}
              onCommit={setPricePerRound}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pricePerGame">€ por partida</Label>
            <MoneyField
              id="pricePerGame"
              value={pricePerGame}
              onCommit={setPricePerGame}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pricePerReentry">€ reenganche</Label>
            <MoneyField
              id="pricePerReentry"
              value={pricePerReentry}
              onCommit={setPricePerReentry}
            />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="heading">Jugadores por defecto</h2>
          <p className="text-base text-muted-foreground">Nombres que aparecerán pre-rellenados al crear una partida.</p>
        </div>
        {playerNames.map((name, i) => (
          <div key={i} className="flex gap-2 items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor={`default-player-${i}`}>Jugador {i + 1}</Label>
              <Input
                id={`default-player-${i}`}
                value={name}
                onChange={(e) => updatePlayerName(i, e.target.value)}
                placeholder={`Nombre del jugador ${i + 1}`}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => removePlayerName(i)}
              disabled={playerNames.length <= 1}
              aria-label={`Quitar jugador ${i + 1}`}
            >
              <Minus className="h-5 w-5" />
            </Button>
          </div>
        ))}

        <Button type="button" variant="outline" onClick={addPlayerName}>
          <Plus className="h-5 w-5" />
          Añadir jugador
        </Button>
      </section>

      <div>
        <p role="status" className="mb-2 min-h-6 text-center text-base font-semibold">
          {notice === 'saved' ? 'Ajustes guardados' : notice === 'reset' ? 'Valores de fábrica restablecidos' : ''}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" onClick={handleReset} className="flex-1 px-3">Restablecer</Button>
          <Button size="lg" onClick={handleSave} className="flex-1 px-3">Guardar</Button>
        </div>
      </div>
    </div>
  );
}
