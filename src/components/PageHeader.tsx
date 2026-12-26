import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { SyncStatus } from './SyncStatus';

export function PageHeader({
  title,
  subtitle,
  action,
  onBack,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  onBack?: () => void;
}) {
  return (
    <header className="flex items-start justify-between gap-3">
      {onBack && (
        <button onClick={onBack} aria-label="Volver" className="icon-btn">
          <ArrowLeft className="h-5 w-5" strokeWidth={2.4} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className={onBack ? 'text-[1.75rem] font-extrabold leading-[1.1] tracking-[-0.035em] pt-1' : 'title'}>{title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-base text-muted-foreground">
          {subtitle && <span>{subtitle}</span>}
          {!onBack && <SyncStatus />}
        </div>
      </div>
      {action}
    </header>
  );
}
