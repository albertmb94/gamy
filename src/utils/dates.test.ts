import { describe, expect, it } from 'vitest';
import { shortDate } from './dates';
import { price, signed } from './format';

describe('shortDate', () => {
  const now = new Date(2026, 11, 26, 0, 30);
  it('nombra los días cercanos por calendario, no por horas', () => {
    expect(shortDate(new Date(2026, 11, 26, 0, 5).toISOString(), now)).toBe('Hoy');
    expect(shortDate(new Date(2026, 11, 25, 23, 50).toISOString(), now)).toBe('Ayer');
    expect(shortDate(new Date(2026, 11, 22, 18).toISOString(), now)).toBe('Martes 22');
  });
  it('añade el año solo si no es el actual', () => {
    expect(shortDate(new Date(2026, 5, 3).toISOString(), now)).toBe('3 jun');
    expect(shortDate(new Date(2025, 5, 3).toISOString(), now)).toBe('3 jun 2025');
    expect(shortDate('', now)).toBe('Sin fecha');
  });
});

describe('importes', () => {
  it('usa coma decimal y signo menos tipográfico', () => {
    expect([signed(1.2), signed(-0.5), signed(0)]).toEqual(['+1,20', '−0,50', '0']);
    expect([price(0.1), price(1)]).toEqual(['0,10\u00a0€', '1\u00a0€']);
  });
});
