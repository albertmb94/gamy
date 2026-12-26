import type { Player } from '../types';
import { cn } from '../utils/cn';

export interface SpecialVictory {
  type: string;
  /** Vacío hasta que se elige quién ganó. */
  playerId: string;
}

/** Cómo terminó la partida (por puntos o victoria especial) y quién ganó. */
export function WinnerPicker({
  players,
  winnerId,
  onWinner,
  special,
  specialTypes,
  onSpecial,
  tiedAt,
}: {
  players: Player[];
  winnerId: string;
  onWinner: (playerId: string) => void;
  special: SpecialVictory | null;
  specialTypes: string[];
  onSpecial: (next: SpecialVictory | null) => void;
  /** Puntos a los que hay un empate sin resolver. */
  tiedAt?: number;
}) {
  return (
    <div className="space-y-5">
      {specialTypes.length > 0 && (
        <section>
          <h3 className="heading mb-2.5">¿Cómo terminó?</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={!special} onClick={() => onSpecial(null)} className={cn('chip', !special && 'chip-active')}>
              Por puntos
            </button>
            {specialTypes.map((type) => (
              <button key={type} type="button" aria-pressed={special?.type === type}
                onClick={() => onSpecial(special?.type === type ? null : { type, playerId: '' })}
                className={cn('chip', special?.type === type && 'chip-active')}>
                {type}
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3 className="heading mb-2.5">¿Quién gana?</h3>
        {tiedAt !== undefined && (
          <p className="mb-2.5 text-base text-muted-foreground">Empate a {tiedAt}. Toca otro nombre si no gana quien está marcado.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {players.map((p) => (
            <button key={p.id} type="button" aria-pressed={winnerId === p.id} onClick={() => onWinner(p.id)}
              className={cn('chip', winnerId === p.id && 'chip-marker')}>
              {p.name}
            </button>
          ))}
        </div>
        {special && !special.playerId && (
          <p role="status" className="mt-2.5 text-base font-semibold">Falta elegir quién ganó por {special.type.toLowerCase()}.</p>
        )}
      </section>
    </div>
  );
}
