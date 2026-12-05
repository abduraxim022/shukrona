import { useEffect, useMemo, useState } from 'react';
import { Camera, Check, ClipboardCheck, Loader2, PackageMinus, PackagePlus, Search, Trash2, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
import {
  findCatalogBarcodeLocal,
  getCatalogProductLocal,
  getLowStockCatalogLocal,
  isCatalogReady,
  mergeCatalogProducts,
  searchCatalogLocal,
  syncCatalog,
  useCatalogStatus,
} from '../catalog';
import { toast } from '../toast';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Input } from './ui/input';
import { SearchSelect } from './ui/search-select';
import BarcodeScannerModal from './BarcodeScannerModal';

interface Props {
  meta: MetaData;
}

interface CountRow {
  product_id: string;
  name: string;
  unit: string;
  sys_stock: number;
  counted: string;
  cost: number;
  sell: number;
}

const DRAFT_KEY = 'shukrona_inventory_draft_v1';

export default function InventoryTab({ meta }: Props) {
  const catStatus = useCatalogStatus();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [catLoadId, setCatLoadId] = useState('');
  const [note, setNote] = useState('');

  const [rows, setRows] = useState<CountRow[]>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(rows));
    } catch {}
  }, [rows]);

  useEffect(() => {
    if (!isCatalogReady()) return;
    setRows((prev) =>
      prev.map((r) => {
        const fresh = getCatalogProductLocal(r.product_id);
        return fresh ? { ...r, sys_stock: fresh.stock, cost: fresh.cost || r.cost, sell: fresh.sell || r.sell } : r;
      })
    );
  }, [catStatus.version, catStatus.syncedAt]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setMatches([]);
      return;
    }
    if (isCatalogReady()) {
      const bc = findCatalogBarcodeLocal(q);
      if (bc) {
        setMatches([bc]);
        return;
      }
      const local = searchCatalogLocal(q, 15);
      if (local.length > 0) {
        setMatches(local);
        return;
      }
      if (q.length < 2) {
        setMatches([]);
        return;
      }
    }
    if (q.length < 2) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
        if (res.items.length) mergeCatalogProducts(res.items);
        setMatches(res.items);
      } catch {
        setMatches([]);
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [query, catStatus.ready]);

  function addProductRow(p: Product) {
    setRows((prev) => {
      if (prev.some((r) => r.product_id === p.id)) {
        toast.info('Allaqachon ro\'yxatda', p.name);
        return prev;
      }
      return [
        {
          product_id: p.id,
          name: p.name,
          unit: p.unit,
          sys_stock: p.stock,
          counted: String(p.stock),
          cost: p.cost,
          sell: p.sell,
        },
        ...prev,
      ];
    });
    setQuery('');
    setMatches([]);
  }

  async function handleBarcodeDetected(code: string) {
    setScanning(false);
    const local = findCatalogBarcodeLocal(code);
    if (local) {
      addProductRow(local);
      return;
    }
    try {
      const res = await apiFetch<{ item: Product | null }>(`/api/products/by-barcode?code=${encodeURIComponent(code)}`);
      if (res.item) {
        mergeCatalogProducts([res.item]);
        addProductRow(res.item);
      } else {
        toast.error('Topilmadi', `Shtrix-kod: ${code}`);
      }
    } catch (e: any) {
      toast.error('Xato', e.message);
    }
  }

  async function loadByCategory(cid: string) {
    setCatLoadId(cid);
    if (!cid) return;
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/by-category?category_id=${encodeURIComponent(cid)}`);
      if (!res.items.length) {
        toast.info('Bo\'sh', 'Bu kategoriyada mahsulot topilmadi.');
        return;
      }
      mergeCatalogProducts(res.items);
      let added = 0;
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.product_id));
        const next = [...prev];
        for (const p of res.items) {
          if (!seen.has(p.id)) {
            added++;
            next.push({
              product_id: p.id,
              name: p.name,
              unit: p.unit,
              sys_stock: p.stock,
              counted: String(p.stock),
              cost: p.cost,
              sell: p.sell,
            });
          }
        }
        return next;
      });
      toast.success('Yuklandi', `${added} ta mahsulot ro'yxatga qo'shildi.`);
    } catch (e: any) {
      toast.error('Xato', e.message);
    }
  }

  function loadLowStockToCount() {
    const { items } = getLowStockCatalogLocal({ maxThreshold: 3, limit: 40 });
    if (!items.length) {
      toast.info('Topilmadi', 'Kam qolgan mahsulotlar topilmadi.');
      return;
    }
    let added = 0;
    setRows((prev) => {
      const seen = new Set(prev.map((r) => r.product_id));
      const next = [...prev];
      for (const p of items) {
        if (!seen.has(p.id)) {
          added++;
          next.push({
            product_id: p.id,
            name: p.name,
            unit: p.unit,
            sys_stock: p.stock,
            counted: String(p.stock),
            cost: p.cost,
            sell: p.sell,
          });
        }
      }
      return next;
    });
    toast.success('Yuklandi', `${added} ta kam qolgan mahsulot qo'shildi.`);
  }

  const summary = useMemo(() => {
    let changed = 0;
    let shortageSum = 0;
    let surplusSum = 0;
    for (const r of rows) {
      const val = parseFloat(r.counted);
      if (!Number.isFinite(val)) continue;
      const diff = Math.round((val - r.sys_stock) * 1000) / 1000;
      if (Math.abs(diff) >= 0.0001) {
        changed++;
        if (diff < 0) shortageSum += Math.abs(diff) * (r.cost || r.sell || 0);
        else surplusSum += diff * (r.cost || r.sell || 0);
      }
    }
    return { changed, shortageSum: Math.round(shortageSum), surplusSum: Math.round(surplusSum) };
  }, [rows]);

  async function saveReconciliation() {
    if (!rows.length || saving) return;
    const valid = rows
      .map((r) => ({ ...r, num: parseFloat(r.counted) }))
      .filter((r) => Number.isFinite(r.num) && r.num >= 0);
    if (!valid.length) {
      toast.error('Xato', "Kamida bitta to'g'ri haqiqiy qoldiq kiriting.");
      return;
    }
    if (summary.changed === 0) {
      toast.info("O'zgarish yo'q", 'Barcha mahsulotlar qoldig\'i tizim bilan bir xil.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{
        adjusted_count: number;
        shortage_count: number;
        surplus_count: number;
        unchanged_count: number;
        updated_products?: Product[];
        catalog_version?: string;
      }>('/api/inventory/reconcile', {
        method: 'POST',
        body: JSON.stringify({
          items: valid.map((r) => ({
            product_id: r.product_id,
            counted: r.num,
            cost: r.cost,
            sell: r.sell,
          })),
          note: note.trim(),
        }),
      });
      if (res.updated_products?.length) mergeCatalogProducts(res.updated_products, res.catalog_version);
      syncCatalog(false);
      toast.success(
        'Invertizatsiya saqlandi',
        `${res.adjusted_count} ta mahsulot yangilandi (Kamomad: ${res.shortage_count}, Ortiqcha: ${res.surplus_count})`
      );
      setRows([]);
      setNote('');
    } catch (e: any) {
      toast.error('Saqlashda xato', e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardContent className="p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ClipboardCheck className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
              <span>Inventarizatsiya (Qoldiq tekshiruvi)</span>
            </div>
            {rows.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setRows([])}>
                Tozalash
              </Button>
            )}
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Input
                placeholder="Shtrix-kod skanerlang yoki nom yozing..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={query ? 'pr-8' : ''}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => { setQuery(''); setMatches([]); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button variant="outline" size="icon" onClick={() => setScanning(true)} title="Skaner">
              <Camera className="h-4 w-4" />
            </Button>
          </div>

          {searching && <span className="text-xs text-zinc-400">Qidirilmoqda...</span>}
          {matches.length > 0 && (
            <div className="flex flex-col gap-1 max-h-44 overflow-y-auto border border-zinc-200 dark:border-zinc-800 rounded-lg p-1 bg-zinc-50 dark:bg-zinc-950">
              {matches.slice(0, 8).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => addProductRow(m)}
                  className="text-left rounded-md px-2.5 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer flex items-center justify-between gap-2"
                >
                  <span className="font-medium truncate">{m.name}</span>
                  <span className="text-zinc-500 shrink-0">{m.stock} {m.unit}</span>
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
            <SearchSelect
              value={catLoadId}
              onChange={loadByCategory}
              emptyOption={{ value: '', label: 'Kategoriya bo\'yicha yuklash...' }}
              options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
              searchPlaceholder="Kategoriya tanlang..."
            />
            <Button variant="outline" size="sm" className="h-9" onClick={loadLowStockToCount}>
              <Search className="h-3.5 w-3.5" />
              <span>Kam qolganlarni yuklash (&lt;=3)</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <>
          <div className="flex flex-col gap-2">
            {rows.map((r, idx) => {
              const num = parseFloat(r.counted);
              const validNum = Number.isFinite(num) && num >= 0;
              const diff = validNum ? Math.round((num - r.sys_stock) * 1000) / 1000 : 0;
              const diffMoney = Math.round(diff * (r.cost || r.sell || 0));
              return (
                <Card key={r.product_id}>
                  <CardContent className="p-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">{r.name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          Tizimda: <b>{r.sys_stock} {r.unit}</b>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 items-end">
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Haqiqiy qoldiq ({r.unit})
                        </label>
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={r.counted}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, counted: v } : it)));
                          }}
                        />
                      </div>
                      <div className="flex flex-col items-end justify-center pb-1">
                        {diff === 0 ? (
                          <Badge variant="outline">Farq: 0</Badge>
                        ) : diff < 0 ? (
                          <Badge variant="outline" className="border-red-200 text-red-700 bg-red-50 dark:bg-red-950/40 dark:text-red-300">
                            <PackageMinus className="h-3 w-3" /> {diff} {r.unit}
                          </Badge>
                        ) : (
                          <Badge variant="success">
                            <PackagePlus className="h-3 w-3" /> +{diff} {r.unit}
                          </Badge>
                        )}
                        {diff !== 0 && diffMoney !== 0 && (
                          <span className="text-[11px] text-zinc-500 mt-0.5">
                            {diffMoney > 0 ? '+' : ''}{fmt(diffMoney)} so'm
                          </span>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardContent className="p-3.5 flex flex-col gap-2.5">
              <Input
                placeholder="Izoh (ixtiyoriy, masalan: Oylik sanash)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  <span>Jami: <b>{rows.length}</b></span>
                  <span>O'zgaradi: <b>{summary.changed}</b></span>
                  {summary.shortageSum > 0 && (
                    <span className="text-red-600 dark:text-red-400">Kamomad: -{fmt(summary.shortageSum)} so'm</span>
                  )}
                  {summary.surplusSum > 0 && (
                    <span className="text-emerald-600 dark:text-emerald-400">Ortiqcha: +{fmt(summary.surplusSum)} so'm</span>
                  )}
                </div>
                <Button onClick={saveReconciliation} disabled={saving || summary.changed === 0}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>{saving ? 'Saqlanmoqda...' : `Bitoga saqlash (${summary.changed})`}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {scanning && (
        <BarcodeScannerModal onClose={() => setScanning(false)} onDetected={handleBarcodeDetected} />
      )}
    </div>
  );
}
