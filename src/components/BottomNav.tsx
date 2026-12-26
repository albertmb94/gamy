import { useStore } from '../store/useStore';
import { useRemigioStore } from '../store/useRemigioStore';
import { cn } from '../utils/cn';
import type { ViewTab } from '../types';

const ITEMS: { key: ViewTab | 'remigio'; label: string }[] = [
  { key: 'library', label: 'Ludoteca' },
  { key: 'play', label: 'Jugar' },
  { key: 'history', label: 'Historial' },
  { key: 'remigio', label: 'Remigio' },
];

/** Remigio es un módulo a pantalla completa, pero se navega como una pestaña más. */
export function BottomNav() {
  const { currentTab, setTab } = useStore();
  const { open, openModule, closeModule } = useRemigioStore();
  // Ranking y Jugadores cuelgan de Historial.
  const tab = currentTab === 'stats' || currentTab === 'players' ? 'history' : currentTab;
  const active = open ? 'remigio' : tab;

  const go = (key: ViewTab | 'remigio') => {
    if (key === 'remigio') return openModule();
    closeModule();
    setTab(key);
  };

  return (
    <nav aria-label="Principal" className="bottom-nav">
      <div className="mx-auto flex max-w-md justify-between">
        {ITEMS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => go(key)}
            aria-current={active === key ? 'page' : undefined}
            className={cn(
              'h-12 rounded-full px-3 text-base min-[400px]:px-4 transition-colors',
              active === key ? 'bg-primary font-bold text-primary-foreground' : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}
