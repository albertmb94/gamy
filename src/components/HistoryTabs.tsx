import { useStore } from '../store/useStore';
import type { ViewTab } from '../types';

const TABS: { key: ViewTab; label: string }[] = [
  { key: 'history', label: 'Partidas' },
  { key: 'stats', label: 'Ranking' },
  { key: 'players', label: 'Jugadores' },
];

/** Las tres vistas que cuelgan de «Historial» en la navegación. */
export function HistoryTabs() {
  const { currentTab, setTab } = useStore();
  return (
    <div className="grid grid-cols-3 border-b-[1.5px] border-border">
      {TABS.map(({ key, label }) => (
        <button
          key={key}
          onClick={() => setTab(key)}
          aria-current={currentTab === key ? 'page' : undefined}
          className={
            currentTab === key
              ? '-mb-[1.5px] h-11 border-b-4 border-foreground text-base font-bold'
              : 'h-11 text-base font-medium text-muted-foreground'
          }
        >
          {label}
        </button>
      ))}
    </div>
  );
}
