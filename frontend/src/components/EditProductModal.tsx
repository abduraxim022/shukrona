import { useEffect, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { MetaData, Product } from '../api';
import { patchCatalogProduct, syncCatalog } from '../catalog';
import { isKgUnitLabel } from '../lib/utils';
import { toast } from '../toast';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SearchSelect } from './ui/search-select';
import BarcodeScannerModal from './BarcodeScannerModal';
import PackCalculator from './PackCalculator';
import PluField from './PluField';

interface Props {
  product: Product | null;
  meta: MetaData;
  onClose: () => void;
  onSaved: (updated: Product, catalogVersion?: string) => void;
}

export default function EditProductModal({ product, meta, onClose, onSaved }: Props) {
  const [edName, setEdName] = useState('');
  const [edPlu, setEdPlu] = useState('');
  const [edBarcode, setEdBarcode] = useState('');
  const [edCat, setEdCat] = useState('');
  const [edCost, setEdCost] = useState('');
  const [edSell, setEdSell] = useState('');
  const [edStock, setEdStock] = useState('');
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [liveProduct, setLiveProduct] = useState<Product | null>(product);

  useEffect(() => {
    if (!product) {
      setLiveProduct(null);
      return;
    }
    setLiveProduct(product);
    setEdName(product.name);
    setEdPlu(product.plu || '');
    setEdBarcode(product.barcode || '');
    setEdCat(product.category_id || '');
    setEdCost(product.cost > 0 ? String(product.cost) : '');
    setEdSell(product.sell > 0 ? String(product.sell) : '');
    setEdStock(String(product.stock ?? 0));

    if (product.cost === 0 || !product.supplier_names?.length) {
      const pid = product.id;
      apiFetch<{ item: Product | null }>(`/api/products/by-id?id=${encodeURIComponent(pid)}`)
        .then((res) => {
          const fresh = res.item;
          if (!fresh) return;
          patchCatalogProduct(fresh);
          setLiveProduct((cur) => (cur && cur.id === pid ? fresh : cur));
          setEdCost((cur) => (!cur && fresh.cost > 0 ? String(fresh.cost) : cur));
          setEdSell((cur) => (!cur && fresh.sell > 0 ? String(fresh.sell) : cur));
          setEdStock(String(fresh.stock ?? 0));
        })
        .catch(() => {});
    }
  }, [product]);

  if (!product || !liveProduct) return null;

  const parsedStock = parseFloat(edStock);
  const stockValid = edStock.trim() !== '' && Number.isFinite(parsedStock) && parsedStock >= 0;
  const stockDelta = stockValid ? Math.round((parsedStock - Number(liveProduct.stock ?? 0)) * 1000) / 1000 : 0;
  const stockChanged = stockValid && Math.abs(stockDelta) >= 0.0001;

  async function saveEdit() {
    if (!liveProduct) return;
    if (edStock.trim() !== '' && (!Number.isFinite(parsedStock) || parsedStock < 0)) {
      toast.error("Qoldiq miqdori noto'g'ri", "Qoldiq 0 dan kichik bo'lmasligi kerak");
      return;
    }
    setSaving(true);
    const origCostStr = liveProduct.cost > 0 ? String(liveProduct.cost) : '';
    const origSellStr = liveProduct.sell > 0 ? String(liveProduct.sell) : '';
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
          product_id: liveProduct.id,
          new_name: edName.trim(),
          new_plu: edPlu.trim() !== (liveProduct.plu || '') ? edPlu.trim() : null,
          new_barcode: edBarcode.trim(),
          new_category_id: edCat || null,
          new_cost: costChanged ? (edCost.trim() === '' ? 0 : (parseFloat(edCost) || 0)) : null,
          new_sell: sellChanged ? (edSell.trim() === '' ? 0 : (parseFloat(edSell) || 0)) : null,
          ...(stockChanged ? { new_stock: parsedStock } : {}),
        }),
      });
      const rawUpdated = res.updated_products?.[0];
      const updatedProd: Product = rawUpdated
        ? {
            ...rawUpdated,
            ...(stockChanged ? { stock: parsedStock } : {}),
          }
        : {
            ...liveProduct,
            name: edName.trim(),
            plu: res.plu_saved ? edPlu.trim() : liveProduct.plu,
            barcode: edBarcode.trim(),
            barcodes: edBarcode.trim() ? [edBarcode.trim()] : [],
            category_id: edCat,
            category_name: meta.categories.find((c) => c.id === edCat)?.name || liveProduct.category_name,
            cost: costChanged ? (res.cost ?? (parseFloat(edCost) || 0)) : liveProduct.cost,
            sell: sellChanged ? (res.sell ?? (parseFloat(edSell) || 0)) : liveProduct.sell,
            stock: stockChanged ? parsedStock : liveProduct.stock,
          };
      patchCatalogProduct(updatedProd, res.catalog_version);
      const stockToast = stockChanged ? ` • Qoldiq: ${updatedProd.stock} ${updatedProd.unit}` : '';
      if (!res.plu_saved) {
        toast.info("Saqlandi (PLU dan tashqari)", `${updatedProd.name}${stockToast}`);
      } else {
        toast.success('Saqlandi', `${updatedProd.name}${stockToast}`);
      }
      onSaved(updatedProd, res.catalog_version);
      onClose();
      syncCatalog(false);
    } catch (e: any) {
      toast.error('Saqlashda xato', e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <div
          role="dialog"
          className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[90dvh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Mahsulotni tahrirlash</span>
            <Button variant="ghost" size="sm" onClick={onClose}>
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
          {isKgUnitLabel(liveProduct.unit) && (
            <PluField
              value={edPlu}
              onChange={setEdPlu}
              excludeProductId={liveProduct.id}
            />
          )}
          <div>
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Shtrix-kod</label>
            <div className="flex gap-2">
              <Input value={edBarcode} onChange={(e) => setEdBarcode(e.target.value)} />
              <Button type="button" variant="outline" size="icon" onClick={() => setScanning(true)}>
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
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">
                Qoldiq ({liveProduct.unit})
              </label>
              <Input
                type="number"
                placeholder="0"
                value={edStock}
                onChange={(e) => setEdStock(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Kelish (so'm)</label>
              <Input
                type="number"
                placeholder="0"
                value={edCost}
                onChange={(e) => setEdCost(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Sotish (so'm)</label>
              <Input
                type="number"
                placeholder="0"
                value={edSell}
                onChange={(e) => setEdSell(e.target.value)}
              />
            </div>
          </div>
          {liveProduct.breakdown && liveProduct.breakdown.includes(',') && (
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 px-0.5">
              Omborlar: {liveProduct.breakdown}
            </div>
          )}
          {stockChanged && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 px-2.5 py-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
              Ombordagi qoldiq: <b>{liveProduct.stock}</b> → <b>{parsedStock} {liveProduct.unit}</b>{' '}
              ({stockDelta < 0 ? `${stockDelta} chiqim hujjati` : `+${stockDelta} kirim hujjati`})
            </div>
          )}
          <PackCalculator
            showPackCount={false}
            initialPackPrice={parseFloat(edCost) || 0}
            resetKey={liveProduct.id}
            onApplyCost={(unitCost) => setEdCost(String(unitCost))}
          />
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
            <Button variant="outline" onClick={onClose}>Bekor qilish</Button>
            <Button onClick={saveEdit} disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</Button>
          </div>
        </div>
      </div>

      {scanning && (
        <BarcodeScannerModal
          onClose={() => setScanning(false)}
          onDetected={(code) => {
            setEdBarcode(code);
            setScanning(false);
          }}
        />
      )}
    </>
  );
}
