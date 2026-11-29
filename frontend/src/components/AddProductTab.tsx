import { useState } from 'react';
import { Camera, Check, Plus, Search } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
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
  const [supplierId, setSupplierId] = useState('none'); // Default: Taminotchisiz!

  const [scanTarget, setScanTarget] = useState<'barcode' | 'search' | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  async function findExisting(qOverride?: string) {
    const q = (qOverride ?? searchQ).trim();
    if (!q) return;
    const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
    setMatches(res.items);
    if (res.items.length === 1) setSelectedExisting(res.items[0]);
  }

  async function handleSave() {
    setStatus('');
    if (isNew && !name.trim()) {
      setStatus('❌ Mahsulot nomini kiriting.');
      return;
    }
    if (!isNew && !selectedExisting) {
      setStatus('❌ Mavjud mahsulotni tanlang.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; product_id: string }>('/api/products/create', {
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
      setStatus(`✅ Saqlandi! (ID: ${res.product_id})`);
      setName('');
      setBarcode('');
      setPlu('');
      setQty('1');
      setCost('0');
      setSell('0');
      setSelectedExisting(null);
    } catch (e: any) {
      setStatus('❌ ' + e.message);
    } finally {
      setSaving(false);
    }
  }

  const costNum = parseFloat(cost) || 0;

  return (
    <div className="col">
      <div className="row">
        <button className={`pill ${isNew ? 'active' : ''}`} onClick={() => setIsNew(true)}>
          <Plus size={14} /> Yangi mahsulot yaratish
        </button>
        <button className={`pill ${!isNew ? 'active' : ''}`} onClick={() => setIsNew(false)}>
          <Search size={14} /> Mavjud mahsulotga qo'shish
        </button>
      </div>

      <div className="card col">
        {!isNew ? (
          <div className="col">
            <span className="label">Ombordan mahsulot qidirish</span>
            <div className="row">
              <input
                placeholder="Nom yoki shtrix-kod..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && findExisting()}
              />
              <button className="btn btn-secondary" onClick={() => setScanTarget('search')}><Camera size={18} /></button>
              <button className="btn btn-primary" onClick={() => findExisting()}><Search size={16} /></button>
            </div>
            {matches.length > 0 && (
              <select
                value={selectedExisting?.id || ''}
                onChange={(e) => setSelectedExisting(matches.find((m) => m.id === e.target.value) || null)}
              >
                <option value="">Tanlang...</option>
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} (qoldiq: {m.stock} {m.unit})</option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <>
            <div>
              <span className="label">Mahsulot nomi</span>
              <input placeholder="Masalan: Andalus kolbasa 1kg" value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="row" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 140 }}>
                <span className="label">O'lchov birligi</span>
                <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                  {meta.units.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <span className="label">Kategoriya</span>
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Kategoriyasiz</option>
                  {meta.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="row" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: 2, minWidth: 200 }}>
                <span className="label">Shtrix-kod (kamera bilan skanerlang)</span>
                <div className="row">
                  <input placeholder="Shtrix-kod raqami..." value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                  <button className="btn btn-primary" onClick={() => setScanTarget('barcode')} title="Kamerani ochish">
                    <Camera size={18} /> Skaner
                  </button>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 110 }}>
                <span className="label">PLU (ixtiyoriy)</span>
                <input placeholder="Masalan: 318" value={plu} onChange={(e) => setPlu(e.target.value)} />
              </div>
            </div>
          </>
        )}

        <div className="row" style={{ flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 100 }}>
            <span className="label">Miqdor (0 = faqat yaratish)</span>
            <input type="number" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 120 }}>
            <span className="label">Kelish narxi</span>
            <input type="number" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 120 }}>
            <span className="label">Sotish narxi</span>
            <input type="number" value={sell} onChange={(e) => setSell(e.target.value)} />
          </div>
        </div>

        {costNum > 0 && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {[15, 20, 25, 30].map((pct) => {
              const v = Math.round((costNum * (1 + pct / 100)) / 100) * 100;
              return (
                <button key={pct} className="btn btn-secondary btn-sm" onClick={() => setSell(String(v))}>
                  +{pct}% ({fmt(v)})
                </button>
              );
            })}
          </div>
        )}

        <div>
          <span className="label">Taminotchi (majburiy emas!)</span>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="none">🚫 Taminotchisiz (ixtiyoriy)</option>
            {meta.suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
          <Check size={18} />
          <span>{saving ? 'Saqlanmoqda...' : 'Bito.uz ga saqlash'}</span>
        </button>

        {status && (
          <div style={{ fontSize: 14, color: status.startsWith('✅') ? '#6ee7b7' : '#fca5a5' }}>{status}</div>
        )}
      </div>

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
