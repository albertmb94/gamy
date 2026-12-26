/** "0,10 €", "1 €": sin decimales cuando no aportan. El espacio no se parte. */
export function price(n: number): string {
  return `${n.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}\u00a0€`;
}

/** Saldo con signo tipográfico: "+1,20", "−0,50", "0". */
export function signed(n: number): string {
  if (n === 0) return '0';
  const abs = Math.abs(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n > 0 ? '+' : '−'}${abs}`;
}

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
