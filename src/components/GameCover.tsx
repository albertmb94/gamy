import { cn } from '../utils/cn';
import { Game } from '../types';

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  // Mezcla final: sin ella, nombres parecidos caen en el mismo color.
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

const BOXES = [
  'bg-foreground text-background',
  'bg-[#dfe3da] text-foreground',
  'bg-[#4a5148] text-background',
  'bg-[#b7bfb0] text-foreground',
  'bg-marker text-foreground',
];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** Tapa de caja tipográfica para juegos sin imagen; siempre la misma por juego. */
export function GameCover({ game, compact = false, bare = false, className }: {
  game?: Game;
  compact?: boolean;
  /** Sin nombre, donde ya se lee al lado. */
  bare?: boolean;
  className?: string;
}) {
  const name = game?.name ?? '?';
  const box = BOXES[hashStr(name) % BOXES.length];
  if (compact) {
    return (
      <div aria-hidden className={cn('flex h-full w-full items-center justify-center text-base font-extrabold', box, className)}>
        {initials(name)}
      </div>
    );
  }
  return (
    <div aria-hidden className={cn('flex h-full w-full items-end overflow-hidden p-3', box, className)}>
      {!bare && <span className="line-clamp-2 text-[1.375rem] font-extrabold leading-[1.02] tracking-[-0.035em] [overflow-wrap:anywhere]">{name}</span>}
    </div>
  );
}
