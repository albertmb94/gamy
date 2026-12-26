import type { ReactNode } from 'react';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-secondary px-6 py-10 text-center">
      <p className="heading">{title}</p>
      {children && <div className="mt-2 text-base text-muted-foreground">{children}</div>}
    </div>
  );
}
