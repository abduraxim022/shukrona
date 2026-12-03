import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { apiFetch } from '../api';
import {
  findCatalogPluLocal,
  getFreePlusLocal,
  isCatalogReady,
  syncCatalog,
  useCatalogStatus,
} from '../catalog';
import { suggestionChipClass } from '../lib/utils';
import { Input } from './ui/input';

interface Props {
  value: string;
  onChange: (val: string) => void;
  extraUsed?: string[];
  excludeProductId?: string;
  label?: string;
  className?: string;
}

export default function PluField({
  value,
  onChange,
  extraUsed = [],
  excludeProductId = '',
  label = 'PLU kodi (tarozi)',
  className = '',
}: Props) {
  const catStatus = useCatalogStatus();
  const [serverFree, setServerFree] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);

  const extraKey = extraUsed.map((x) => String(x || '').trim()).filter(Boolean).join(',');
  const extraSet = useMemo(
    () => new Set(extraKey.split(',').filter((s) => /^\d+$/.test(s))),
    [extraKey]
  );

  async function fetchFree(force = false) {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '5' });
      if (extraKey) qs.set('exclude', extraKey);
      if (force) qs.set('force', '1');
      const res = await apiFetch<{ free: number[] }>(`/api/products/free-plus?${qs.toString()}`);
      setServerFree((res.free || []).map((n) => String(n)));
      if (force) syncCatalog(true).catch(() => {});
    } catch {
      // Fall back to local catalog computation if offline/transient error
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ limit: '5' });
    if (extraKey) qs.set('exclude', extraKey);
    apiFetch<{ free: number[] }>(`/api/products/free-plus?${qs.toString()}`)
      .then((res) => {
        if (!cancelled) setServerFree((res.free || []).map((n) => String(n)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [extraKey, catStatus.version]);

  const localFree = useMemo(
    () => (isCatalogReady() ? getFreePlusLocal(5, extraUsed, excludeProductId) : []),
    [catStatus.version, catStatus.syncedAt, extraKey, excludeProductId]
  );

  const suggestions = useMemo(() => {
    const base = serverFree !== null ? serverFree : localFree;
    const cleaned = base.filter((n) => !extraSet.has(n) && !findCatalogPluLocal(n, excludeProductId));
    if (cleaned.length >= 5 || !localFree.length) return cleaned.slice(0, 5);
    const out = [...cleaned];
    for (const cand of localFree) {
      if (!out.includes(cand) && !extraSet.has(cand)) out.push(cand);
      if (out.length >= 5) break;
    }
    return out;
  }, [serverFree, localFree, extraSet, excludeProductId]);

  const takenProduct = useMemo(
    () => findCatalogPluLocal(value, excludeProductId),
    [value, excludeProductId, catStatus.version, catStatus.syncedAt]
  );

  return (
    <div className={className}>
      <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">{label}</label>
      <Input
        inputMode="numeric"
        placeholder={suggestions[0] || 'Masalan: 318'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {(suggestions.length > 0 || loading) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            <Sparkles className="h-3 w-3" /> Bo'sh PLU:
          </span>
          {suggestions.map((num) => {
            const active = value.trim() === num;
            return (
              <button
                key={num}
                type="button"
                onClick={() => onChange(active ? '' : num)}
                className={suggestionChipClass(active)}
              >
                {num}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => fetchFree(true)}
            disabled={loading}
            title="Bo'sh PLU larni yangilash"
            className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer ml-0.5 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      )}
      {takenProduct && (
        <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
          Diqqat: PLU {value.trim()} hozir «{takenProduct.name}» da band.
        </p>
      )}
    </div>
  );
}
