import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isKgUnitLabel(unitLabel?: string | null): boolean {
  const v = String(unitLabel || '').trim().toLowerCase();
  return v === 'kg' || v === 'kilogram' || v === 'кг';
}

export function isKgUnitObj(unit?: { name?: string; short_name?: string } | null): boolean {
  return Boolean(unit && (isKgUnitLabel(unit.name) || isKgUnitLabel(unit.short_name)));
}

export function suggestionChipClass(active: boolean): string {
  return `rounded-md px-2.5 py-1 text-[11px] font-medium leading-tight border cursor-pointer transition-colors ${
    active
      ? 'bg-zinc-900 text-white border-zinc-900 shadow-xs dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
      : 'bg-white dark:bg-zinc-900/90 text-zinc-700 dark:text-zinc-200 border-zinc-200/90 dark:border-zinc-700/90 hover:bg-zinc-100 dark:hover:bg-zinc-800'
  }`;
}
