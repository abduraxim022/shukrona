import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileImage,
  History,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { InvoiceCandidate, InvoiceItem, MetaData, Product, PurchaseDetail, PurchaseSummary } from '../api';
import {
  findCatalogBarcodeLocal,
  isCatalogReady,
  mergeCatalogProducts,
  searchCatalogLocal,
  syncCatalog,
} from '../catalog';
import { toast } from '../toast';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Input, Select } from './ui/input';
import { SearchSelect } from './ui/search-select';
import { suggestionChipClass } from '../lib/utils';
import BarcodeScannerModal from './BarcodeScannerModal';
import PackCalculator from './PackCalculator';
import PaymentMethodPicker from './PaymentMethodPicker';
import PluField from './PluField';

interface Props {
  meta: MetaData;
  onRefreshMeta?: () => Promise<void> | void;
}

export default function InvoiceTab({ meta, onRefreshMeta }: Props) {
  const [subTab, setSubTab] = useState<'upload' | 'history'>('upload');
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [suggestedSups, setSuggestedSups] = useState<{ id: string; name: string }[]>([]);
  const [supplierId, setSupplierId] = useState<string>('none');
  const [discount, setDiscount] = useState<string>('0');
  const [paymentMethodId, setPaymentMethodId] = useState<string>('none');
  const [cashboxId, setCashboxId] = useState<string>('');
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [supHint, setSupHint] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [resultOk, setResultOk] = useState(true);
  const [showNoSupConfirm, setShowNoSupConfirm] = useState(false);
  const [scanTarget, setScanTarget] = useState<{ idx: number; mode: 'barcode' | 'match' } | null>(null);
  const [matchOpenIdx, setMatchOpenIdx] = useState<number | null>(null);
  const [matchQ, setMatchQ] = useState('');
  const [matchResults, setMatchResults] = useState<Product[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);

  const [history, setHistory] = useState<PurchaseSummary[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('shukrona_purchase_history_v1') || '[]');
    } catch {
      return [];
    }
  });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetail, setExpandedDetail] = useState<Record<string, PurchaseDetail>>({});

  const matchSeqRef = useRef(0);
  const supCardRef = useRef<HTMLDivElement>(null);

  const allowedUnits = useMemo(() => {
    const filtered = meta.units.filter((u) => {
      const n = u.name.toLowerCase();
      const s = u.short_name.toLowerCase();
      return n === 'dona' || s === 'dona' || n === 'kg' || s === 'kg';
    });
    return filtered.length ? filtered : meta.units;
  }, [meta.units]);

  async function loadHistory(silent = false) {
    if (!silent) setHistoryLoading(true);
    try {
      const res = await apiFetch<{ items: PurchaseSummary[] }>('/api/purchases/history?limit=30');
      const list = res.items || [];
      setHistory(list);
      localStorage.setItem('shukrona_purchase_history_v1', JSON.stringify(list));
    } catch (e: any) {
      if (!silent) toast.error('Kirimlar tarixi yuklanmadi', e.message);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function togglePurchaseDetail(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (expandedDetail[id]) return;
    try {
      const res = await apiFetch<{ item: PurchaseDetail }>(`/api/purchases/${encodeURIComponent(id)}`);
      if (res.item) {
        setExpandedDetail((prev) => ({ ...prev, [id]: res.item }));
      }
    } catch (e: any) {
      toast.error("Tafsilotlar yuklanmadi", e.message);
    }
  }

  useEffect(() => {
    if (subTab === 'history') {
      loadHistory(history.length > 0);
    }
  }, [subTab]);

  async function runWarehouseSearch(q: string, forceRemote = false) {
    const clean = q.trim();
    if (!clean) {
      setMatchResults([]);
      return;
    }
    if (!forceRemote && isCatalogReady()) {
      const bcHit = findCatalogBarcodeLocal(clean);
      if (bcHit) {
        setMatchResults([bcHit]);
        setMatchLoading(false);
        return;
      }
      const local = searchCatalogLocal(clean, 20);
      if (local.length > 0) {
        setMatchResults(local);
        setMatchLoading(false);
        return;
      }
    }
    const seq = ++matchSeqRef.current;
    setMatchLoading(true);
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(clean)}`);
      if (seq === matchSeqRef.current) {
        if (res.items.length) mergeCatalogProducts(res.items);
        setMatchResults(res.items);
      }
    } catch {
      if (seq === matchSeqRef.current) setMatchResults([]);
    } finally {
      if (seq === matchSeqRef.current) setMatchLoading(false);
    }
  }

  useEffect(() => {
    if (matchOpenIdx === null) return;
    const clean = matchQ.trim();
    if (!clean) {
      setMatchResults([]);
      return;
    }
    if (isCatalogReady()) {
      const bcHit = findCatalogBarcodeLocal(clean);
      if (bcHit) {
        setMatchResults([bcHit]);
        setMatchLoading(false);
        return;
      }
      const local = searchCatalogLocal(clean, 20);
      if (local.length > 0) {
        setMatchResults(local);
        setMatchLoading(false);
        return;
      }
      if (clean.length < 2) {
        setMatchResults([]);
        return;
      }
      const t = setTimeout(() => { runWarehouseSearch(clean, true); }, 250);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      runWarehouseSearch(clean);
    }, 220);
    return () => clearTimeout(t);
  }, [matchQ, matchOpenIdx]);

  function openMatchSearch(idx: number) {
    if (matchOpenIdx === idx) {
      setMatchOpenIdx(null);
      return;
    }
    const initial = items[idx]?.ai_name || items[idx]?.original_name || items[idx]?.barcode || '';
    setMatchOpenIdx(idx);
    setMatchQ(initial);
    if (initial.trim()) runWarehouseSearch(initial);
  }

  function applyWarehouseMatch(idx: number, p: Product) {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const cand = {
          id: p.id,
          name: p.name,
          stock: p.stock,
          unit: p.unit,
          cost: p.cost,
          sell: p.sell,
          barcode: p.barcode,
        };
        const exists = it.candidates.some((c) => c.id === p.id);
        return {
          ...it,
          is_new: false,
          matched_id: p.id,
          matched_name: p.name,
          matched_stock: p.stock,
          barcode: it.barcode || p.barcode || '',
          purchase_price: it.purchase_price > 0 ? it.purchase_price : p.cost,
          selling_price: it.selling_price > 0 ? it.selling_price : p.sell,
          candidates: exists ? it.candidates : [cand, ...it.candidates],
        };
      })
    );
    setMatchOpenIdx(null);
    toast.success('Mahsulot biriktirildi', p.name);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAnalyzing(true);
    setResultMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{
        products: InvoiceItem[];
        suggested_suppliers: { id: string; name: string }[];
        supplier_hint: string;
      }>('/api/invoice/analyze', { method: 'POST', body: fd });
      const enrichedProducts = (res.products || []).map((it) => {
        if (!isCatalogReady()) return it;
        const pool: InvoiceCandidate[] = [...(it.candidates || [])];
        const seen = new Set(pool.map((c) => c.id));
        const localHits = searchCatalogLocal(it.ai_name || it.original_name || '', 8);
        for (const p of localHits) {
          if (!seen.has(p.id)) {
            seen.add(p.id);
            pool.push({
              id: p.id,
              name: p.name,
              stock: p.stock,
              unit: p.unit,
              cost: p.cost,
              sell: p.sell,
              barcode: p.barcode,
            });
          }
        }
        return { ...it, candidates: pool.slice(0, 10) };
      });
      setItems(enrichedProducts);
      setSuggestedSups(res.suggested_suppliers);
      setSupHint(res.supplier_hint || '');
      setSupplierId(res.suggested_suppliers.length ? res.suggested_suppliers[0].id : 'none');
      if (!enrichedProducts.length) {
        setResultOk(false);
        setResultMsg('Rasmdan mahsulot topilmadi.');
        toast.error('Rasmdan mahsulot topilmadi');
      } else {
        toast.success("Nakladnoy o'qildi", `${enrichedProducts.length} ta mahsulot va yaqin variantlar tayyor`);
      }
    } catch (err: any) {
      setResultOk(false);
      setResultMsg(err.message || 'Xato yuz berdi');
      toast.error('Tahlilda xato', err.message || 'Xato yuz berdi');
    } finally {
      setAnalyzing(false);
    }
  }

  function updateItem(idx: number, patch: Partial<InvoiceItem>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function requestSubmitInvoice() {
    const active = items.filter((i) => !i.skip);
    if (!active.length || submitting) return;
    if (!supplierId || supplierId === 'none') {
      setShowNoSupConfirm(true);
      return;
    }
    submitInvoice();
  }

  async function submitInvoice() {
    const activeEntries = items
      .map((item, origIdx) => ({ item, origIdx }))
      .filter(({ item }) => !item.skip);
    if (!activeEntries.length) return;
    setSubmitting(true);
    setResultMsg('');
    try {
      const res = await apiFetch<{
        new_ok: string[];
        new_fail: string[];
        failed_indices?: number[];
        created_products?: Record<string, string>;
        updated_products?: Product[];
        catalog_version?: string;
        payment_warning?: string;
        purchase_id: string;
        count: number;
      }>('/api/invoice/submit', {
        method: 'POST',
        body: JSON.stringify({
          items: activeEntries.map(({ item: it }) => ({
            is_new: it.is_new,
            skip: !!it.skip,
            matched_id: it.matched_id,
            ai_name: it.ai_name,
            barcode: it.barcode,
            plu: it.is_weight ? it.plu : '',
            quantity: it.quantity,
            unit_id: it.unit_id,
            is_weight: it.is_weight,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            category_id: it.category_id,
            expiration_date: it.expiration_date || '',
          })),
          supplier_id: supplierId === 'none' ? '' : supplierId,
          discount: parseFloat(discount) || 0,
          payment_method_id: paymentMethodId === 'none' ? '' : paymentMethodId,
          cashbox_id: cashboxId,
          paid_amount: parseFloat(paidAmount) || 0,
        }),
      });
      if (res.updated_products?.length) {
        mergeCatalogProducts(res.updated_products, res.catalog_version);
      }
      const createdMap = res.created_products || {};
      if (res.new_fail?.length) {
        const failedActiveSet = new Set(res.failed_indices || []);
        const failedOrigSet = new Set(
          activeEntries
            .filter((_, actIdx) => failedActiveSet.has(actIdx))
            .map((e) => e.origIdx)
        );
        const createdOrigMap = new Map<number, string>();
        activeEntries.forEach(({ origIdx }, actIdx) => {
          if (createdMap[String(actIdx)]) createdOrigMap.set(origIdx, createdMap[String(actIdx)]);
        });
        if (failedOrigSet.size > 0) {
          setItems((prev) =>
            prev
              .map((it, i) => (createdOrigMap.has(i) ? { ...it, is_new: false, matched_id: createdOrigMap.get(i)! } : it))
              .filter((_, i) => failedOrigSet.has(i))
          );
        }
        setResultOk(false);
        const errText = `Ayrim mahsulotlarda xato: ${res.new_fail.join('; ')}`;
        setResultMsg(errText);
        toast.error('Kiritishda xato', res.new_fail.join('; '));
      } else {
        setResultOk(true);
        const msg =
          `Muvaffaqiyatli kiritildi (${res.count} ta mahsulot).` +
          (res.new_ok.length ? `\nYangi yaratildi: ${res.new_ok.join(', ')}` : '');
        setResultMsg(msg);
        toast.success('Bito.uz ga kiritildi', `${res.count} ta mahsulot muvaffaqiyatli saqlandi`);
        if (res.payment_warning) {
          toast.info("To'lov eslatmasi", res.payment_warning);
        }
        setItems([]);
        setPaymentMethodId('none');
        setPaidAmount('');
      }
      syncCatalog(false);
    } catch (err: any) {
      const errData = err?.data || {};
      if (Array.isArray(errData.updated_products) && errData.updated_products.length) {
        mergeCatalogProducts(errData.updated_products, errData.catalog_version);
      }
      setResultOk(false);
      setResultMsg(err.message);
      toast.error('Bito.uz ga kiritishda xato', err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const totalSum = items.filter((i) => !i.skip).reduce((s, i) => s + i.quantity * i.purchase_price, 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <Button
          variant={subTab === 'upload' ? 'default' : 'outline'}
          size="sm"
          className="rounded-full"
          onClick={() => setSubTab('upload')}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Nakladnoy yuklash</span>
        </Button>
        <Button
          variant={subTab === 'history' ? 'default' : 'outline'}
          size="sm"
          className="rounded-full"
          onClick={() => setSubTab('history')}
        >
          <History className="h-3.5 w-3.5" />
          <span>Kirimlar tarixi</span>
        </Button>
      </div>

      {subTab === 'history' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Bito.uz ga yuklangan oxirgi {history.length} ta kirim
            </span>
            <Button variant="outline" size="sm" onClick={() => loadHistory(false)} disabled={historyLoading}>
              {historyLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>Yangilash</span>
            </Button>
          </div>

          {historyLoading && !history.length && (
            <Card>
              <CardContent className="p-6 flex items-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Kirimlar tarixi yuklanmoqda...</span>
              </CardContent>
            </Card>
          )}

          {!historyLoading && !history.length && (
            <Card>
              <CardContent className="p-6 text-center text-xs text-zinc-500">
                Hali kirimlar topilmadi.
              </CardContent>
            </Card>
          )}

          {history.map((h) => {
            const isOpen = expandedId === h.id;
            const det = expandedDetail[h.id];
            return (
              <Card key={h.id}>
                <CardContent className="p-3.5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => togglePurchaseDetail(h.id)}
                    className="w-full text-left flex items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {h.supplier_name}
                        </span>
                        {h.number && <Badge variant="outline">#{h.number}</Badge>}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {String(h.created_at || h.date).slice(0, 10)} • {h.total_amount} birlik
                        {h.responsible_name ? ` • ${h.responsible_name}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                          {fmt(h.total_to_pay || h.total_cost)} so&apos;m
                        </div>
                      </div>
                      {isOpen ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2 flex flex-col gap-1.5 text-xs">
                      {!det ? (
                        <div className="flex items-center gap-1.5 text-zinc-400 py-1">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Tovarlar yuklanmoqda...</span>
                        </div>
                      ) : det.items.length === 0 ? (
                        <span className="text-zinc-400">Tovarlar ro&apos;yxati bo&apos;sh.</span>
                      ) : (
                        det.items.map((pi, pIdx) => (
                          <div
                            key={`${pi.product_id}-${pIdx}`}
                            className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0 border-zinc-100 dark:border-zinc-800/60"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-zinc-800 dark:text-zinc-200 truncate">{pi.name}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                {pi.amount} {pi.unit} × {fmt(pi.cost)} so&apos;m
                              </div>
                            </div>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 shrink-0">
                              {fmt(pi.total_cost)} so&apos;m
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {subTab === 'upload' && (
        <>
          <Card>
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Nakladnoy yuklash</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  AI o&apos;qiydi va ombordagi yaqin mahsulotlarga moslaydi
                </p>
              </div>
              <label>
                <span className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 cursor-pointer">
                  <Upload className="h-4 w-4" />
                  <span>{analyzing ? 'Tahlil qilinmoqda...' : 'Rasm tanlash'}</span>
                </span>
                <input type="file" accept="image/*" hidden onChange={handleFile} disabled={analyzing} />
              </label>
            </CardContent>
          </Card>

      {resultMsg && (
        <Card className={resultOk ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-red-300 bg-red-50/50 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200'}>
          <CardContent className="p-3.5 text-sm whitespace-pre-line">{resultMsg}</CardContent>
        </Card>
      )}

      {items.length > 0 && (
        <>
          <Card>
            <CardContent className="p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div ref={supCardRef} className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-medium text-zinc-500 block">
                    Taminotchi {supHint ? `(Fakturada: ${supHint})` : ''}
                  </label>
                  {onRefreshMeta && (
                    <button
                      type="button"
                      onClick={() => {
                        onRefreshMeta();
                        toast.info('Taminotchilar yangilandi');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Yangilash</span>
                    </button>
                  )}
                </div>
                <SearchSelect
                  value={supplierId}
                  onChange={setSupplierId}
                  emptyOption={{ value: 'none', label: 'Taminotchisiz' }}
                  searchPlaceholder="Taminotchi qidirish..."
                  options={[
                    ...suggestedSups.map((s) => ({ value: s.id, label: `Tavsiya: ${s.name}` })),
                    ...meta.suppliers
                      .filter((s) => !suggestedSups.some((x) => x.id === s.id))
                      .map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 mb-1 block">Chegirma (so'm)</label>
                <Input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-2.5">
            {items.map((it, idx) => (
              <Card key={idx} className={it.skip ? 'opacity-50' : ''}>
                <CardContent className="p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Badge variant={it.is_new ? 'outline' : 'success'}>
                        {it.is_new ? 'Yangi mahsulot' : 'Omborda mavjud'}
                      </Badge>
                      <span className="text-xs text-zinc-400">#{idx + 1}</span>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => updateItem(idx, { skip: !it.skip })}>
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{it.skip ? 'Qaytarish' : 'Olib tashlash'}</span>
                    </Button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Ombordagi mos mahsulot</label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => openMatchSearch(idx)}
                      >
                        <Search className="h-3 w-3" />
                        <span>{matchOpenIdx === idx ? 'Yopish' : 'Ombordan qidirish'}</span>
                      </Button>
                    </div>
                    <Select
                      value={it.is_new ? '__new__' : it.matched_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__new__') {
                          updateItem(idx, { is_new: true, matched_id: '', matched_name: '' });
                        } else {
                          const c = it.candidates.find((x) => x.id === val);
                          updateItem(idx, {
                            is_new: false,
                            matched_id: val,
                            matched_name: c?.name || '',
                            matched_stock: c?.stock || 0,
                          });
                        }
                      }}
                    >
                      {it.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (qoldiq: {c.stock} {c.unit}{c.sell ? `, ${fmt(c.sell)} so'm` : ''})
                        </option>
                      ))}
                      <option value="__new__">Yangi mahsulot sifatida yaratish</option>
                    </Select>

                    {it.candidates.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 mr-0.5">
                          <Sparkles className="h-3 w-3" /> Yaqin tovarlar:
                        </span>
                        {it.candidates.slice(0, 4).map((c) => {
                          const active = !it.is_new && it.matched_id === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() =>
                                updateItem(idx, {
                                  is_new: false,
                                  matched_id: c.id,
                                  matched_name: c.name,
                                  matched_stock: c.stock,
                                  purchase_price: it.purchase_price > 0 ? it.purchase_price : (c.cost || 0),
                                  selling_price: it.selling_price > 0 ? it.selling_price : (c.sell || 0),
                                })
                              }
                              className={`${suggestionChipClass(active)} max-w-full truncate`}
                            >
                              {c.name} ({c.stock} {c.unit})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {matchOpenIdx === idx && (
                      <div className="mt-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2 flex flex-col gap-1.5">
                        <div className="flex gap-1.5">
                          <div className="relative flex-1 min-w-0">
                            <Input
                              placeholder="Ombordan aniq mahsulot nomi yoki shtrix-kod..."
                              value={matchQ}
                              onChange={(e) => setMatchQ(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && runWarehouseSearch(matchQ)}
                              className={matchQ ? 'pr-8' : ''}
                            />
                            {matchQ && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMatchQ('');
                                  setMatchResults([]);
                                }}
                                title="Tozalash"
                                aria-label="Qidiruvni tozalash"
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => setScanTarget({ idx, mode: 'match' })}
                            title="Shtrix-kod orqali topish"
                          >
                            <Camera className="h-4 w-4" />
                          </Button>
                        </div>
                        {matchLoading && <span className="text-xs text-zinc-400 px-1">Qidirilmoqda...</span>}
                        {!matchLoading && matchQ.trim() && !matchResults.length && (
                          <span className="text-xs text-zinc-500 dark:text-zinc-400 px-1">Mos mahsulot topilmadi.</span>
                        )}
                        {!matchLoading && matchResults.length > 0 && (
                          <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
                            {matchResults.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => applyWarehouseMatch(idx, p)}
                                className="text-left rounded-md px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{p.name}</div>
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {p.cost > 0 ? `Kelish: ${fmt(p.cost)}` : ''}{p.sell > 0 ? `${p.cost > 0 ? ' • ' : ''}Sotish: ${fmt(p.sell)}` : ''}
                                  </div>
                                </div>
                                <span className="text-zinc-500 dark:text-zinc-400 shrink-0">{p.stock} {p.unit}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="text-xs font-medium text-zinc-500 mb-1 block">Nomi</label>
                      <Input
                        value={it.ai_name}
                        onChange={(e) => {
                          const v = e.target.value;
                          updateItem(idx, { ai_name: v ? v[0].toUpperCase() + v.slice(1) : '' });
                        }}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-zinc-500 mb-1 block">Miqdor ({it.unit_label})</label>
                      <Input
                        type="number"
                        value={it.quantity}
                        onChange={(e) => updateItem(idx, { quantity: parseFloat(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-zinc-500 mb-1 block">Kelish narxi</label>
                      <Input
                        type="number"
                        placeholder="0"
                        value={it.purchase_price || ''}
                        onChange={(e) => updateItem(idx, { purchase_price: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-zinc-500 mb-1 block">Sotish narxi</label>
                      <Input
                        type="number"
                        placeholder="0"
                        value={it.selling_price || ''}
                        onChange={(e) => updateItem(idx, { selling_price: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                      />
                    </div>
                  </div>

                  <PackCalculator
                    initialPackPrice={it.purchase_price}
                    onApplyCost={(unitCost) => updateItem(idx, { purchase_price: unitCost })}
                    onApplyQty={(totalUnits) => updateItem(idx, { quantity: totalUnits })}
                  />

                  {it.quantity > 0 && it.purchase_price > 0 && (
                    <div className="flex items-center justify-between rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Jami ({it.quantity} × {fmt(it.purchase_price)}):
                      </span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {fmt(it.quantity * it.purchase_price)} so'm
                      </span>
                    </div>
                  )}

                  {it.purchase_price > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {[10, 15, 20, 25, 30].map((pct) => {
                        const v = Math.round((it.purchase_price * (1 + pct / 100)) / 100) * 100;
                        return (
                          <Button
                            key={pct}
                            variant="outline"
                            size="sm"
                            onClick={() => updateItem(idx, { selling_price: v })}
                          >
                            +{pct}% ({fmt(v)})
                          </Button>
                        );
                      })}
                    </div>
                  )}

                  {it.is_new && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Birlik (dona / kg)</label>
                        <div className="grid grid-cols-2 gap-1.5 h-10">
                          {allowedUnits.map((u) => {
                            const active = it.unit_id === u.id;
                            const isKg = u.name.toLowerCase() === 'kg';
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() =>
                                  updateItem(idx, {
                                    unit_id: u.id,
                                    unit_label: u.short_name || u.name,
                                    is_weight: isKg,
                                    ...(isKg ? {} : { plu: '' }),
                                  })
                                }
                                className={`rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                    : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                                }`}
                              >
                                {u.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kategoriya</label>
                        <SearchSelect
                          value={it.category_id}
                          onChange={(val) => updateItem(idx, { category_id: val })}
                          emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                          options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                          searchPlaceholder="Kategoriya qidirish..."
                        />
                      </div>
                      <div className={it.is_weight ? '' : 'sm:col-span-2'}>
                        <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Shtrix-kod</label>
                        <div className="flex gap-2">
                          <Input
                            placeholder="Shtrix-kod..."
                            value={it.barcode}
                            onChange={(e) => updateItem(idx, { barcode: e.target.value })}
                          />
                          <Button variant="outline" size="icon" onClick={() => setScanTarget({ idx, mode: 'barcode' })}>
                            <Camera className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      {it.is_weight && (
                        <PluField
                          value={it.plu}
                          onChange={(val) => updateItem(idx, { plu: val })}
                          extraUsed={items
                            .filter((x, j) => j !== idx && x.is_new && x.is_weight)
                            .map((x) => x.plu)
                            .filter(Boolean)}
                        />
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="p-4 flex flex-col gap-3">
              <PaymentMethodPicker
                meta={meta}
                paymentMethodId={paymentMethodId}
                onPaymentMethodChange={setPaymentMethodId}
                cashboxId={cashboxId}
                onCashboxChange={setCashboxId}
                paidAmount={paidAmount}
                onPaidAmountChange={setPaidAmount}
                totalAmount={Math.max(0, totalSum - (parseFloat(discount) || 0))}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Jami summa</div>
                  <div className="text-lg font-semibold">{fmt(totalSum - (parseFloat(discount) || 0))} so'm</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    disabled={submitting}
                    onClick={() => {
                      setItems([]);
                      setSuggestedSups([]);
                      setSupHint('');
                      setDiscount('0');
                      setPaymentMethodId('none');
                      setPaidAmount('');
                      setResultMsg('');
                    }}
                  >
                    <X className="h-4 w-4" />
                    <span>Bekor qilish</span>
                  </Button>
                  <Button onClick={requestSubmitInvoice} disabled={submitting}>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{submitting ? 'Kiritilmoqda...' : 'Bito.uz ga kiritish'}</span>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
        </>
      )}

      {showNoSupConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowNoSupConfirm(false)}
        >
          <div
            role="dialog"
            className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Taminotchi tanlanmagan</span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Siz taminotchini tanlamadingiz. Ushbu nakladnoyni <b>taminotchisiz</b> Bito.uz ga qo'shmoqchimisiz?
            </p>
            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => {
                  setShowNoSupConfirm(false);
                  supCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
              >
                Taminotchi tanlash
              </Button>
              <Button
                onClick={() => {
                  setShowNoSupConfirm(false);
                  submitInvoice();
                }}
              >
                Ha, taminotchisiz yuklash
              </Button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'upload' && !items.length && !analyzing && (
        <Card>
          <CardContent className="p-10 flex flex-col items-center text-center gap-2 text-zinc-400">
            <FileImage className="h-9 w-9 stroke-[1.5]" />
            <p className="text-sm text-zinc-500 max-w-sm">
              Nakladnoy rasmini yuklang — mahsulotlarni tekshirib bir tugma bilan kiritasiz.
            </p>
          </CardContent>
        </Card>
      )}

      {scanTarget !== null && (
        <BarcodeScannerModal
          onClose={() => setScanTarget(null)}
          onDetected={(code) => {
            if (scanTarget.mode === 'barcode') {
              updateItem(scanTarget.idx, { barcode: code });
            } else {
              setMatchOpenIdx(scanTarget.idx);
              setMatchQ(code);
              runWarehouseSearch(code);
            }
            setScanTarget(null);
          }}
        />
      )}
    </div>
  );
}
