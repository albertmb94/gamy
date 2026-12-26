import type { Game, ScoreCategory, ScoreCategoryMetadata } from '../types';

const BLUE = '#2f6fd6';
const GREEN = '#2c9b57';
const YELLOW = '#e0a91b';
const PURPLE = '#7a4cc2';
const RED = '#c63a2f';

/** Color de la carta o ficha de cada categoría; sin entrada = sin marca. */
export const CATEGORY_COLORS: Partial<Record<ScoreCategoryMetadata, string>> = {
  wonder_civil: BLUE,
  civil: BLUE,
  wonder_comercio: GREEN,
  comercio: YELLOW,
  ciencia: GREEN,
  wonder_recurso: YELLOW,
  wonder_gremio: PURPLE,
  gremio: PURPLE,
  wonder_dioses: '#5cb3dd',
  maravilla: '#c9742a',
  wonder_progreso: '#4f9d94',
  progreso: '#4f9d94',
  wonder_moneda: '#b78a12',
  moneda: '#b78a12',
  wonder_militar: RED,
  militar: RED,
  wonder_senado: '#7d756b',
  politica: '#7d756b',
};

/** Categorías por defecto para el scorepad de 7 Wonders Duel en el orden
 *  acordado: Azules, Verdes, Amarillas, Moradas, Dioses, Maravillas,
 *  Fichas Progreso, Monedas, Militar, Senado y Total (siempre abajo).
 *  Las supremacías NO son filas del scorepad — son la condición de victoria
 *  que se marca en el bloque inferior (WinnerPicker).
 *
 *  Los `id` son estables: las migraciones los conservan para no perder las
 *  puntuaciones de partidas históricas. */
export function buildDuelPadCategories(): ScoreCategory[] {
  return [
    { id: 'civil', name: 'Azules', metadata: 'wonder_civil' },
    { id: 'comercio', name: 'Verdes', metadata: 'wonder_comercio' },
    { id: 'recurso', name: 'Amarillas', metadata: 'wonder_recurso' },
    { id: 'gremio', name: 'Moradas', metadata: 'wonder_gremio' },
    { id: 'dioses', name: 'Dioses', metadata: 'wonder_dioses' },
    { id: 'etapa', name: 'Maravillas', metadata: 'maravilla' },
    { id: 'progreso', name: 'Fichas Progreso', metadata: 'wonder_progreso' },
    { id: 'monedas', name: 'Monedas', metadata: 'moneda' },
    { id: 'militar', name: 'Militar', metadata: 'wonder_militar' },
    { id: 'senado', name: 'Senado', metadata: 'wonder_senado' },
    { id: 'total', name: 'Total', metadata: 'wonder_total' },
  ];
}

/**
 * Tipos de supremacía reconocidas como condición de victoria del scorepad.
 * Se mantienen sincronizados con `specialVictoryTypes` del juego semilla.
 */
export const SUPREMACY_TYPES = [
  'Supremacía Militar',
  'Supremacía Científica',
  'Supremacía Civil',
] as const;
export type SupremacyType = typeof SUPREMACY_TYPES[number];

/** Categorías del scorepad Duel en el orden visual acordado (Azules,
 *  Verdes, Amarillas, Moradas, Dioses, Maravillas, Fichas Progreso,
 *  Monedas, Militar, Senado, Total). Las supremacías no entran aquí: son
 *  la condición de victoria, no una fila. */
export const DUEL_PAD_METADATA_ORDER: ScoreCategoryMetadata[] = [
  'wonder_civil',
  'wonder_comercio',
  'wonder_recurso',
  'wonder_gremio',
  'wonder_dioses',
  'maravilla',
  'wonder_progreso',
  'moneda',
  'wonder_militar',
  'wonder_senado',
  'wonder_total',
];

/** Metadatos que NUNCA deben renderizarse como fila del scorepad Duel:
 *  supremacías (son condición de victoria), la derrota (obsoleta), y filas
 *  legacy retiradas o duplicadas que ya tienen su fila canónica. */
export const DUEL_PAD_EXCLUDED_METADATA: ReadonlySet<ScoreCategoryMetadata> = new Set([
  'wonder_derrota',
  'wonder_supremacia_militar',
  'wonder_supremacia_cientifica',
  'wonder_supremacia_civil',
  'militar', // legacy: usado en achievements pero no en filas
  'ciencia', // legacy: sustituida por Fichas Progreso/Dioses
  'wonder_moneda', // legacy: duplicada por Fichas Progreso
]);

