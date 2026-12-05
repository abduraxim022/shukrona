import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Loader2, Pencil, Plus, RefreshCw, Search, Sparkles, Trash2, UploadCloud, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
import { toast } from '../toast';
import {
  findCatalogBarcodeLocal,
  getCatalogProductLocal,
  isCatalogReady,
  mergeCatalogProducts,
  patchCatalogProduct,
  searchCatalogLocal,
  suggestCategoriesForName,
  suggestSuppliersForContext,
  syncCatalog,
  useCatalogStatus,
} from '../catalog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Input } from './ui/input';
import { SearchSelect } from './ui/search-select';
import { isKgUnitObj, suggestionChipClass } from '../lib/utils';
import BarcodeScannerModal from './BarcodeScannerModal';
import PackCalculator from './PackCalculator';
import PaymentMethodPicker from './PaymentMethodPicker';
import PluField from './PluField';

interface Props {
  meta: MetaData;
  onRefreshMeta?: () => Promise<void> | void;
}

interface QueuedProduct {
  is_new: boolean;
  matched_id: string;
  ai_name: string;
  barcode: string;
  plu: string;
  quantity: number;
  unit_id: string;
  unit_label: string;
  purchase_price: number;
  selling_price: number;
  category_id: string;
  category_name: string;
  expiration_date?: string;
}

const QUEUE_KEY = 'shukrona_add_queue';
const DRAFT_KEY = 'shukrona_add_draft_v1';

interface AddDraft {
  isNew: boolean;
  searchQ: string;
  selectedExisting: Product | null;
  name: string;
  unitId: string;
  barcode: string;
  plu: string;
  categoryId: string;
  qty: string;
  cost: string;
  sell: string;
  expirationDate: string;
  supplierId: string;
}

