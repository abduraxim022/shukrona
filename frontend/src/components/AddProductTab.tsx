import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, Plus, Search } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Input, Select } from './ui/input';
import { SearchSelect } from './ui/search-select';
import BarcodeScannerModal from './BarcodeScannerModal';

interface Props {
  meta: MetaData;
}

export default function AddProductTab({ meta }: Props) {
  const [isNew, setIsNew] = useState(true);
  const [searchQ, setSearchQ] = useState('');
  const [matches, setMatches] = useState<Product[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<Product | null>(null);

  const [name, setName] = useState('');
  const [unitId, setUnitId] = useState(meta.units[0]?.id || '');
  const [barcode, setBarcode] = useState('');
  const [plu, setPlu] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('0');
  const [sell, setSell] = useState('0');
  const [supplierId, setSupplierId] = useState('none');

  const [scanTarget, setScanTarget] = useState<'barcode' | 'search' | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [statusOk, setStatusOk] = useState(true);
  const [addedHistory, setAddedHistory] = useState<string[]>([]);
  const nameInputRef = useRef<HTMLInputElement>(null);

  async function findExisting(qOverride?: string) {
    const q = (qOverride ?? searchQ).trim();
    if (!q) {
      setMatches([]);
      return;
    }
    const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
    setMatches(res.items);
    if (res.items.length === 1) setSelectedExisting(res.items[0]);
  }

  useEffect(() => {
    if (isNew) return;
    const q = searchQ.trim();
    if (q.length < 2) return;
    const t = setTimeout(() => { findExisting(q); }, 350);
    return () => clearTimeout(t);
  }, [searchQ, isNew]);

  async function handleSave() {
    setStatus('');
    if (isNew && !name.trim()) {
      setStatusOk(false);
      setStatus('Mahsulot nomini kiriting.');
      return;
    }
    if (!isNew && !selectedExisting) {
      setStatusOk(false);
      setStatus('Mavjud mahsulotni tanlang.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch<{ ok: boolean; product_id: string }>('/api/products/create', {
        method: 'POST',
        body: JSON.stringify({
          existing_product_id: isNew ? null : selectedExisting?.id,
          name: name.trim(),
          unit_id: unitId || meta.units[0]?.id || '',
          barcode: barcode.trim(),
          plu: plu.trim(),
          category_id: categoryId || null,
          quantity: parseFloat(qty) || 0,
          purchase_price: parseFloat(cost) || 0,
          selling_price: parseFloat(sell) || 0,
          supplier_id: supplierId === 'none' ? '' : supplierId,
        }),
      });
      const savedLabel = isNew ? name.trim() : (selectedExisting?.name || '');
      setStatusOk(true);
      setStatus(`Saqlandi: ${savedLabel} (yangi shablon tayyor)`);
      setAddedHistory((prev) => [`${savedLabel} (+${parseFloat(qty) || 0})`, ...prev].slice(0, 5));
      setName('');
      setBarcode('');
      setPlu('');
      setQty('1');
      setCost('0');
      setSell('0');
      setSearchQ('');
      setMatches([]);
      setSelectedExisting(null);
      setTimeout(() => nameInputRef.current?.focus(), 50);
    } catch (e: any) {
      setStatusOk(false);
      setStatus(e.message);
    } finally {
      setSaving(false);
    }
  }

  const costNum = parseFloat(cost) || 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <Button
          variant={isNew ? 'default' : 'outline'}
          size="sm"
          className="rounded-full"
          onClick={() => setIsNew(true)}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Yangi mahsulot</span>
        </Button>
        <Button
          variant={!isNew ? 'default' : 'outline'}
          size="sm"
          className="rounded-full"
          onClick={() => setIsNew(false)}
        >
          <Search className="h-3.5 w-3.5" />
          <span>Mavjudga qo'shish</span>
        </Button>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          {!isNew ? (
            <div className="flex flex-col gap-2">
              <label className="text-xs font-medium text-zinc-500">Ombordan mahsulot qidirish</label>
              <div className="flex gap-2">
                <Input
                  placeholder="Nom yoki shtrix-kod..."
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && findExisting()}
                />
                <Button variant="outline" size="icon" onClick={() => setScanTarget('search')}>
                  <Camera className="h-4 w-4" />
                </Button>
                <Button size="icon" onClick={() => findExisting()}>
                  <Search className="h-4 w-4" />
                </Button>
              </div>
              {matches.length > 0 && (
                <Select
                  value={selectedExisting?.id || ''}
                  onChange={(e) => setSelectedExisting(matches.find((m) => m.id === e.target.value) || null)}
                >
                  <option value="">Tanlang...</option>
                  {matches.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} (qoldiq: {m.stock} {m.unit})</option>
                  ))}
                </Select>
              )}
            </div>
          ) : (
            <>
              <div>
                <label className="text-xs font-medium text-zinc-500 mb-1 block">Mahsulot nomi</label>
                <Input
                  ref={nameInputRef}
                  placeholder="Masalan: Andalus kolbasa 1kg"
                  value={name}
                  onChange={(e) => {
                    const v = e.target.value;
                    setName(v ? v[0].toUpperCase() + v.slice(1) : '');
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">O'lchov birligi</label>
                  <SearchSelect
                    value={unitId}
                    onChange={setUnitId}
                    options={meta.units.map((u) => ({ value: u.id, label: u.name }))}
                    searchPlaceholder="Birlik qidirish..."
                  />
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
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">Shtrix-kod</label>
                  <div className="flex gap-2">
                    <Input placeholder="Shtrix-kod raqami..." value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                    <Button variant="outline" onClick={() => setScanTarget('barcode')}>
                      <Camera className="h-4 w-4" />
                      <span className="hidden sm:inline">Skaner</span>
                    </Button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 mb-1 block">PLU (ixtiyoriy)</label>
                  <Input placeholder="318" value={plu} onChange={(e) => setPlu(e.target.value)} />
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Miqdor</label>
              <Input type="number" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Kelish</label>
              <Input type="number" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 mb-1 block">Sotish</label>
              <Input type="number" value={sell} onChange={(e) => setSell(e.target.value)} />
            </div>
          </div>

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

          <div>
            <label className="text-xs font-medium text-zinc-500 mb-1 block">Taminotchi (ixtiyoriy)</label>
            <SearchSelect
              value={supplierId}
              onChange={setSupplierId}
              placement="top"
              emptyOption={{ value: 'none', label: 'Taminotchisiz' }}
              options={meta.suppliers.map((s) => ({ value: s.id, label: s.name }))}
              searchPlaceholder="Taminotchi qidirish..."
            />
          </div>

          <Button onClick={handleSave} disabled={saving} className="w-full">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</span>
          </Button>

          {status && (
            <p className={`text-xs font-medium ${statusOk ? 'text-emerald-700' : 'text-red-600'}`}>{status}</p>
          )}
          {addedHistory.length > 0 && (
            <div className="pt-2 border-t border-zinc-100 text-xs text-zinc-500 flex flex-col gap-1">
              <span className="font-medium text-zinc-600">Oxirgi qo'shilganlar:</span>
              {addedHistory.map((item, i) => (
                <span key={i}>• {item}</span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {scanTarget && (
        <BarcodeScannerModal
          onClose={() => setScanTarget(null)}
          onDetected={(code) => {
            if (scanTarget === 'barcode') setBarcode(code);
            else {
              setSearchQ(code);
              findExisting(code);
            }
            setScanTarget(null);
          }}
        />
      )}
    </div>
  );
}
