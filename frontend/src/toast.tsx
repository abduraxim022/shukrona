import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
}

let nextId = 1;
let toasts: ToastItem[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function push(kind: ToastKind, title: string, description?: string) {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, kind, title, description }];
  emit();
  const duration = kind === 'error' ? 5500 : 3500;
  setTimeout(() => dismissToast(id), duration);
}

export function dismissToast(id: number) {
  const before = toasts.length;
  toasts = toasts.filter((t) => t.id !== id);
  if (toasts.length !== before) emit();
}

export const toast = {
  success: (title: string, description?: string) => push('success', title, description),
  error: (title: string, description?: string) => push('error', title, description),
  info: (title: string, description?: string) => push('info', title, description),
};

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>(toasts);

  useEffect(() => {
    const sync = () => setList([...toasts]);
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  if (!list.length) return null;

  return (
    <div className="fixed top-16 inset-x-0 z-[70] pointer-events-none flex flex-col items-center gap-2 px-3">
      {list.map((t) => {
        const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertCircle : Info;
        const tone =
          t.kind === 'success'
            ? 'border-emerald-300 bg-white text-zinc-900 dark:border-emerald-800 dark:bg-zinc-900 dark:text-zinc-100'
            : t.kind === 'error'
            ? 'border-red-300 bg-white text-zinc-900 dark:border-red-800 dark:bg-zinc-900 dark:text-zinc-100'
            : 'border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100';
        const iconTone =
          t.kind === 'success'
            ? 'text-emerald-600 dark:text-emerald-400'
            : t.kind === 'error'
            ? 'text-red-600 dark:text-red-400'
            : 'text-zinc-600 dark:text-zinc-400';

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto w-full max-w-md rounded-xl border px-3.5 py-2.5 shadow-lg flex items-start gap-2.5 ${tone}`}
          >
            <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconTone}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold leading-snug">{t.title}</div>
              {t.description && (
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 break-words leading-snug">
                  {t.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer p-0.5"
              aria-label="Yopish"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
