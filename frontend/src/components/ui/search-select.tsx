import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface SelectOption {
  value: string;
  label: string;
}

interface SearchSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyOption?: SelectOption;
  placement?: 'auto' | 'top' | 'bottom';
  className?: string;
}

export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = 'Tanlang...',
  searchPlaceholder = 'Qidirish...',
  emptyOption,
  placement = 'auto',
  className,
}: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(placement === 'top');
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function computeDir() {
      if (placement === 'top') { setOpenUp(true); return; }
      if (placement === 'bottom') { setOpenUp(false); return; }
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vh = window.visualViewport?.height || window.innerHeight;
      setOpenUp(vh - rect.bottom < 220 && rect.top > vh - rect.bottom);
    }
    if (open) {
      computeDir();
      window.visualViewport?.addEventListener('resize', computeDir);
    }
    return () => window.visualViewport?.removeEventListener('resize', computeDir);
  }, [open, placement]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const allOptions = emptyOption ? [emptyOption, ...options] : options;
  const selected = allOptions.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? allOptions.filter((o) => o.label.toLowerCase().includes(q))
    : allOptions;

  return (
    <div ref={wrapRef} className={cn('relative w-full', className)}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-left text-sm text-zinc-900 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
      </button>

      {open && (
        <div
          className={cn(
            'absolute z-50 w-full rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-900',
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          )}
        >
          <div className="flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 px-2 pb-1.5 mb-1">
            <Search className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              autoFocus
              className="h-8 w-full bg-transparent text-base md:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col gap-0.5 max-h-[126px] overflow-y-auto overscroll-contain">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-zinc-400">Topilmadi</div>
            ) : (
              filtered.map((opt) => {
                const isSel = opt.value === value;
                return (
                  <button
                    key={opt.value || '__empty__'}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={cn(
                      'flex w-full shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer',
                      isSel
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSel && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
