import * as React from 'react';
import { cn } from '../../lib/utils';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'success';
}

export function Badge({ className, variant = 'secondary', ...props }: BadgeProps) {
  const styles = {
    default: 'bg-zinc-900 text-zinc-50',
    secondary: 'bg-zinc-100 text-zinc-700 border border-zinc-200',
    outline: 'border border-zinc-200 text-zinc-600 bg-white',
    success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  }[variant];

  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium', styles, className)}
      {...props}
    />
  );
}
