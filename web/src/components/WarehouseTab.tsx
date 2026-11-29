import { useState } from 'react';
import { Camera, Edit3, Folder, Factory, Hash, Search, Sparkles, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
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
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [scanFor, setScanFor] = useState<'search' | 'edit' | null>(null);

  // Edit modal state
  const [editing, setEditing] = useState<Product | null>(null);
  const [edName, setEdName] = useState('');
  const [edPlu, setEdPlu] = useState('');
  const [edBarcode, setEdBarcode] = useState('');
  const [edCat, setEdCat] = useState('');
  const [saving, setSaving] = useState(false);

  async function runSearch(qOverride?: string) {
    const q = (qOverride ?? query).trim();
    if (!q) return;
    setLoading(true);
    setMsg('');
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/search?q=${encodeURIComponent(q)}`);
      setItems(res.items);
      if (!res.items.length) setMsg(`«${q}» bo'yicha mahsulot topilmadi.`);
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadByCategory(cid: string) {
    setSelectedCat(cid);
    if (!cid) return;
    setLoading(true);
    setMsg('');
    try {
      const res = await apiFetch<{ items: Product[] }>(`/api/products/by-category?category_id=${encodeURIComponent(cid)}`);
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
  }

  async function saveEdit() {
    if (!editing) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; plu_saved: boolean }>('/api/products/update', {
        method: 'POST',
        body: JSON.stringify({
          product_id: editing.id,
          new_name: edName.trim(),
          new_plu: edPlu.trim() !== editing.plu ? edPlu.trim() : null,
          new_barcode: edBarcode.trim(),
          new_category_id: edCat || null,
        }),
      });
      setItems((prev) =>
        prev.map((it) =>
          it.id === editing.id
            ? {
                ...it,
                name: edName.trim(),
                plu: res.plu_saved ? edPlu.trim() : it.plu,
                barcode: edBarcode.trim(),
                category_id: edCat,
                category_name: meta.categories.find((c) => c.id === edCat)?.name || it.category_name,
              }
            : it
        )
      );
      if (!res.plu_saved) {
        alert('Nom/shtrix-kod saqlandi, lekin Bito API mavjud mahsulot PLU sini saqlashga ruxsat bermadi.');
      }
      setEditing(null);
      onRefreshMeta();
    } catch (e: any) {
      alert(e.message);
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
        alert('Barcha mahsulotlarning bosh harfi allaqachon katta harfda!');
        return;
      }
      const sample = prev.preview.slice(0, 5).map((x) => `${x.old} → ${x.new}`).join('\n');
      if (!confirm(`${prev.count} ta mahsulotning bosh harfi katta harfga o'zgartirilsinmi?\n\n${sample}`)) return;
      const done = await apiFetch<{ updated: number }>('/api/products/capitalize', {
        method: 'POST',
        body: JSON.stringify({ ...body, dry_run: false }),
      });
      alert(`✅ ${done.updated} ta mahsulot yangilandi!`);
      if (mode === 'category' && selectedCat) loadByCategory(selectedCat);
      else if (mode === 'supplier' && selectedSup) loadBySupplier(selectedSup);
      else if (query.trim()) runSearch();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="col">
      {/* Mode pills */}
      <div className="row" style={{ overflowX: 'auto', paddingBottom: 2 }}>
        <button className={`pill ${mode === 'search' ? 'active' : ''}`} onClick={() => setMode('search')}>
          <Search size={14} /> Qidiruv
        </button>
        <button className={`pill ${mode === 'category' ? 'active' : ''}`} onClick={() => setMode('category')}>
          <Folder size={14} /> Kategoriyalar
        </button>
        <button className={`pill ${mode === 'supplier' ? 'active' : ''}`} onClick={() => setMode('supplier')}>
          <Factory size={14} /> Taminotchilar
        </button>
        <button className={`pill ${mode === 'plu' ? 'active' : ''}`} onClick={() => setMode('plu')}>
          <Hash size={14} /> PLU kodlar
        </button>
      </div>

      {/* Controls */}
      <div className="card col">
        {mode === 'search' && (
          <div className="row">
            <input
              placeholder="Nom, shtrix-kod yoki PLU (masalan: crystall gel limon)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            />
            <button className="btn btn-secondary" onClick={() => setScanFor('search')} title="Shtrix-kod skaneri">
              <Camera size={18} />
            </button>
            <button className="btn btn-primary" onClick={() => runSearch()} disabled={loading}>
              <Search size={16} />
            </button>
          </div>
        )}

        {mode === 'category' && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <select value={selectedCat} onChange={(e) => loadByCategory(e.target.value)} style={{ flex: 1 }}>
              <option value="">Kategoriyani tanlang ({meta.categories.length} ta)...</option>
              {meta.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={capitalizeScope} disabled={loading}>
              <Sparkles size={14} /> Bosh harfni katta qilish
            </button>
          </div>
        )}

        {mode === 'supplier' && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <select value={selectedSup} onChange={(e) => loadBySupplier(e.target.value)} style={{ flex: 1 }}>
              <option value="">Taminotchini tanlang ({meta.suppliers.length} ta)...</option>
              {meta.suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={capitalizeScope} disabled={loading}>
              <Sparkles size={14} /> Bosh harfni katta qilish
            </button>
          </div>
        )}

        {mode === 'plu' && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input placeholder="Dan (300)" value={pluMin} onChange={(e) => setPluMin(e.target.value)} style={{ width: 100 }} />
            <input placeholder="Gacha (400)" value={pluMax} onChange={(e) => setPluMax(e.target.value)} style={{ width: 100 }} />
            <button className="btn btn-primary btn-sm" onClick={() => loadPlu(false)} disabled={loading}>
              Oraliqni ko'rish
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => loadPlu(true)} disabled={loading}>
              Eng oxirgi PLU lar
            </button>
          </div>
        )}
      </div>

      {loading && <div className="card muted">⏳ Yuklanmoqda...</div>}
      {!loading && msg && <div className="card muted">{msg}</div>}

      {/* Product cards */}
      <div className="grid-cards">
        {items.map((p) => {
          const markup = p.cost > 0 && p.sell > 0 ? Math.round(((p.sell - p.cost) / p.cost) * 100) : 0;
          return (
            <div key={p.id} className="card col" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{p.name}</div>
                <button className="btn btn-secondary btn-sm" onClick={() => openEdit(p)}>
                  <Edit3 size={14} />
                </button>
              </div>

              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className="badge badge-green">📊 {p.stock} {p.unit}</span>
                {p.plu && <span className="badge badge-blue">PLU: {p.plu}</span>}
                {p.barcode && <span className="badge badge-amber">{p.barcode}</span>}
              </div>

              {p.breakdown && p.breakdown.includes(',') && (
                <div className="muted" style={{ fontSize: 12 }}>{p.breakdown}</div>
              )}

              {(p.cost > 0 || p.sell > 0) && (
                <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                  <span>💰 Kelish: <b>{fmt(p.cost)}</b></span>
                  <span>
                    🏷 Sotish: <b>{fmt(p.sell)}</b>
                    {markup > 0 && <span style={{ color: '#6ee7b7' }}> (+{markup}%)</span>}
                  </span>
                </div>
              )}

              <div className="muted" style={{ fontSize: 12 }}>
                📂 {p.category_name} • 🏭 {p.supplier_names.length ? p.supplier_names.join(', ') : 'Ko\'rsatilmagan'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Modal */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal-box col" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>✏️ Mahsulotni tahrirlash</b>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}><X size={16} /></button>
            </div>
            <div>
              <span className="label">Nomi</span>
              <input value={edName} onChange={(e) => setEdName(e.target.value)} />
            </div>
            <div>
              <span className="label">PLU kodi</span>
              <input value={edPlu} onChange={(e) => setEdPlu(e.target.value)} />
            </div>
            <div>
              <span className="label">Shtrix-kod</span>
              <div className="row">
                <input value={edBarcode} onChange={(e) => setEdBarcode(e.target.value)} />
                <button className="btn btn-secondary" onClick={() => setScanFor('edit')}><Camera size={18} /></button>
              </div>
            </div>
            <div>
              <span className="label">Kategoriya</span>
              <select value={edCat} onChange={(e) => setEdCat(e.target.value)}>
                <option value="">Kategoriyasiz</option>
                {meta.categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
              <button className="btn btn-secondary" onClick={() => setEditing(null)}>Bekor qilish</button>
              <button className="btn btn-primary" onClick={saveEdit} disabled={saving}>
                {saving ? 'Saqlanmoqda...' : '💾 Saqlash'}
              </button>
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
