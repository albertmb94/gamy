import { useState } from 'react';

/**
 * Casilla de puntuación con borrador: se puede dejar vacía y escribir un
 * negativo. Con `parseInt(v) || 0` en cada tecla, "" y "-" se convertían en 0.
 */
export function ScoreInput({
  value,
  onCommit,
  allowNegative = true,
  ...rest
}: {
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  /** false = teclado solo de dígitos en móvil (el de iOS no tiene signo menos). */
  allowNegative?: boolean;
} & Pick<React.InputHTMLAttributes<HTMLInputElement>, 'className' | 'style' | 'placeholder' | 'aria-label'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const committed = value === undefined ? '' : String(value);

  return (
    <input
      {...rest}
      type="number"
      step={1}
      inputMode={allowNegative ? undefined : 'numeric'}
      value={draft ?? committed}
      onFocus={(e) => {
        setDraft(committed);
        e.target.select();
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseInt(e.target.value, 10);
        onCommit(Number.isNaN(n) ? undefined : n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
