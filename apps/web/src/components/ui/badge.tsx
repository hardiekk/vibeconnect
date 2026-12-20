import * as React from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  className,
  variant = 'neutral',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'neutral' | 'accent' | 'warning' | 'danger';
}) {
  const styles = {
    neutral: 'border-charcoal-700 bg-charcoal-800 text-zinc-300',
    accent: 'border-accent/30 bg-accent-soft text-teal-300',
    warning: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    danger: 'border-red-500/30 bg-red-500/10 text-red-300',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        styles[variant],
        className
      )}
      {...props}
    />
  );
}

