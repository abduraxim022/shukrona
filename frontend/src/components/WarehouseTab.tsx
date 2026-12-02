import { useEffect, useRef, useState } from 'react';
import { Barcode, Camera, Factory, Folder, Hash, Pencil, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
import {
  findCatalogBarcodeLocal,
  getCatalogProductLocal,
  isCatalogReady,
  mergeCatalogProducts,
  patchCatalogProduct,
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
  onRefreshMeta: () => void;
}

type FilterMode = 'search' | 'category' | 'supplier' | 'plu';

export default function WarehouseTab({ meta, onRefreshMeta }: Props) {
  const [mode, setMode] = useState<FilterMode>('search');
  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [selectedSup, setSelectedSup] = useState('');
  const [pluMin, setPluMin] = useState('');
  const [pluMax, setPluMax] = useState('');
  const [onlyPlu, setOnlyPlu] = useState(false);
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [scanFor, setScanFor] = useState<'search' | 'edit' | null>(null);

  const [editing, setEditing] = useState<Product | null>(null);
  const [edName, setEdName] = useState('');
  const [edPlu, setEdPlu] = useState('');
  const [edBarcode, setEdBarcode] = useState('');
  const [edCat, setEdCat] = useState('');
  const [edCost, setEdCost] = useState('');
  const [edSell, setEdSell] = useState('');
  const [saving, setSaving] = useState(false);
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
    if (mode === 'search' || !items.length || !isCatalogReady()) return;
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

  function openEdit(p: Product) {
    setEditing(p);
    setEdName(p.name);
    setEdPlu(p.plu);
    setEdBarcode(p.barcode);
    setEdCat(p.category_id);
    setEdCost(p.cost > 0 ? String(p.cost) : '');
    setEdSell(p.sell > 0 ? String(p.sell) : '');
    if (p.cost === 0 || !p.supplier_names.length) {
      const pid = p.id;
      apiFetch<{ item: Product | null }>(`/api/products/by-id?id=${encodeURIComponent(pid)}`)
        .then((res) => {
          const fresh = res.item;
          if (!fresh) return;
          patchCatalogProduct(fresh);
          setItems((prev) => prev.map((it) => (it.id === pid ? fresh : it)));
          setEditing((cur) => (cur && cur.id === pid ? fresh : cur));
          setEdCost((curVal) => (!curVal && fresh.cost > 0 ? String(fresh.cost) : curVal));
          setEdSell((curVal) => (!curVal && fresh.sell > 0 ? String(fresh.sell) : curVal));
        })
        .catch(() => {});
    }
  }

  async function saveEdit() {
    if (!editing) return;
    setSaving(true);
    const origCostStr = editing.cost > 0 ? String(editing.cost) : '';
    const origSellStr = editing.sell > 0 ? String(editing.sell) : '';
    const costChanged = edCost.trim() !== origCostStr;
    const sellChanged = edSell.trim() !== origSellStr;
    try {
      const res = await apiFetch<{
        ok: boolean;
        plu_saved: boolean;
        cost?: number;
        sell?: number;
        updated_products?: Product[];
        catalog_version?: string;
      }>('/api/products/update', {
        method: 'POST',
        body: JSON.stringify({
          product_id: editing.id,
          new_name: edName.trim(),
          new_plu: edPlu.trim() !== editing.plu ? edPlu.trim() : null,
          new_barcode: edBarcode.trim(),
          new_category_id: edCat || null,
          new_cost: costChanged ? (edCost.trim() === '' ? 0 : (parseFloat(edCost) || 0)) : null,
          new_sell: sellChanged ? (edSell.trim() === '' ? 0 : (parseFloat(edSell) || 0)) : null,
        }),
      });
      const updatedProd: Product = res.updated_products?.[0] || {
        ...editing,
        name: edName.trim(),
        plu: res.plu_saved ? edPlu.trim() : editing.plu,
        barcode: edBarcode.trim(),
        barcodes: edBarcode.trim() ? [edBarcode.trim()] : [],
        category_id: edCat,
        category_name: meta.categories.find((c) => c.id === edCat)?.name || editing.category_name,
        cost: costChanged ? (res.cost ?? (parseFloat(edCost) || 0)) : editing.cost,
        sell: sellChanged ? (res.sell ?? (parseFloat(edSell) || 0)) : editing.sell,
      };
      setItems((prev) => prev.map((it) => (it.id === editing.id ? updatedProd : it)));
      patchCatalogProduct(updatedProd, res.catalog_version);
      if (!res.plu_saved) {
        toast.info("Saqlandi (PLU dan tashqari)", "Bito API mavjud mahsulot PLU sini yangilashga ruxsat bermadi.");
      } else {
        toast.success('Saqlandi', updatedProd.name);
      }
      setEditing(null);
      onRefreshMeta();
      syncCatalog(false);
    } catch (e: any) {
      toast.error('Saqlashda xato', e.message);
    } finally {
      setSaving(false);
    }
  }

  async function capitalizeScope() {
    setLoading(true);
    try {
      const body = {
        category_id: mode === 'category' && selectedCat ? selectedCat : null,
        supplier_id: mode === 'supplier' && selectedSup ? selectedSup : null,
        dry_run: true,
      };
      const prev = await apiFetch<{ count: number; preview: { old: string; new: string }[] }>('/api/products/capitalize', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (prev.count === 0) {
        toast.info("O'zgarish yo'q", 'Barcha mahsulotlarning bosh harfi allaqachon katta harfda.');
        return;
      }
      const sample = prev.preview.slice(0, 5).map((x) => `${x.old} -> ${x.new}`).join('\n');
      if (!confirm(`${prev.count} ta mahsulotning bosh harfi katta harfga o'zgartirilsinmi?\n\n${sample}`)) return;
      const done = await apiFetch<{ updated: number }>('/api/products/capitalize', {
        method: 'POST',
        body: JSON.stringify({ ...body, dry_run: false }),
      });
      toast.success('Yangilandi', `${done.updated} ta mahsulot bosh harfi katta qilindi.`);
      if (mode === 'category' && selectedCat) loadByCategory(selectedCat);
      else if (mode === 'supplier' && selectedSup) loadBySupplier(selectedSup);
      else if (query.trim()) runSearch();
    } catch (e: any) {
      toast.error('Xato yuz berdi', e.message);
    } finally {
      setLoading(false);
    }
  }

  const tabs: { id: FilterMode; label: string; icon: typeof Search }[] = [
    { id: 'search', label: 'Qidiruv', icon: Search },
    { id: 'category', label: 'Kategoriyalar', icon: Folder },
    { id: 'supplier', label: 'Taminotchilar', icon: Factory },
    { id: 'plu', label: 'PLU', icon: Hash },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* Minimal segmented filter pills */}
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
              className="rounded-full"
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </Button>
          );
        })}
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
                <Button variant="outline" size="icon" onClick={() => setScanFor('search')} title="Shtrix-kod skaneri">
                  <Camera className="h-4 w-4" />
                </Button>
                <Button size="icon" onClick={() => runSearch(undefined, true)} disabled={loading}>
                  <Search className="h-4 w-4" />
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
                  onClick={() => syncCatalog(true)}
                  disabled={catStatus.syncing}
                  className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${catStatus.syncing ? 'animate-spin' : ''}`} />
                  <span>Yangilash</span>
                </button>
              </div>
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
                <span>Bosh harfni katta qilish</span>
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
                <span>Bosh harfni katta qilish</span>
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
                  <Button variant="ghost" size="sm" onClick={() => openEdit(p)} className="h-8 w-8 p-0">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {/* Stock, PLU, Barcode */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={p.stock > 0 ? 'success' : 'secondary'}>
                    Qoldiq: {p.stock} {p.unit}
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

      {/* Edit Dialog */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setEditing(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Mahsulotni tahrirlash</span>
              <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Nomi</label>
              <Input
                value={edName}
                onChange={(e) => {
                  const v = e.target.value;
                  setEdName(v ? v[0].toUpperCase() + v.slice(1) : '');
                }}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">PLU kodi</label>
              <Input value={edPlu} onChange={(e) => setEdPlu(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Shtrix-kod</label>
              <div className="flex gap-2">
                <Input value={edBarcode} onChange={(e) => setEdBarcode(e.target.value)} />
                <Button variant="outline" size="icon" onClick={() => setScanFor('edit')}>
                  <Camera className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kategoriya</label>
              <SearchSelect
                value={edCat}
                onChange={setEdCat}
                emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                searchPlaceholder="Kategoriya qidirish..."
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kelish narxi (so'm)</label>
                <Input
                  type="number"
                  placeholder="0"
                  value={edCost}
                  onChange={(e) => setEdCost(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Sotish narxi (so'm)</label>
                <Input
                  type="number"
                  placeholder="0"
                  value={edSell}
                  onChange={(e) => setEdSell(e.target.value)}
                />
              </div>
            </div>
            {(parseFloat(edCost) || 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[10, 15, 20, 25, 30].map((pct) => {
                  const v = Math.round(((parseFloat(edCost) || 0) * (1 + pct / 100)) / 100) * 100;
                  return (
                    <Button key={pct} type="button" variant="outline" size="sm" onClick={() => setEdSell(String(v))}>
                      +{pct}% ({fmt(v)})
                    </Button>
                  );
                })}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditing(null)}>Bekor qilish</Button>
              <Button onClick={saveEdit} disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</Button>
            </div>
          </div>
        </div>
      )}

      {scanFor && (
        <BarcodeScannerModal
          onClose={() => setScanFor(null)}
          onDetected={(code) => {
            if (scanFor === 'search') {
              setQuery(code);
              setScanFor(null);
              runSearch(code);
            } else {
              setEdBarcode(code);
              setScanFor(null);
            }
          }}
        />
      )}
    </div>
  );
}
