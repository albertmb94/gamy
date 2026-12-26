import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRAWN_COVERS, coverUrls } from './covers';

describe('coverUrls', () => {
  it('la imagen del usuario va antes que la dibujada', () => {
    expect(coverUrls({ name: 'Jenga', imageUrl: '/mia.jpg' })).toEqual(['/mia.jpg', '/images/covers/jenga.svg']);
  });
  it('encuentra la tapa sin importar mayúsculas ni espacios', () => {
    expect(coverUrls({ name: ' ravensburger  POKÉMON puzzle (1000 piezas) ' })).toEqual(['/images/covers/puzzle-1000.svg']);
    expect(coverUrls({ name: 'Otro juego' })).toEqual([]);
  });
  it('todas las tapas existen en public', () => {
    for (const file of Object.values(DRAWN_COVERS)) expect(existsSync(`public/images/covers/${file}.svg`), file).toBe(true);
  });
});
