import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Barcode, Camera, Factory, Folder, Hash, Pencil, RefreshCw, Search, Settings2, Sparkles, X } from 'lucide-react';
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
import CatalogManageModal from './CatalogManageModal';
import EditProductModal from './EditProductModal';

interface Props {
  meta: MetaData;
  onRefreshMeta: () => void;
}

type FilterMode = 'search' | 'low' | 'category' | 'supplier' | 'plu';

export default function WarehouseTab({ meta, onRefreshMeta }: Props) {
  const [mode, setMode] = useState<FilterMode>('search');
  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [selectedSup, setSelectedSup] = useState('');
  const [pluMin, setPluMin] = useState('');
  const [pluMax, setPluMax] = useState('');
  const [onlyPlu, setOnlyPlu] = useState(false);
  const [lowPreset, setLowPreset] = useState<'zero' | '3' | '5' | '10' | 'bito'>('3');
  const [manageOpen, setManageOpen] = useState<'categories' | 'suppliers' | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [scanForSearch, setScanForSearch] = useState(false);

  const [editing, setEditing] = useState<Product | null>(null);
  const searchSeqRef = useRef(0);
  const catStatus = useCatalogStatus();

  async function runSearch(qOverride?: string, forceRemote = false) {
    const q = (qOverride ?? query).trim();
    if (!q) {
      setItems([]);
      setMsg('');
      return;
    }
    if (!forceRemote && isCatalogReady()) {
      const bcHit = findCatalogBarcodeLocal(q);
      if (bcHit) {
        setItems([bcHit]);
        setMsg('');
        setLoading(false);
        return;
      }
      const local = searchCatalogLocal(q, 40);
      if (local.length > 0) {
        setItems(local);
        setMsg('');
        setLoading(false);
        return;
      }
    }
    const seq = ++searchSeqRef.current;
    setLoading(true);
    setMsg('');
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeqRef.current) return;
      if (res.items.length) mergeCatalogProducts(res.items);
      setItems(res.items);
      if (!res.items.length) setMsg(`"${q}" bo'yicha mahsulot topilmadi.`);
    } catch (e: any) {
      if (seq === searchSeqRef.current) setMsg(e.message);
    } finally {
      if (seq === searchSeqRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (mode !== 'search') return;
    const q = query.trim();
    if (!q) {
      searchSeqRef.current++;
      setItems([]);
      setMsg('');
      return;
    }
    if (isCatalogReady()) {
      const local = searchCatalogLocal(q, 40);
      if (local.length > 0) {
        searchSeqRef.current++;
        setItems(local);
        setMsg('');
        setLoading(false);
        return;
      }
      if (q.length < 2) {
        setItems([]);
        setMsg(`"${q}" bo'yicha mahsulot topilmadi.`);
        return;
      }
      const timer = setTimeout(() => {
        runSearch(q, true);
      }, 280);
      return () => clearTimeout(timer);
    }
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      runSearch(q);
    }, 220);
    return () => clearTimeout(timer);
  }, [query, mode, catStatus.version, catStatus.syncedAt]);

  useEffect(() => {
    if (mode !== 'low') return;
    if (!isCatalogReady()) {
      setItems([]);
      setMsg('Katalog yuklanishi kutilmoqda...');
      return;
    }
    const maxMap = { zero: 0, '3': 3, '5': 5, '10': 10, bito: 999999 } as const;
    const { items: hits } = getLowStockCatalogLocal({
      maxThreshold: maxMap[lowPreset],
      onlyBitoLimit: lowPreset === 'bito',
      limit: 120,
    });
    setItems(hits);
    setMsg(hits.length ? '' : 'Bu mezon bo\'yicha kam qolgan mahsulot topilmadi.');
  }, [mode, lowPreset, catStatus.version, catStatus.syncedAt]);

  useEffect(() => {
    if (mode === 'search' || mode === 'low' || !items.length || !isCatalogReady()) return;
    setItems((prev) => prev.map((it) => getCatalogProductLocal(it.id) || it));
  }, [catStatus.version, catStatus.syncedAt]);

  async function loadByCategory(cid: string) {
    setSelectedCat(cid);
    if (!cid) return;
    setLoading(true);
    setMsg('');
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/by-category?category_id=${encodeURIComponent(cid)}`);
      if (res.items.length) mergeCatalogProducts(res.items);
      setItems(res.items);
      if (!res.items.length) setMsg('Bu kategoriyada mahsulot topilmadi.');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadBySupplier(sid: string) {
    setSelectedSup(sid);
    if (!sid) return;
    setLoading(true);
    setMsg('');
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/by-supplier?supplier_id=${encodeURIComponent(sid)}`);
      if (res.items.length) mergeCatalogProducts(res.items);
      setItems(res.items);
      if (!res.items.length) setMsg('Bu taminotchida mahsulot topilmadi.');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadPlu(latest: boolean) {
    setLoading(true);
    setMsg('');
    try {
      const params = new URLSearchParams();
      if (latest) params.set('latest', 'true');
      else {
        if (pluMin.trim()) params.set('min_plu', pluMin.trim());
        if (pluMax.trim()) params.set('max_plu', pluMax.trim());
      }
      const res = await apiFetch<{ items: Product[] }>(`/api/products/plu?${params.toString()}`);
      if (res.items.length) mergeCatalogProducts(res.items);
      setItems(res.items);
      if (!res.items.length) setMsg('PLU kodlar topilmadi.');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function runCapitalize(
    endpoint: string,
    body: Record<string, unknown>,
    noun: string,
    afterDone?: () => Promise<void> | void
  ) {
    setLoading(true);
    try {
      const prev = await apiFetch<{ count: number; preview: { old: string; new: string }[] }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ ...body, dry_run: true }),
      });
      if (prev.count === 0) {
        toast.info("O'zgarish yo'q", `Barcha ${noun}larning bosh harfi allaqachon katta harfda.`);
        return;
      }
      const sample = prev.preview.slice(0, 6).map((x) => `${x.old} -> ${x.new}`).join('\n');
      if (!confirm(`${prev.count} ta ${noun}ning bosh harfi katta harfga o'zgartirilsinmi?\n\n${sample}`)) return;
      const done = await apiFetch<{ updated: number }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ ...body, dry_run: false }),
      });
      toast.success('Yangilandi', `${done.updated} ta ${noun} bosh harfi katta qilindi.`);
      await afterDone?.();
    } catch (e: any) {
      toast.error('Xato yuz berdi', e.message);
    } finally {
      setLoading(false);
    }
  }

  function capitalizeScope() {
    const body = {
      category_id: mode === 'category' && selectedCat ? selectedCat : null,
      supplier_id: mode === 'supplier' && selectedSup ? selectedSup : null,
    };
    return runCapitalize('/api/products/capitalize', body, 'mahsulot', () => {
      if (mode === 'category' && selectedCat) loadByCategory(selectedCat);
      else if (mode === 'supplier' && selectedSup) loadBySupplier(selectedSup);
      else if (query.trim()) runSearch();
    });
  }

  function capitalizeCategoriesScope() {
    return runCapitalize('/api/categories/capitalize', {}, 'kategoriya', async () => {
      onRefreshMeta();
      syncCatalog(true).catch(() => {});
      if (mode === 'category' && selectedCat) loadByCategory(selectedCat);
    });
  }

  const tabs: { id: FilterMode; label: string; icon: typeof Search }[] = [
    { id: 'search', label: 'Qidiruv', icon: Search },
    { id: 'low', label: 'Kam qolganlar', icon: AlertTriangle },
    { id: 'category', label: 'Kategoriyalar', icon: Folder },
    { id: 'supplier', label: 'Taminotchilar', icon: Factory },
    { id: 'plu', label: 'PLU', icon: Hash },
  ];

  const lowStats = isCatalogReady() ? getLowStockCatalogLocal({ maxThreshold: 5, limit: 1 }) : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Minimal segmented filter pills */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = mode === t.id;
            return (
              <Button
                key={t.id}
                variant={active ? 'default' : 'outline'}
                size="sm"
                onClick={() => setMode(t.id)}
                className="rounded-full shrink-0"
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </Button>
            );
          })}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setManageOpen(mode === 'supplier' ? 'suppliers' : 'categories')}
          className="shrink-0"
          title="Kategoriya va ta'minotchilarni tahrirlash"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Boshqarish</span>
        </Button>
      </div>

      {/* Controls */}
      <Card>
        <CardContent className="p-3">
          {mode === 'search' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Input
                    placeholder="Mahsulot nomi, shtrix-kod yoki PLU..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && runSearch(undefined, true)}
                    className={query ? 'pr-8' : ''}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setItems([]);
                        setMsg('');
                      }}
                      title="Tozalash"
                      aria-label="Qidiruvni tozalash"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button variant="outline" size="icon" onClick={() => setScanForSearch(true)} title="Shtrix-kod skaneri">
                  <Camera className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 px-0.5">
                <span>
                  {catStatus.syncing
                    ? `Katalog yuklanmoqda${catStatus.count ? ` (${fmt(catStatus.count)} ta)` : '...'}`
                    : catStatus.ready
                    ? `Tezkor kesh: ${fmt(catStatus.count)} ta mahsulot`
                    : 'Tezkor kesh kutilmoqda...'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onRefreshMeta();
                    syncCatalog(true);
                  }}
                  disabled={catStatus.syncing}
                  className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${catStatus.syncing ? 'animate-spin' : ''}`} />
                  <span>Yangilash</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'low' && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  { id: 'zero', label: `Tugagan (0)${lowStats ? ` • ${lowStats.zeroCount}` : ''}` },
                  { id: '3', label: '3 va kam' },
                  { id: '5', label: `5 va kam${lowStats ? ` • ${lowStats.low5Count}` : ''}` },
                  { id: '10', label: '10 va kam' },
                  { id: 'bito', label: `Bito limiti${lowStats ? ` • ${lowStats.bitoLimitCount}` : ''}` },
                ] as const).map((opt) => (
                  <Button
                    key={opt.id}
                    size="sm"
                    variant={lowPreset === opt.id ? 'default' : 'outline'}
                    onClick={() => setLowPreset(opt.id)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Eng kam qoldiqli {items.length} ta mahsulot ko'rsatilmoqda.
              </span>
            </div>
          )}

          {mode === 'category' && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchSelect
                value={selectedCat}
                onChange={loadByCategory}
                placeholder={`Kategoriyani tanlang (${meta.categories.length})`}
                searchPlaceholder="Kategoriya qidirish..."
                options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                className="flex-1 min-w-[200px]"
              />
              <Button
                variant={onlyPlu ? 'default' : 'outline'}
                size="sm"
                onClick={() => setOnlyPlu((v) => !v)}
              >
                <Hash className="h-3.5 w-3.5" />
                <span>Faqat PLU</span>
              </Button>
              <Button variant="outline" size="sm" onClick={capitalizeScope} disabled={loading}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Tovarlar bosh harfi</span>
              </Button>
              <Button variant="outline" size="sm" onClick={capitalizeCategoriesScope} disabled={loading}>
                <Folder className="h-3.5 w-3.5" />
                <span>Kategoriyalar bosh harfi</span>
              </Button>
            </div>
          )}

          {mode === 'supplier' && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchSelect
                value={selectedSup}
                onChange={loadBySupplier}
                placeholder={`Taminotchini tanlang (${meta.suppliers.length})`}
                searchPlaceholder="Taminotchi qidirish..."
                options={meta.suppliers.map((s) => ({ value: s.id, label: s.name }))}
                className="flex-1 min-w-[200px]"
              />
              <Button variant="outline" size="sm" onClick={capitalizeScope} disabled={loading}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Tovarlar bosh harfi</span>
              </Button>
            </div>
          )}

          {mode === 'plu' && (
            <div className="flex flex-wrap items-center gap-2">
              <Input placeholder="Dan (300)" value={pluMin} onChange={(e) => setPluMin(e.target.value)} className="w-24" />
              <Input placeholder="Gacha (400)" value={pluMax} onChange={(e) => setPluMax(e.target.value)} className="w-24" />
              <Button size="sm" onClick={() => loadPlu(false)} disabled={loading}>Ko'rish</Button>
              <Button variant="outline" size="sm" onClick={() => loadPlu(true)} disabled={loading}>Oxirgi PLU lar</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {loading && <Card><CardContent className="p-4 text-sm text-zinc-500 dark:text-zinc-400">Yuklanmoqda...</CardContent></Card>}
      {!loading && msg && <Card><CardContent className="p-4 text-sm text-zinc-500 dark:text-zinc-400">{msg}</CardContent></Card>}

      {/* Product cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {(mode === 'category' && onlyPlu ? items.filter((p) => Boolean(p.plu)) : items).map((p) => {
          const markup = p.cost > 0 && p.sell > 0 ? Math.round(((p.sell - p.cost) / p.cost) * 100) : 0;
          return (
            <Card key={p.id}>
              <CardContent className="p-3.5 flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">{p.name}</h3>
                    {p.sku && <span className="text-[11px] text-zinc-400 dark:text-zinc-500">SKU: {p.sku}</span>}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(p)} className="h-8 w-8 p-0">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {/* Stock, PLU, Barcode */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={p.stock > 0 ? 'success' : 'secondary'}
                    className={
                      p.stock <= 0
                        ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                        : p.stock <= (p.min_stock || 3)
                        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                        : ''
                    }
                  >
                    Qoldiq: {p.stock} {p.unit}
                    {p.stock <= 0 ? ' (Tugagan)' : p.stock <= (p.min_stock || 3) ? ' (Kam)' : ''}
                  </Badge>
                  {p.plu && (
                    <Badge variant="outline">
                      <Hash className="h-3 w-3" /> PLU: {p.plu}
                    </Badge>
                  )}
                  {p.barcode && (
                    <Badge variant="outline">
                      <Barcode className="h-3 w-3" /> {p.barcode}
                    </Badge>
                  )}
                </div>

                {p.breakdown && p.breakdown.includes(',') && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{p.breakdown}</p>
                )}

                {/* Prices */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                  <div>
                    <span className="text-zinc-400 dark:text-zinc-500 block">Kelish narxi</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {p.cost > 0 ? `${fmt(p.cost)} so'm` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 dark:text-zinc-500 block">Sotish narxi</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {p.sell > 0 ? `${fmt(p.sell)} so'm` : '—'}
                      {markup > 0 && <span className="text-emerald-600 dark:text-emerald-400 font-medium"> (+{markup}%)</span>}
                    </span>
                  </div>
                </div>

                {/* Category & Supplier */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <Folder className="h-3 w-3" />
                    {p.category_name}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Factory className="h-3 w-3" />
                    {p.supplier_names.length ? p.supplier_names.join(', ') : "Ko'rsatilmagan"}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <EditProductModal
        product={editing}
        meta={meta}
        onClose={() => setEditing(null)}
        onSaved={(updatedProd) => {
          setItems((prev) => prev.map((it) => (it.id === updatedProd.id ? updatedProd : it)));
          onRefreshMeta();
        }}
      />

      {manageOpen && (
        <CatalogManageModal
          meta={meta}
          initialTab={manageOpen}
          onClose={() => setManageOpen(null)}
          onRefreshMeta={onRefreshMeta}
        />
      )}

      {scanForSearch && (
        <BarcodeScannerModal
          onClose={() => setScanForSearch(false)}
          onDetected={(code) => {
            setQuery(code);
            setScanForSearch(false);
            runSearch(code);
          }}
        />
      )}
    </div>
  );
}
