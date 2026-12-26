import type { ReactNode } from 'react';
import { Bird, Flame } from 'lucide-react';

export const ACHIEVEMENTS: Record<string, { name: string; icon: ReactNode; description: string }> = {
  racha_3: { name: 'Racha de 3', icon: <Flame className="h-6 w-6" />, description: 'Ganar 3 partidas consecutivas' },
  club_100: { name: 'Club de los 100', icon: <span className="text-base font-extrabold tracking-tight">100</span>, description: 'Superar 100 puntos en una partida' },
  pacificador: { name: 'El Pacificador', icon: <Bird className="h-6 w-6" />, description: 'Ganar 7 Wonders con 0 en militar' },
};
