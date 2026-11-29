import { useState } from 'react';
import { Camera, CheckCircle2, FileImage, Trash2, Upload } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { InvoiceItem, MetaData } from '../api';
import BarcodeScannerModal from './BarcodeScannerModal';

interface Props {
  meta: MetaData;
}

export default function InvoiceTab({ meta }: Props) {
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [suggestedSups, setSuggestedSups] = useState<{ id: string; name: string }[]>([]);
  const [supplierId, setSupplierId] = useState<string>('none');
  const [discount, setDiscount] = useState<string>('0');
  const [supHint, setSupHint] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [scanIdx, setScanIdx] = useState<number | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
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
      setItems(res.products);
      setSuggestedSups(res.suggested_suppliers);
      setSupHint(res.supplier_hint || '');
      if (res.suggested_suppliers.length) {
        setSupplierId(res.suggested_suppliers[0].id);
      } else {
        setSupplierId('none');
      }
      if (!res.products.length) setResultMsg('😕 Rasmdan mahsulot topilmadi.');
    } catch (err: any) {
      setResultMsg('❌ ' + err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  function updateItem(idx: number, patch: Partial<InvoiceItem>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  async function submitInvoice() {
    const active = items.filter((i) => !i.skip);
    if (!active.length) return;
    setSubmitting(true);
    setResultMsg('');
    try {
      const res = await apiFetch<{ new_ok: string[]; new_fail: string[]; purchase_id: string; count: number }>('/api/invoice/submit', {
        method: 'POST',
        body: JSON.stringify({
          items: active.map((it) => ({
            is_new: it.is_new,
            skip: !!it.skip,
            matched_id: it.matched_id,
            ai_name: it.ai_name,
            barcode: it.barcode,
            plu: it.plu,
            quantity: it.quantity,
            unit_id: it.unit_id,
            is_weight: it.is_weight,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            category_id: it.category_id,
          })),
          supplier_id: supplierId === 'none' ? '' : supplierId,
          discount: parseFloat(discount) || 0,
        }),
      });
      setResultMsg(
        `✅ Muvaffaqiyatli kiritildi! (${res.count} ta mahsulot)\n` +
        (res.new_ok.length ? `🆕 Yangi yaratildi: ${res.new_ok.join(', ')}\n` : '') +
        (res.new_fail.length ? `❌ Xato: ${res.new_fail.join(', ')}` : '')
      );
      setItems([]);
    } catch (err: any) {
      setResultMsg('❌ ' + err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const totalSum = items.filter((i) => !i.skip).reduce((s, i) => s + i.quantity * i.purchase_price, 0);

  return (
    <div className="col">
      <div className="card col">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>📸 Nakladnoy / Faktura yuklash</div>
            <div className="muted">AI o'qiydi va ombordagi o'xshash mahsulotlarga (masalan: crystall gel → gel crysatl) avtomatik moslaydi</div>
          </div>
          <label className="btn btn-primary">
            <Upload size={16} />
            <span>{analyzing ? 'AI tahlil qilmoqda...' : 'Rasm tanlash / Kamera'}</span>
            <input type="file" accept="image/*" hidden onChange={handleFile} disabled={analyzing} />
          </label>
        </div>
      </div>

      {resultMsg && (
        <div className="card" style={{ whiteSpace: 'pre-line', borderColor: resultMsg.startsWith('✅') ? '#10b981' : '#ef4444' }}>
          {resultMsg}
        </div>
      )}

      {items.length > 0 && (
        <>
          <div className="card col">
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: 2, minWidth: 220 }}>
                <span className="label">Taminotchi {supHint ? `(Fakturada: ${supHint})` : ''}</span>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="none">🚫 Taminotchisiz</option>
                  {suggestedSups.length > 0 && (
                    <optgroup label="AI tavsiya qilgan">
                      {suggestedSups.map((s) => (
                        <option key={`sug-${s.id}`} value={s.id}>⭐ {s.name}</option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Barcha taminotchilar">
                    {meta.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 140 }}>
                <span className="label">Chegirma (so'm)</span>
                <input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="col">
            {items.map((it, idx) => (
              <div
                key={idx}
                className="card col"
                style={{ opacity: it.skip ? 0.45 : 1, borderColor: it.is_new ? 'rgba(245,158,11,0.5)' : 'rgba(16,185,129,0.4)' }}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div className="row">
                    <span className={`badge ${it.is_new ? 'badge-amber' : 'badge-green'}`}>
                      {it.is_new ? '🆕 Yangi' : '📦 Omborda bor'}
                    </span>
                    <span className="muted">#{idx + 1}</span>
                  </div>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => updateItem(idx, { skip: !it.skip })}
                  >
                    <Trash2 size={14} /> {it.skip ? 'Qaytarish' : 'Olib tashlash'}
                  </button>
                </div>

                {/* Match selector */}
                <div>
                  <span className="label">Ombordagi mos mahsulot (o'zgartirish mumkin):</span>
                  <select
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
                        ✅ {c.name} (qoldiq: {c.stock} {c.unit})
                      </option>
                    ))}
                    <option value="__new__">🆕 Yangi mahsulot sifatida yaratish</option>
                  </select>
                </div>

                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <div style={{ flex: 2, minWidth: 180 }}>
                    <span className="label">Nomi</span>
                    <input value={it.ai_name} onChange={(e) => updateItem(idx, { ai_name: e.target.value })} />
                  </div>
                  <div style={{ flex: 1, minWidth: 90 }}>
                    <span className="label">Miqdor ({it.unit_label})</span>
                    <input
                      type="number"
                      value={it.quantity}
                      onChange={(e) => updateItem(idx, { quantity: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                  <div style={{ flex: 1, minWidth: 110 }}>
                    <span className="label">Kelish narxi</span>
                    <input
                      type="number"
                      value={it.purchase_price}
                      onChange={(e) => updateItem(idx, { purchase_price: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                  <div style={{ flex: 1, minWidth: 110 }}>
                    <span className="label">Sotish narxi</span>
                    <input
                      type="number"
                      value={it.selling_price}
                      onChange={(e) => updateItem(idx, { selling_price: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                </div>

                {it.is_new && (
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 170 }}>
                      <span className="label">Shtrix-kod (kamera bilan skanerlang)</span>
                      <div className="row">
                        <input
                          placeholder="Shtrix-kod..."
                          value={it.barcode}
                          onChange={(e) => updateItem(idx, { barcode: e.target.value })}
                        />
                        <button className="btn btn-secondary" onClick={() => setScanIdx(idx)}>
                          <Camera size={18} />
                        </button>
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <span className="label">Kategoriya</span>
                      <select value={it.category_id} onChange={(e) => updateItem(idx, { category_id: e.target.value })}>
                        <option value="">Kategoriyasiz</option>
                        {meta.categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <div className="muted">Jami summa:</div>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{fmt(totalSum - (parseFloat(discount) || 0))} so'm</div>
            </div>
            <button className="btn btn-primary" onClick={submitInvoice} disabled={submitting}>
              <CheckCircle2 size={18} />
              <span>{submitting ? 'Kiritilmoqda...' : 'Bito.uz ga kiritish'}</span>
            </button>
          </div>
        </>
      )}

      {!items.length && !analyzing && (
        <div className="card col" style={{ alignItems: 'center', padding: 36, textAlign: 'center' }}>
          <FileImage size={40} color="#64748b" />
          <div className="muted">Nakladnoy rasmini yuklang — barcha mahsulotlarni jadvalda tahrirlab bir tugma bilan kiritasiz.</div>
        </div>
      )}

      {scanIdx !== null && (
        <BarcodeScannerModal
          onClose={() => setScanIdx(null)}
          onDetected={(code) => {
            updateItem(scanIdx, { barcode: code });
            setScanIdx(null);
          }}
        />
      )}
    </div>
  );
}