function readDraft(): Partial<AddDraft> {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export default function AddProductTab({ meta, onRefreshMeta }: Props) {
  const initialDraft = useRef<Partial<AddDraft> | null>(null);
  if (initialDraft.current === null) initialDraft.current = readDraft();
  const d0 = initialDraft.current;

  const [isNew, setIsNew] = useState<boolean>(d0.isNew ?? true);
  const [searchQ, setSearchQ] = useState<string>(d0.searchQ ?? '');
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<Product[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<Product | null>(d0.selectedExisting ?? null);

  const [name, setName] = useState<string>(d0.name ?? '');
  const [unitId, setUnitId] = useState<string>(d0.unitId ?? ''); // Required: empty initially
  const [barcode, setBarcode] = useState<string>(d0.barcode ?? '');
  const [plu, setPlu] = useState<string>(d0.plu ?? '');
  const [categoryId, setCategoryId] = useState<string>(d0.categoryId ?? '');
  const [qty, setQty] = useState<string>(d0.qty ?? '1');
  const [cost, setCost] = useState<string>(d0.cost ?? '');
  const [sell, setSell] = useState<string>(d0.sell ?? '');
  const [expDate, setExpDate] = useState<string>(d0.expirationDate ?? '');

  const [supplierId, setSupplierId] = useState<string>(d0.supplierId ?? 'none');
  const [paymentMethodId, setPaymentMethodId] = useState<string>('none');
  const [cashboxId, setCashboxId] = useState<string>('');
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [queue, setQueue] = useState<QueuedProduct[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const [scanTarget, setScanTarget] = useState<'barcode' | 'search' | 'editQueue' | null>(null);
  const [uploading, setUploading] = useState(false);
  const [savingCatId, setSavingCatId] = useState(false);
  const [packResetKey, setPackResetKey] = useState(0);
  const [status, setStatus] = useState('');
  const [statusOk, setStatusOk] = useState(true);
  const [showNoSupConfirm, setShowNoSupConfirm] = useState(false);

  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [eqName, setEqName] = useState('');
  const [eqUnitId, setEqUnitId] = useState('');
  const [eqCategoryId, setEqCategoryId] = useState('');
  const [eqBarcode, setEqBarcode] = useState('');
  const [eqPlu, setEqPlu] = useState('');
  const [eqQty, setEqQty] = useState('');
  const [eqCost, setEqCost] = useState('');
  const [eqSell, setEqSell] = useState('');
  const [eqExpDate, setEqExpDate] = useState('');

  const nameInputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef(0);
  const prevSearchQRef = useRef(d0.searchQ ?? '');
  const selectedQueryRef = useRef(d0.selectedExisting ? (d0.searchQ ?? '').trim() : '');
  const supplierBoxRef = useRef<HTMLDivElement>(null);
  const catStatus = useCatalogStatus();

  useEffect(() => {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  }, [queue]);

  useEffect(() => {
    const draft: AddDraft = {
      isNew,
      searchQ,
      selectedExisting,
      name,
      unitId,
      barcode,
      plu,
      categoryId,
      qty,
      cost,
      sell,
      expirationDate: expDate,
      supplierId,
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Ignore quota exceeded
    }
  }, [isNew, searchQ, selectedExisting, name, unitId, barcode, plu, categoryId, qty, cost, sell, expDate, supplierId]);

  function selectProduct(p: Product) {
    searchSeqRef.current++;
    selectedQueryRef.current = (searchQ || name).trim();
    setSearching(false);
    setIsNew(false);
    setSelectedExisting(p);
    setName(p.name);
    setCategoryId(p.category_id || '');
    setCost(p.cost > 0 ? String(p.cost) : '');
    setSell(p.sell > 0 ? String(p.sell) : '');
    if (p.cost === 0 || !p.supplier_ids?.length) {
      const pid = p.id;
      apiFetch<{ item: Product | null }>(`/api/products/by-id?id=${encodeURIComponent(pid)}`)
        .then((res) => {
          const fresh = res.item;
          if (!fresh) return;
          patchCatalogProduct(fresh);
          setSelectedExisting((cur) => (cur && cur.id === pid ? fresh : cur));
          setCost((cur) => (!cur && fresh.cost > 0 ? String(fresh.cost) : cur));
          setSell((cur) => (!cur && fresh.sell > 0 ? String(fresh.sell) : cur));
        })
        .catch(() => {});
    }
  }

  async function assignCategoryToExisting(catId: string, catName: string) {
    if (!selectedExisting || savingCatId) return;
    setSavingCatId(true);
    try {
      const res = await apiFetch<{ updated_products?: Product[]; catalog_version?: string }>('/api/products/update', {
        method: 'POST',
        body: JSON.stringify({ product_id: selectedExisting.id, new_category_id: catId }),
      });
      if (res.updated_products?.length) {
        mergeCatalogProducts(res.updated_products, res.catalog_version);
        setSelectedExisting(res.updated_products[0]);
      } else {
        const patched = { ...selectedExisting, category_id: catId, category_name: catName };
        patchCatalogProduct(patched);
        setSelectedExisting(patched);
      }
      toast.success('Kategoriya biriktirildi', `${selectedExisting.name} -> ${catName}`);
    } catch (e: any) {
      toast.error('Kategoriya biriktirishda xato', e.message);
    } finally {
      setSavingCatId(false);
    }
  }

  async function findExisting(qOverride?: string, isBarcodeScan = false, forceRemote = false) {
    const q = (qOverride ?? searchQ).trim();
    if (!q) {
      setMatches([]);
      setSelectedExisting(null);
      return;
    }
    if (!forceRemote && isCatalogReady()) {
      const bcHit = findCatalogBarcodeLocal(q);
      if (bcHit) {
        setMatches([bcHit]);
        selectProduct(bcHit);
        setSearching(false);
        return;
      }
      const local = searchCatalogLocal(q, 12);
      if (local.length > 0) {
        setMatches(local);
        if (local.length === 1 || isBarcodeScan) selectProduct(local[0]);
        else setSelectedExisting(null);
        setSearching(false);
        return;
      }
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeqRef.current) return;
      if (res.items.length) mergeCatalogProducts(res.items);
      setMatches(res.items);
      if (res.items.length === 1 || (isBarcodeScan && res.items.length > 0)) {
        selectProduct(res.items[0]);
      } else {
        setSelectedExisting(null);
      }
    } catch {
      // Ignore transient typing search error
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  }

  useEffect(() => {
    const prevQ = prevSearchQRef.current.trim();
    prevSearchQRef.current = searchQ;
    if (selectedExisting) return;
    const q = searchQ.trim();
    if (q !== prevQ) selectedQueryRef.current = '';
    if (!q) {
      searchSeqRef.current++;
      setMatches([]);
      return;
    }
    if (isCatalogReady()) {
      const bcHit = findCatalogBarcodeLocal(q);
      if (bcHit) {
        searchSeqRef.current++;
        setMatches([bcHit]);
        selectProduct(bcHit);
        setSearching(false);
        return;
      }
      const local = searchCatalogLocal(q, 12);
      if (local.length > 0) {
        searchSeqRef.current++;
        setMatches(local);
        setSearching(false);
        return;
      }
      if (q.length < 2) {
        setMatches([]);
        return;
      }
      const t = setTimeout(() => { findExisting(q, false, true); }, 250);
      return () => clearTimeout(t);
    }
    if (q.length < 2) return;
    const t = setTimeout(() => { findExisting(q); }, 160);
    return () => clearTimeout(t);
  }, [searchQ, selectedExisting, catStatus.ready]);

  useEffect(() => {
    if (!isCatalogReady()) return;
    setSelectedExisting((cur) => (cur ? (getCatalogProductLocal(cur.id) || cur) : null));
  }, [catStatus.version, catStatus.syncedAt]);

  function handleAddToQueue() {
    setStatus('');
    const qtyNum = parseFloat(qty) || 0;
    const costNum = parseFloat(cost) || 0;
    const sellNum = parseFloat(sell) || 0;

    if (!selectedExisting) {
      if (!name.trim()) {
        const msg = 'Mahsulot nomini kiriting.';
        setStatusOk(false);
        setStatus(msg);
        toast.error('Nom kiritilmadi', msg);
        return;
      }
      if (!unitId) {
        const msg = "O'lchov birligini tanlang (majburiy).";
        setStatusOk(false);
        setStatus(msg);
        toast.error("O'lchov birligi tanlanmagan", msg);
        return;
      }
      const unitObj = meta.units.find((u) => u.id === unitId);
      const catObj = meta.categories.find((c) => c.id === categoryId);
      const addedName = name.trim();
      setQueue((prev) => [
        {
          is_new: true,
          matched_id: '',
          ai_name: addedName,
          barcode: barcode.trim(),
          plu: isKgUnitObj(unitObj) ? plu.trim() : '',
          quantity: qtyNum,
          unit_id: unitId,
          unit_label: unitObj?.short_name || unitObj?.name || 'dona',
          purchase_price: costNum,
          selling_price: sellNum,
          category_id: categoryId,
          category_name: catObj?.name || '',
          expiration_date: expDate.trim() || undefined,
        },
        ...prev,
      ]);
      setStatusOk(true);
      setStatus(`Ro'yxatga qo'shildi: ${addedName}`);
      toast.success("Ro'yxatga qo'shildi", addedName);
      setIsNew(true);
      setName('');
      setSearchQ('');
      setMatches([]);
      setUnitId('');
      setBarcode('');
      setPlu('');
      setCategoryId('');
      setQty('1');
      setCost('');
      setSell('');
      setExpDate('');
      setPackResetKey((k) => k + 1);
      setTimeout(() => nameInputRef.current?.focus(), 50);
    } else {
      if (qtyNum <= 0) {
        const msg = 'Miqdorni kiriting.';
        setStatusOk(false);
        setStatus(msg);
        toast.error('Miqdor xato', msg);
        return;
      }
      const addedName = name.trim() || selectedExisting.name;
      const catObj = meta.categories.find((c) => c.id === categoryId);
      setQueue((prev) => [
        {
          is_new: false,
          matched_id: selectedExisting.id,
          ai_name: addedName,
          barcode: selectedExisting.barcode,
          plu: selectedExisting.plu,
          quantity: qtyNum,
          unit_id: '',
          unit_label: selectedExisting.unit,
          purchase_price: costNum,
          selling_price: sellNum,
          category_id: categoryId,
          category_name: catObj?.name || selectedExisting.category_name || '',
          expiration_date: expDate.trim() || undefined,
        },
        ...prev,
      ]);
      setStatusOk(true);
      setStatus(`Ro'yxatga qo'shildi: ${addedName} (+${qtyNum})`);
      toast.success("Ro'yxatga qo'shildi", `${addedName} (+${qtyNum} ${selectedExisting.unit})`);
      setIsNew(true);
      setName('');
      setSearchQ('');
      setMatches([]);
      setSelectedExisting(null);
      setCategoryId('');
      setQty('1');
      setCost('');
      setSell('');
      setExpDate('');
      setPackResetKey((k) => k + 1);
      setTimeout(() => nameInputRef.current?.focus(), 50);
    }
  }

  function openQueueEdit(idx: number) {
    const it = queue[idx];
    if (!it) return;
    setEditingIdx(idx);
    setEqName(it.ai_name);
    setEqUnitId(it.unit_id);
    setEqCategoryId(it.category_id);
    setEqBarcode(it.barcode);
    setEqPlu(it.plu);
    setEqQty(String(it.quantity));
    setEqCost(it.purchase_price > 0 ? String(it.purchase_price) : '');
    setEqSell(it.selling_price > 0 ? String(it.selling_price) : '');
    setEqExpDate(it.expiration_date || '');
  }

  function saveQueueEdit() {
    if (editingIdx === null) return;
    const cur = queue[editingIdx];
    if (!cur) return;
    const qtyVal = parseFloat(eqQty) || 0;
    const costVal = parseFloat(eqCost) || 0;
    const sellVal = parseFloat(eqSell) || 0;
    if (!eqName.trim()) {
      toast.error('Nom kiritilmadi', 'Mahsulot nomini kiriting.');
      return;
    }
    if (cur.is_new && !eqUnitId) {
      toast.error("O'lchov birligi", "O'lchov birligini tanlang.");
      return;
    }
    if (!cur.is_new && qtyVal <= 0) {
      toast.error('Miqdor xato', "Miqdor 0 dan katta bo'lishi kerak.");
      return;
    }
    const unitObj = meta.units.find((u) => u.id === eqUnitId);
    const catObj = meta.categories.find((c) => c.id === eqCategoryId);
    const nextItem: QueuedProduct = {
      ...cur,
      ai_name: eqName.trim(),
      unit_id: cur.is_new ? eqUnitId : cur.unit_id,
      unit_label: cur.is_new ? (unitObj?.short_name || unitObj?.name || cur.unit_label) : cur.unit_label,
      category_id: eqCategoryId,
      category_name: catObj?.name || '',
      barcode: cur.is_new ? eqBarcode.trim() : cur.barcode,
      plu: cur.is_new ? (isKgUnitObj(unitObj) ? eqPlu.trim() : '') : cur.plu,
      quantity: qtyVal,
      purchase_price: costVal,
      selling_price: sellVal,
      expiration_date: eqExpDate.trim() || undefined,
    };
    setQueue((prev) => prev.map((it, i) => (i === editingIdx ? nextItem : it)));
    toast.success("Ro'yxatdagi mahsulot yangilandi", nextItem.ai_name);
    setEditingIdx(null);
  }

  function requestUploadToBito() {
    if (!queue.length || uploading) return;
    if (!supplierId || supplierId === 'none') {
      setShowNoSupConfirm(true);
      return;
    }
    performUploadToBito();
  }

  async function performUploadToBito() {
    if (!queue.length) return;
    setUploading(true);
    setStatus('');
    try {
      const res = await apiFetch<{
        new_ok: string[];
        new_fail: string[];
        failed_indices?: number[];
        created_products?: Record<string, string>;
        updated_products?: Product[];
        catalog_version?: string;
        payment_warning?: string;
        count: number;
      }>('/api/invoice/submit', {
        method: 'POST',
        body: JSON.stringify({
          items: queue.map((q) => ({
            is_new: q.is_new,
            skip: false,
            matched_id: q.matched_id,
            ai_name: q.ai_name,
            barcode: q.barcode,
            plu: q.plu,
            quantity: q.quantity,
            unit_id: q.unit_id || meta.units[0]?.id || '',
            is_weight: q.unit_label.toLowerCase() === 'kg',
            purchase_price: q.purchase_price,
            selling_price: q.selling_price,
            category_id: q.category_id,
            expiration_date: q.expiration_date || '',
          })),
          supplier_id: supplierId === 'none' ? '' : supplierId,
          discount: 0,
          payment_method_id: paymentMethodId === 'none' ? '' : paymentMethodId,
          cashbox_id: cashboxId,
          paid_amount: parseFloat(paidAmount) || 0,
        }),
      });
      if (res.updated_products?.length) {
        mergeCatalogProducts(res.updated_products, res.catalog_version);
      }
      const failedSet = new Set(res.failed_indices || []);
      const createdMap = res.created_products || {};
      if (res.new_fail?.length) {
        if (failedSet.size > 0) {
          setQueue((prev) =>
            prev
              .map((it, i) => (createdMap[String(i)] ? { ...it, is_new: false, matched_id: createdMap[String(i)] } : it))
              .filter((_, i) => failedSet.has(i))
          );
        }
        setStatusOk(false);
        setStatus(`Xato (${res.new_fail.length} ta): ${res.new_fail.join('; ')}`);
        toast.error('Ayrim mahsulotlarda xato', res.new_fail.join('; '));
      } else {
        setQueue([]);
        setSupplierId('none');
        setPaymentMethodId('none');
        setPaidAmount('');
        setStatusOk(true);
        const msg = `Bitoga yuklandi: ${res.count || queue.length} ta mahsulot.`;
        setStatus(msg);
        toast.success('Bitoga yuklandi', `${res.count || queue.length} ta mahsulot muvaffaqiyatli kiritildi`);
        if (res.payment_warning) {
          toast.info("To'lov eslatmasi", res.payment_warning);
        }
      }
      syncCatalog(false);
    } catch (e: any) {
      const errData = e?.data || {};
      if (Array.isArray(errData.updated_products) && errData.updated_products.length) {
        mergeCatalogProducts(errData.updated_products, errData.catalog_version);
      }
      const createdMap = errData.created_products || {};
      if (Object.keys(createdMap).length) {
        setQueue((prev) =>
          prev.map((it, i) => (createdMap[String(i)] ? { ...it, is_new: false, matched_id: createdMap[String(i)] } : it))
        );
      }
      setStatusOk(false);
      setStatus(e.message);
      toast.error('Bitoga yuklashda xato', e.message);
    } finally {
      setUploading(false);
    }
  }

  const qtyNum = parseFloat(qty) || 0;
  const costNum = parseFloat(cost) || 0;
  const totalQueueSum = queue.reduce((s, it) => s + it.quantity * it.purchase_price, 0);

  const newCatSuggestions = useMemo(
    () => (isNew ? suggestCategoriesForName(name, meta.categories, 4) : []),
    [isNew, name, meta.categories]
  );

  const allowedUnits = useMemo(() => {
    const filtered = meta.units.filter((u) => {
      const n = u.name.toLowerCase();
      const s = u.short_name.toLowerCase();
      return n === 'dona' || s === 'dona' || n === 'kg' || s === 'kg';
    });
    return filtered.length ? filtered : meta.units;
  }, [meta.units]);

  const isSelectedKg = useMemo(
    () => isKgUnitObj(meta.units.find((u) => u.id === unitId)),
    [meta.units, unitId]
  );

  const isEditKg = useMemo(
    () => isKgUnitObj(meta.units.find((u) => u.id === eqUnitId)),
    [meta.units, eqUnitId]
  );

  const existingCatSuggestions = useMemo(
    () => (!isNew && selectedExisting ? suggestCategoriesForName(selectedExisting.name, meta.categories, 4) : []),
    [isNew, selectedExisting, meta.categories]
  );

  const supplierCtx = useMemo(() => {
    const productIds = [
      ...(selectedExisting?.id ? [selectedExisting.id] : []),
      ...queue.map((q) => q.matched_id).filter(Boolean),
    ];
    const directSupplierIds = selectedExisting?.supplier_ids || [];
    const categoryIds = [
      categoryId,
      selectedExisting?.category_id || '',
      ...queue.map((q) => q.category_id),
    ].filter(Boolean);
    const names = [
      name,
      selectedExisting?.name || '',
      ...queue.map((q) => q.ai_name),
    ].filter(Boolean);
    return suggestSuppliersForContext({
      productIds,
      directSupplierIds,
      categoryIds,
      names,
      suppliers: meta.suppliers,
    }, 4);
  }, [selectedExisting, queue, categoryId, name, meta.suppliers]);

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          {selectedExisting ? (
            <>
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-2.5 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="success">Mavjud</Badge>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{selectedExisting.name}</span>
                    </div>
                    <div className="text-zinc-600 dark:text-zinc-300 mt-0.5">
                      Qoldiq: {selectedExisting.stock} {selectedExisting.unit}
                      {selectedExisting.category_name ? ` • ${selectedExisting.category_name}` : ''}
                      {selectedExisting.barcode ? ` • ${selectedExisting.barcode}` : ''}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      selectedQueryRef.current = '';
                      setSelectedExisting(null);
                      setIsNew(true);
                      if (!matches.length && searchQ.trim()) findExisting(searchQ);
                    }}
                  >
                    Yangi / Almashtirish
                  </Button>
                </div>

                {existingCatSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-emerald-200/70 dark:border-emerald-900/50">
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 mr-0.5">
                      <Sparkles className="h-3 w-3" /> Kategoriya:
                    </span>
                    {existingCatSuggestions.map((c) => {
                      const active = categoryId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={savingCatId}
                          onClick={() => {
                            setCategoryId(c.id);
                            assignCategoryToExisting(c.id, c.name);
                          }}
                          className={suggestionChipClass(active)}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {supplierCtx.suggested.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 mr-0.5">
                      <Sparkles className="h-3 w-3" /> Taminotchi:
                    </span>
                    {supplierCtx.suggested.map((s) => {
                      const active = supplierId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSupplierId(s.id)}
                          className={suggestionChipClass(active)}
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">Mahsulot nomi (tahrirlash mumkin)</label>
                  <Input
                    value={name}
                    onChange={(e) => {
                      const v = e.target.value;
                      setName(v ? v[0].toUpperCase() + v.slice(1) : '');
                    }}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">Kategoriya (tahrirlash mumkin)</label>
                  <SearchSelect
                    value={categoryId}
                    onChange={setCategoryId}
                    emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                    options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                    searchPlaceholder="Kategoriya qidirish..."
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[11px]">Yangi mahsulot</Badge>
                    <label className="text-xs font-medium text-zinc-500">Nomi yoki shtrix-kod *</label>
                  </div>
                  <span className="text-[11px] text-zinc-400 flex items-center gap-1">
                    <Search className="h-3 w-3" /> Ombordan avtomatik qidiradi
                  </span>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Input
                      ref={nameInputRef}
                      placeholder="Nom yozing yoki shtrix-kod skanerlang..."
                      value={name}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const formatted = raw && !/^\d/.test(raw) ? raw[0].toUpperCase() + raw.slice(1) : raw;
                        setName(formatted);
                        setSearchQ(formatted);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && findExisting(name)}
                      className={name ? 'pr-8' : ''}
                    />
                    {name && (
                      <button
                        type="button"
                        onClick={() => {
                          selectedQueryRef.current = '';
                          setName('');
                          setSearchQ('');
                          setMatches([]);
                          setSelectedExisting(null);
                        }}
                        title="Tozalash"
                        aria-label="Tozalash"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <Button variant="outline" size="icon" onClick={() => setScanTarget('search')} title="Kamera skaneri">
                    <Camera className="h-4 w-4" />
                  </Button>
                </div>

                {searching && <span className="text-xs text-zinc-400">Ombordan tekshirilmoqda...</span>}
                {!searching && matches.length > 0 && (
                  <div className="flex flex-col gap-1 max-h-44 overflow-y-auto border border-emerald-200/80 dark:border-emerald-900/60 rounded-lg p-1.5 bg-emerald-50/40 dark:bg-emerald-950/20">
                    <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 px-1">
                      Omborda mavjud ({matches.length} ta) — kirim qilish uchun tanlang:
                    </div>
                    {matches.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => selectProduct(m)}
                        className="text-left rounded-md px-2.5 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-emerald-400 dark:hover:border-emerald-700 cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{m.name}</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {m.sell > 0 ? `Sotish: ${fmt(m.sell)} so'm` : 'Narxsiz'}
                            {m.category_name ? ` • ${m.category_name}` : ''}
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={
                            m.stock <= 0
                              ? 'shrink-0 border-red-300 text-red-600 dark:border-red-900 dark:text-red-400'
                              : 'shrink-0'
                          }
                        >
                          {m.stock} {m.unit}
                        </Badge>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">O'lchov birligi *</label>
                  <div className="grid grid-cols-2 gap-2 h-10">
                    {allowedUnits.map((u) => {
                      const active = unitId === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setUnitId(u.id);
                            if (!isKgUnitObj(u)) setPlu('');
                          }}
                          className={`rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                          }`}
                        >
                          {u.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">Kategoriya</label>
                  <SearchSelect
                    value={categoryId}
                    onChange={setCategoryId}
                    emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                    options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                    searchPlaceholder="Kategoriya qidirish..."
                  />
                  {newCatSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <Sparkles className="h-3 w-3" /> Tavsiya:
                      </span>
                      {newCatSuggestions.map((c) => {
                        const active = categoryId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setCategoryId(c.id)}
                            className={suggestionChipClass(active)}
                          >
                            {c.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-500 mb-1 block">Shtrix-kod</label>
                <div className="flex gap-2">
                  <Input placeholder="Shtrix-kod raqami..." value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                  <Button variant="outline" onClick={() => setScanTarget('barcode')}>
                    <Camera className="h-4 w-4" />
                    <span className="hidden sm:inline">Skaner</span>
                  </Button>
                </div>
              </div>
              {isSelectedKg && (
                <PluField
                  value={plu}
                  onChange={setPlu}
                  extraUsed={queue.map((q) => q.plu).filter(Boolean)}
                />
              )}
            </>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="min-w-0">
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Miqdor</label>
              <Input type="number" placeholder="1" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Kelish</label>
              <Input type="number" placeholder="0" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Sotish</label>
              <Input type="number" placeholder="0" value={sell} onChange={(e) => setSell(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Yaroqlilik muddati</label>
              <Input type="date" className="w-full min-w-0" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            </div>
          </div>

          <PackCalculator
            initialPackPrice={costNum}
            resetKey={packResetKey}
            onApplyCost={(unitCost) => setCost(String(unitCost))}
            onApplyQty={(totalUnits) => setQty(String(totalUnits))}
          />

          {qtyNum > 0 && costNum > 0 && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 flex items-center justify-between text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">
                Jami summa ({qtyNum} × {fmt(costNum)}):
              </span>
              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {fmt(qtyNum * costNum)} so'm
              </span>
            </div>
          )}

          {costNum > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[10, 15, 20, 25, 30].map((pct) => {
                const v = Math.round((costNum * (1 + pct / 100)) / 100) * 100;
                return (
                  <Button key={pct} variant="outline" size="sm" onClick={() => setSell(String(v))}>
                    +{pct}% ({fmt(v)})
                  </Button>
                );
              })}
            </div>
          )}

          <Button onClick={handleAddToQueue} variant="secondary" className="w-full">
            <Plus className="h-4 w-4" />
            <span>Ro'yxatga saqlash</span>
          </Button>

          {status && (
            <p className={`text-xs font-medium ${statusOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{status}</p>
          )}
        </CardContent>
      </Card>

      {/* Queued batch ready to upload */}
      {queue.length > 0 && (
        <Card>
          <CardContent className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">Yuklashga tayyor ({queue.length} ta)</div>
              <Button variant="ghost" size="sm" onClick={() => setQueue([])}>Tozalash</Button>
            </div>

            <div className="flex flex-col gap-2">
              {queue.map((it, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{it.ai_name}</span>
                      <Badge variant={it.is_new ? 'outline' : 'success'}>
                        {it.is_new ? 'Yangi' : 'Mavjud'}
                      </Badge>
                    </div>
                    <div className="text-zinc-600 dark:text-zinc-400 mt-0.5">
                      {it.quantity} {it.unit_label}
                      {it.purchase_price > 0 ? ` • Kelish: ${fmt(it.purchase_price)}` : ''}
                      {it.purchase_price > 0 && it.quantity > 0 ? ` • Jami: ${fmt(it.quantity * it.purchase_price)} so'm` : ''}
                      {it.selling_price > 0 ? ` • Sotish: ${fmt(it.selling_price)}` : ''}
                      {it.category_name ? ` • ${it.category_name}` : ''}
                      {it.expiration_date ? ` • Muddat: ${it.expiration_date}` : ''}
                      {it.barcode ? ` • ${it.barcode}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openQueueEdit(idx)}
                      title="Tahrirlash"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setQueue((prev) => prev.filter((_, i) => i !== idx))}
                      title="Olib tashlash"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div ref={supplierBoxRef} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 block">Taminotchi (ixtiyoriy)</label>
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
              {supplierCtx.suggested.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 mr-0.5">
                    <Sparkles className="h-3 w-3" /> Tavsiya:
                  </span>
                  {supplierCtx.suggested.map((s) => {
                    const active = supplierId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSupplierId(s.id)}
                        className={suggestionChipClass(active)}
                      >
                        {s.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <SearchSelect
                value={supplierId}
                onChange={setSupplierId}
                placement="top"
                emptyOption={{ value: 'none', label: 'Taminotchisiz' }}
                options={supplierCtx.orderedSuppliers.map((s) => ({
                  value: s.id,
                  label: s.suggested ? `★ ${s.name}` : s.name,
                }))}
                searchPlaceholder="Taminotchi qidirish..."
              />
            </div>

            <PaymentMethodPicker
              meta={meta}
              paymentMethodId={paymentMethodId}
              onPaymentMethodChange={setPaymentMethodId}
              cashboxId={cashboxId}
              onCashboxChange={setCashboxId}
              paidAmount={paidAmount}
              onPaidAmountChange={setPaidAmount}
              totalAmount={totalQueueSum}
            />

            <div className="flex items-center justify-between pt-1">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Jami: <b className="text-zinc-900 dark:text-zinc-100 text-sm">{fmt(totalQueueSum)} so'm</b>
              </div>
              <Button onClick={requestUploadToBito} disabled={uploading}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                <span>{uploading ? 'Yuklanmoqda...' : `Bitoga yuklash (${queue.length})`}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Edit queued item modal */}
      {editingIdx !== null && queue[editingIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setEditingIdx(null)}
        >
          <div
            role="dialog"
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Ro'yxatdagi mahsulotni tahrirlash</span>
              <Button variant="ghost" size="sm" onClick={() => setEditingIdx(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Mahsulot nomi *</label>
              <Input
                value={eqName}
                onChange={(e) => {
                  const v = e.target.value;
                  setEqName(v ? v[0].toUpperCase() + v.slice(1) : '');
                }}
              />
            </div>

            {queue[editingIdx].is_new ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">O'lchov birligi *</label>
                    <div className="grid grid-cols-2 gap-2 h-10">
                      {allowedUnits.map((u) => {
                        const active = eqUnitId === u.id;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setEqUnitId(u.id);
                              if (!isKgUnitObj(u)) setEqPlu('');
                            }}
                            className={`rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
                              active
                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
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
                      value={eqCategoryId}
                      onChange={setEqCategoryId}
                      emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                      options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                      searchPlaceholder="Kategoriya qidirish..."
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Shtrix-kod</label>
                  <div className="flex gap-2">
                    <Input value={eqBarcode} onChange={(e) => setEqBarcode(e.target.value)} />
                    <Button type="button" variant="outline" size="icon" onClick={() => setScanTarget('editQueue')}>
                      <Camera className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {isEditKg && (
                  <PluField
                    value={eqPlu}
                    onChange={setEqPlu}
                    extraUsed={queue
                      .filter((_, j) => j !== editingIdx)
                      .map((q) => q.plu)
                      .filter(Boolean)}
                  />
                )}
              </>
            ) : (
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kategoriya</label>
                <SearchSelect
                  value={eqCategoryId}
                  onChange={setEqCategoryId}
                  emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                  options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                  searchPlaceholder="Kategoriya qidirish..."
                />
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="min-w-0">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Miqdor</label>
                <Input type="number" value={eqQty} onChange={(e) => setEqQty(e.target.value)} />
              </div>
              <div className="min-w-0">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kelish</label>
                <Input type="number" placeholder="0" value={eqCost} onChange={(e) => setEqCost(e.target.value)} />
              </div>
              <div className="min-w-0">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Sotish</label>
                <Input type="number" placeholder="0" value={eqSell} onChange={(e) => setEqSell(e.target.value)} />
              </div>
              <div className="min-w-0">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Yaroqlilik muddati</label>
                <Input type="date" className="w-full min-w-0" value={eqExpDate} onChange={(e) => setEqExpDate(e.target.value)} />
              </div>
            </div>

            <PackCalculator
              initialPackPrice={parseFloat(eqCost) || 0}
              resetKey={editingIdx ?? -1}
              onApplyCost={(unitCost) => setEqCost(String(unitCost))}
              onApplyQty={(totalUnits) => setEqQty(String(totalUnits))}
            />

            {(parseFloat(eqQty) || 0) > 0 && (parseFloat(eqCost) || 0) > 0 && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Jami ({parseFloat(eqQty) || 0} × {fmt(parseFloat(eqCost) || 0)}):
                </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {fmt((parseFloat(eqQty) || 0) * (parseFloat(eqCost) || 0))} so'm
                </span>
              </div>
            )}

            {(parseFloat(eqCost) || 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[10, 15, 20, 25, 30].map((pct) => {
                  const v = Math.round(((parseFloat(eqCost) || 0) * (1 + pct / 100)) / 100) * 100;
                  return (
                    <Button key={pct} type="button" variant="outline" size="sm" onClick={() => setEqSell(String(v))}>
                      +{pct}% ({fmt(v)})
                    </Button>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditingIdx(null)}>Bekor qilish</Button>
              <Button onClick={saveQueueEdit}>Saqlash</Button>
            </div>
          </div>
        </div>
      )}

      {/* No-supplier confirmation modal */}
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
              Siz taminotchini tanlamadingiz. Ushbu {queue.length} ta mahsulotni <b>taminotchisiz</b> Bito.uz ga qo'shmoqchimisiz?
            </p>
            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => {
                  setShowNoSupConfirm(false);
                  supplierBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
              >
                Taminotchi tanlash
              </Button>
              <Button
                onClick={() => {
                  setShowNoSupConfirm(false);
                  performUploadToBito();
                }}
              >
                Ha, taminotchisiz yuklash
              </Button>
            </div>
          </div>
        </div>
      )}

      {scanTarget && (
        <BarcodeScannerModal
          onClose={() => setScanTarget(null)}
          onDetected={async (code) => {
            if (scanTarget === 'barcode') {
              setBarcode(code);
            } else if (scanTarget === 'editQueue') {
              setEqBarcode(code);
            } else {
              const localHit = isCatalogReady() ? findCatalogBarcodeLocal(code) : null;
              if (localHit) {
                setName(localHit.name);
                setSearchQ(localHit.name);
                selectProduct(localHit);
              } else {
                setSearching(true);
                try {
                  const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(code)}`);
                  if (res.items.length > 0) {
                    mergeCatalogProducts(res.items);
                    selectProduct(res.items[0]);
                  } else {
                    setSelectedExisting(null);
                    setIsNew(true);
                    setBarcode(code);
                    setName('');
                    setSearchQ('');
                    toast.info('Yangi shtrix-kod', `${code} omborda topilmadi — nomini kiriting`);
                    setTimeout(() => nameInputRef.current?.focus(), 60);
                  }
                } catch {
                  setBarcode(code);
                } finally {
                  setSearching(false);
                }
              }
            }
            setScanTarget(null);
          }}
        />
      )}
    </div>
  );
}
