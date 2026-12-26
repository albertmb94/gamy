import { useLayoutEffect, useRef } from 'react';
import { BottomNav } from '../components/BottomNav';
import { cn } from '../utils/cn';
import { useRemigioStore } from '../store/useRemigioStore';
import { RemigioList } from './screens/RemigioList';
import { RemigioNew } from './screens/RemigioNew';
import { RemigioSession } from './screens/RemigioSession';
import { RemigioSettings } from './screens/RemigioSettings';

export function RemigioModule() {
  const { open, screen, activeSessionId } = useRemigioStore();
  const mainRef = useRef<HTMLElement>(null);

  // Al cambiar de pantalla dentro del módulo, el scroll vuelve arriba. En
  // layout, para que la partida pueda bajar después a su última ronda.
  useLayoutEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [screen, activeSessionId]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-background">
      <main ref={mainRef} className="flex-1 overflow-y-auto overscroll-contain px-[1.125rem] pt-[max(1.25rem,env(safe-area-inset-top))]">
        {/* En tablet, la partida aprovecha todo el ancho: hoja y teclado juntos. */}
        <div className={cn('mx-auto h-full', screen === 'session' ? 'max-w-6xl' : 'max-w-3xl')}>
          {screen === 'list' && <RemigioList />}
          {screen === 'new' && <RemigioNew />}
          {screen === 'settings' && <RemigioSettings />}
          {screen === 'session' && activeSessionId && <RemigioSession key={activeSessionId} sessionId={activeSessionId} />}
        </div>
      </main>
      {/* La lista es una pestaña más; dentro de una partida, la hoja manda. */}
      {screen === 'list' && <BottomNav />}
    </div>
  );
}
