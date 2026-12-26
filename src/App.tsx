import { useEffect } from 'react';
import { useStore } from './store/useStore';
import { useRemigioStore } from './store/useRemigioStore';
import { startDbMonitor } from './db/turso';
import { BottomNav } from './components/BottomNav';
import Library from './components/Library';
import Players from './components/Players';
import PlaySession from './components/PlaySession';
import History from './components/History';
import Stats from './components/Stats';
import { RemigioModule } from './remigio/RemigioModule';

export default function App() {
  const { currentTab, loadFromLocalDb } = useStore();
  const dbStatus = useStore((s) => s.dbStatus);
  const setDbStatus = useStore((s) => s.setDbStatus);
  const syncFromRemote = useStore((s) => s.syncFromRemote);
  const checkConnection = useStore((s) => s.checkConnection);
  const hydrated = useStore((s) => s.hydrated);
  const loadRemigio = useRemigioStore((s) => s.load);
  const syncRemigio = useRemigioStore((s) => s.syncAll);
  const remigioHydrated = useRemigioStore((s) => s.hydrated);

  useEffect(() => {
    loadFromLocalDb();
    loadRemigio();
  }, [loadFromLocalDb, loadRemigio]);

  // Toda la sincronización cuelga de este sondeo de conexión.
  useEffect(() => startDbMonitor(setDbStatus), [setDbStatus]);

  // Única vía de sincronización completa: al conectar (o reconectar) y solo
  // con los datos locales ya leídos, para no pisar cambios sin subir.
  useEffect(() => {
    if (dbStatus === 'connected' && hydrated) syncFromRemote();
  }, [dbStatus, hydrated, syncFromRemote]);
  useEffect(() => {
    if (dbStatus === 'connected' && remigioHydrated) syncRemigio();
  }, [dbStatus, remigioHydrated, syncRemigio]);

  useEffect(() => {
    const onOnline = () => checkConnection();
    const onOffline = () => setDbStatus('disconnected');
    // La PWA puede pasar días abierta: al volver a primer plano, traer los
    // cambios hechos desde otros dispositivos.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (useStore.getState().dbStatus !== 'connected') return void checkConnection();
      syncFromRemote();
      syncRemigio();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkConnection, syncFromRemote, syncRemigio, setDbStatus]);

  // Al cambiar de pestaña, el scroll vuelve arriba.
  useEffect(() => {
    document.getElementById('root')?.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentTab]);

  const tabContent = () => {
    switch (currentTab) {
      case 'library': return <Library />;
      case 'play': return <PlaySession />;
      case 'history': return <History />;
      case 'stats': return <Stats />;
      case 'players': return <Players />;
      default: return <Library />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <main className="app-main">
        <div className="mx-auto max-w-3xl">{tabContent()}</div>
      </main>
      <BottomNav />
      <RemigioModule />
    </div>
  );
}