/**
 * ÚNICA fuente de verdad para el total de un scorepad Duel: suma las
 * categorías visibles del bloc (excluye metadatos excluidos y la propia
 * fila de Total). Usada por el scorepad en juego, por el total guardado y
 * por el preview de edición en Historial, de modo que los tres valores no
 * pueden divergir.
 */
export function computeDuelTotal(
  categories: ScoreCategory[],
  scores: Record<string, number>
): number {
  return categories.reduce((sum, cat) => {
    // Una categoría propia sin metadato sí puntúa: el bloc le pinta casilla.
    if (cat.metadata && DUEL_PAD_EXCLUDED_METADATA.has(cat.metadata)) return sum;
    if (cat.metadata === 'wonder_total' || cat.id === 'total') return sum;
    const v = scores[cat.id];
    return sum + (typeof v === 'number' && !Number.isNaN(v) ? v : 0);
  }, 0);
}

/**
 * Fusiona las categorías del juego base con las de sus expansiones activas
 * eliminando duplicados por id (la primera aparición gana: base antes que
 * expansión). Evita dobles conteos y React duplicate keys.
 */
export function mergeCategoriesById(
  ...groups: ScoreCategory[][]
): ScoreCategory[] {
  const seen = new Set<string>();
  const result: ScoreCategory[] = [];
  for (const group of groups) {
    for (const cat of group) {
      if (seen.has(cat.id)) continue;
      seen.add(cat.id);
      result.push(cat);
    }
  }
  return result;
}

/** Detección única de "¿es un juego con scorepad Duel?" */
export function isDuelPadGame(game: Pick<Game, 'name' | 'scoringTemplate'>): boolean {
  return (
    game.scoringTemplate.layout === 'duel-pad' ||
    /7\s*wonders\s*duel/i.test(game.name)
  );
}

/**
 * Categorías del scorepad Duel en el orden visual canónico. Completa filas
 * que falten con los defaults y descarta metadatos excluidos (supremacías,
 * derrota, legacy). ÚNICA fuente de verdad usada por el scorepad en juego
 * y por la vista readonly/edición del historial.
 */
export function orderedDuelCategories(
  game: Pick<Game, 'name' | 'scoringTemplate'>
): ScoreCategory[] {
  const defaults = buildDuelPadCategories();
  const out: ScoreCategory[] = [];
  const seen = new Set<string>();
  const isExcluded = (c: ScoreCategory) =>
    !!c.metadata && DUEL_PAD_EXCLUDED_METADATA.has(c.metadata);
  DUEL_PAD_METADATA_ORDER.forEach(meta => {
    const found = game.scoringTemplate.categories.find(c => c.metadata === meta);
    const def = defaults.find(d => d.metadata === meta);
    const cat = found || def;
    if (cat && !seen.has(cat.id) && !isExcluded(cat)) {
      seen.add(cat.id);
      out.push(cat);
    }
  });
  // Filas propias (p. ej. de una expansión): siempre por encima del Total.
  const extras: ScoreCategory[] = [];
  game.scoringTemplate.categories.forEach(c => {
    if (!seen.has(c.id) && !isExcluded(c) && c.metadata !== 'wonder_total') {
      seen.add(c.id);
      extras.push(c);
    }
  });
  const totalIdx = out.findIndex(c => c.metadata === 'wonder_total');
  out.splice(totalIdx >= 0 ? totalIdx : out.length, 0, ...extras);
  return out;
}

/**
 * Lleva la plantilla de un 7 Wonders Duel al set canónico conservando los ids
 * existentes, para no perder las puntuaciones de partidas históricas. Las
 * categorías propias del usuario se mantienen. Idempotente.
 */
export function normalizeDuelGame(game: Game): Game {
  return {
    ...game,
    scoringTemplate: {
      ...game.scoringTemplate,
      type: 'complex',
      layout: 'duel-pad',
      categories: orderedDuelCategories(game).map(c => {
        const def = buildDuelPadCategories().find(d => d.metadata === c.metadata);
        return def ? { ...c, name: def.name } : c;
      }),
    },
    allowSpecialVictory: true,
    specialVictoryTypes: Array.from(new Set([...(game.specialVictoryTypes || []), ...SUPREMACY_TYPES])),
  };
}