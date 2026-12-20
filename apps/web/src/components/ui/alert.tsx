import { AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

export function Alert({
  variant = 'info',
  title,
  children,
  className,
}: {
  variant?: 'info' | 'warning' | 'danger';
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-charcoal-700 bg-charcoal-900 text-zinc-200',
    warning: 'border-amber-500/40 bg-amber-500/10 text-amber-100',
    danger: 'border-red-500/40 bg-red-500/10 text-red-100',
  };
  const Icon = variant === 'danger' ? ShieldAlert : variant === 'warning' ? AlertTriangle : Info;

  return (
    <div
      role="alert"
      className={cn('flex items-start gap-3 rounded-xl border p-4 text-sm', styles[variant], className)}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className="text-zinc-300">{children}</div>
      </div>
    </div>
  );
}

