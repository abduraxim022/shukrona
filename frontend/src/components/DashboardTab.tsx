import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Coins,
  CreditCard,
  Flame,
  Folder,
  Loader2,
  PackageX,
  Pencil,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { DashboardData, DashboardProblemItem, MetaData, Product } from '../api';
import { getCatalogProductLocal, getLowStockCatalogLocal, isCatalogReady } from '../catalog';
import { toast } from '../toast';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import EditProductModal from './EditProductModal';

type Period = 'today' | 'yesterday' | 'week' | 'month';
type SubTab = 'overview' | 'products' | 'problems';
type ProdRank = 'sales' | 'qty' | 'profit' | 'demand';
type ProblemFilter = 'all' | DashboardProblemItem['problem_type'];

const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Bugun' },
  { id: 'yesterday', label: 'Kecha' },
  { id: 'week', label: '7 kun' },
  { id: 'month', label: 'Shu oy' },
];

interface Props {
  meta: MetaData;
  onRefreshMeta?: () => void;
}

const clientCache = new Map<Period, { ts: number; data: DashboardData }>();

function reclassifyProblem(prev: DashboardProblemItem, updated: Product): DashboardProblemItem | null {
  const stock = updated.stock ?? prev.stock;
  const cost = updated.cost;
  const sell = updated.sell;
  const unit = updated.unit || prev.unit;
  const base: DashboardProblemItem = {
    ...prev,
    name: updated.name,
    category_id: updated.category_id,
    category_name: updated.category_name,
    plu: updated.plu,
    stock,
    cost,
    sell,
  };
  if (stock < 0) {
    return { ...base, problem_type: 'negative_stock', problem_reason: `Manfiy qoldiq: ${stock} ${unit}` };
  }
  if (prev.items_sold > 0 && stock <= 0) {
    return { ...base, problem_type: 'out_of_stock_demand', problem_reason: `Tugagan (${prev.items_sold} ${unit} sotilgan)` };
  }
  if (cost > 0 && sell > 0 && sell <= cost) {
    return { ...base, problem_type: 'selling_below_cost', problem_reason: `Kelish ${cost} >= Sotish ${sell}` };
  }
  if ((stock > 0 || prev.items_sold > 0) && (cost <= 0 || sell <= 0)) {
    const why = cost <= 0 && sell <= 0 ? 'Kelish va sotish narxi 0' : cost <= 0 ? 'Kelish narxi 0' : 'Sotish narxi 0';
    return { ...base, problem_type: 'missing_price', problem_reason: why };
  }
  if (stock > 0 && prev.items_sold === 0 && prev.days_in_warehouse >= 14) {
    return { ...base, problem_type: 'dead_stock', problem_reason: `${prev.days_in_warehouse} kundan beri sotilmagan` };
  }
  return null;
}

export default function DashboardTab({ meta, onRefreshMeta }: Props) {
  const [period, setPeriod] = useState<Period>('today');
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [prodRank, setProdRank] = useState<ProdRank>('sales');
  const [probFilter, setProbFilter] = useState<ProblemFilter>('all');
  const [data, setData] = useState<DashboardData | null>(() => clientCache.get('today')?.data || null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  function openProblemEdit(p: DashboardProblemItem) {
    const local = getCatalogProductLocal(p.id);
    setEditing({
      id: p.id,
      name: local?.name || p.name,
      sku: local?.sku || '',
      barcode: local?.barcode || '',
      barcodes: local?.barcodes || [],
      plu: local?.plu || p.plu || '',
      stock: local?.stock ?? p.stock,
      unit: local?.unit || p.unit,
      breakdown: local?.breakdown || '',
      cost: p.cost > 0 ? p.cost : (local?.cost || 0),
      sell: p.sell > 0 ? p.sell : (local?.sell || 0),
      category_id: local?.category_id || p.category_id || '',
      category_name: local?.category_name || p.category_name || 'Kategoriyasiz',
      supplier_ids: local?.supplier_ids || [],
      supplier_names: local?.supplier_names || [],
    });
  }

  function handleProblemSaved(updated: Product) {
    setData((prevData) => {
      if (!prevData) return prevData;
      const prevProb = prevData.problems.find((x) => x.id === updated.id);
      const nextSummary = { ...prevData.problem_summary };
      let nextProblems = prevData.problems;
      if (prevProb) {
        nextSummary[prevProb.problem_type] = Math.max(0, nextSummary[prevProb.problem_type] - 1);
        const reclassified = reclassifyProblem(prevProb, updated);
        if (reclassified) {
          nextSummary[reclassified.problem_type] += 1;
          nextProblems = prevData.problems.map((x) => (x.id === updated.id ? reclassified : x));
        } else {
          nextProblems = prevData.problems.filter((x) => x.id !== updated.id);
        }
      }
      const patchMetric = <T extends { id: string; name: string; cost: number; sell: number; category_id: string; category_name: string }>(arr: T[]) =>
        arr.map((x) =>
          x.id === updated.id
            ? {
                ...x,
                name: updated.name,
                cost: updated.cost,
                sell: updated.sell,
                category_id: updated.category_id,
                category_name: updated.category_name,
              }
            : x
        );
      const nextData: DashboardData = {
        ...prevData,
        top_by_sales: patchMetric(prevData.top_by_sales),
        top_by_qty: patchMetric(prevData.top_by_qty),
        top_by_profit: patchMetric(prevData.top_by_profit),
        high_demand_low_stock: patchMetric(prevData.high_demand_low_stock),
        problem_summary: nextSummary,
        problems: nextProblems,
      };
      clientCache.clear();
      clientCache.set(period, { ts: Date.now(), data: nextData });
      return nextData;
    });
    onRefreshMeta?.();
  }

  async function load(p: Period, force = false) {
    const cached = clientCache.get(p);
    if (!force && cached && Date.now() - cached.ts < 45_000) {
      setData(cached.data);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>(
        `/api/analytics/dashboard?period=${p}${force ? '&force=1' : ''}`
      );
      clientCache.set(p, { ts: Date.now(), data: res });
      setData(res);
    } catch (e: any) {
      toast.error('Tahlil yuklanmadi', e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(period);
  }, [period]);

  const maxCatGross = data?.categories?.length ? Math.max(...data.categories.map((c) => c.gross_sales), 1) : 1;
  const maxPmGross = data?.summary?.payment_methods?.length
    ? Math.max(...data.summary.payment_methods.map((m) => m.gross_sales), 1)
    : 1;
  const totalCatSales = data?.categories?.reduce((s, c) => s + Math.max(0, c.gross_sales), 0) || data?.summary?.gross_sales || 1;
  const totalPmSales = data?.summary?.payment_methods?.reduce((s, m) => s + Math.max(0, m.gross_sales), 0) || data?.summary?.gross_sales || 1;
  const totalEmpSales = data?.employees?.reduce((s, e) => s + Math.max(0, e.gross_sales), 0) || data?.summary?.gross_sales || 1;
  const totalProdSales = data?.summary?.gross_sales || 1;
  const lowSummary = isCatalogReady() ? getLowStockCatalogLocal({ maxThreshold: 5, limit: 15 }) : null;
  const fmtPct = (part: number, total: number) => {
    if (total <= 0 || part <= 0) return '0%';
    const v = Math.round((part / total) * 1000) / 10;
    return `${v}%`;
  };

  const prodList = !data
    ? []
    : prodRank === 'sales'
    ? data.top_by_sales
    : prodRank === 'qty'
    ? data.top_by_qty
    : prodRank === 'profit'
    ? data.top_by_profit
    : data.high_demand_low_stock;

  const filteredProblems = !data
    ? []
    : probFilter === 'all'
    ? data.problems
    : data.problems.filter((x) => x.problem_type === probFilter);

  const probCountTotal = data
    ? data.problem_summary.negative_stock +
      data.problem_summary.out_of_stock_demand +
      data.problem_summary.selling_below_cost +
      data.problem_summary.missing_price +
      data.problem_summary.dead_stock
    : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Period filter + refresh */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {PERIODS.map((p) => (
            <Button
              key={p.id}
              variant={period === p.id ? 'default' : 'outline'}
              size="sm"
              className="rounded-full"
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => load(period, true)} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span>Yangilash</span>
        </Button>
      </div>

      {/* Section selector */}
      <div className="flex items-center gap-1.5">
        <Button
          variant={subTab === 'overview' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setSubTab('overview')}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          <span>Umumiy</span>
        </Button>
        <Button
          variant={subTab === 'products' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setSubTab('products')}
        >
          <Flame className="h-3.5 w-3.5" />
          <span>Top tovarlar</span>
        </Button>
        <Button
          variant={subTab === 'problems' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setSubTab('problems')}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>Muammoli ({probCountTotal})</span>
        </Button>
      </div>

      {!data && loading && (
        <Card>
          <CardContent className="p-6 flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Bito.uz savdo va ombor ma'lumotlari tahlil qilinmoqda...</span>
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* Top KPI grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <Card>
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>Jami savdo</span>
                  <TrendingUp className="h-3.5 w-3.5" />
                </div>
                <div className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-zinc-50 mt-1">
                  {fmt(data.summary.gross_sales)} <span className="text-xs font-normal text-zinc-500">so'm</span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {fmt(data.summary.receipts)} ta chek
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>Sof foyda</span>
                  <Coins className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="text-base sm:text-lg font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                  {fmt(data.summary.profit)} <span className="text-xs font-normal">so'm</span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Marja: {Math.round(data.summary.margin * 10) / 10}%
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>O'rtacha chek</span>
                  <Receipt className="h-3.5 w-3.5" />
                </div>
                <div className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-zinc-50 mt-1">
                  {fmt(data.summary.average_receipt)} <span className="text-xs font-normal text-zinc-500">so'm</span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {fmt(data.active_products_count)} xil tovar sotildi
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>Qaytarish</span>
                  <PackageX className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-zinc-50 mt-1">
                  {fmt(data.summary.refund)} <span className="text-xs font-normal text-zinc-500">so'm</span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Katalog: {fmt(data.total_products_count)} ta tovar
                </div>
              </CardContent>
            </Card>
          </div>

          {subTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Payment methods */}
              <Card>
                <CardContent className="p-4 flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <CreditCard className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                    <span>To'lov turlari</span>
                  </div>
                  {data.summary.payment_methods.length === 0 ? (
                    <span className="text-xs text-zinc-400">Bu davrda to'lovlar topilmadi.</span>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {data.summary.payment_methods.map((pm) => {
                        const pct = Math.max(4, Math.round((pm.gross_sales / maxPmGross) * 100));
                        const share = fmtPct(pm.gross_sales, totalPmSales);
                        return (
                          <div key={pm.name} className="flex flex-col gap-1 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-800 dark:text-zinc-200">{pm.name}</span>
                              <span className="font-semibold text-zinc-950 dark:text-zinc-50">
                                {fmt(pm.gross_sales)} so'm <Badge variant="secondary" className="ml-1 text-[10px]">{share}</Badge>
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                              <div className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Employees */}
              <Card>
                <CardContent className="p-4 flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Users className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                    <span>Xodimlar savdosi</span>
                  </div>
                  {data.employees.length === 0 ? (
                    <span className="text-xs text-zinc-400">Ma'lumot yo'q.</span>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {data.employees.map((e) => (
                        <div
                          key={e.id || e.name}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2.5 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {e.name} <Badge variant="outline" className="ml-1 text-[10px]">{fmtPct(e.gross_sales, totalEmpSales)}</Badge>
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {e.receipts} chek • O'rtacha: {fmt(e.average_sale)} so'm
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">{fmt(e.gross_sales)} so'm</div>
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              +{fmt(e.profit)} so'm foyda
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Categories */}
              <Card className="md:col-span-2">
                <CardContent className="p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Folder className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                      <span>Kategoriyalar bo'yicha ({data.categories.length})</span>
                    </div>
                    <span className="text-[11px] text-zinc-400">{data.label}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {data.categories.slice(0, 14).map((c) => {
                      const pct = Math.max(3, Math.round((c.gross_sales / maxCatGross) * 100));
                      const share = fmtPct(c.gross_sales, totalCatSales);
                      return (
                        <div key={c.id || c.name} className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5 text-xs flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{c.name}</span>
                            <span className="font-semibold text-zinc-950 dark:text-zinc-50 shrink-0">
                              {fmt(c.gross_sales)} so'm <Badge variant="secondary" className="ml-1 text-[10px]">{share}</Badge>
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                            <div className="h-full rounded-full bg-zinc-700 dark:bg-zinc-300" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span>Ulushi: {share} • {c.items_sold} birlik</span>
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Foyda: {fmt(c.profit)} ({c.margin}%)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {lowSummary && (
                <Card className="md:col-span-2">
                  <CardContent className="p-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span>Kam qolgan mahsulotlar</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <Badge variant="outline">Tugagan (0): {lowSummary.zeroCount}</Badge>
                        <Badge variant="outline">5 ta va kam: {lowSummary.low5Count}</Badge>
                      </div>
                    </div>
                    {lowSummary.items.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {lowSummary.items.slice(0, 6).map((p) => (
                          <div key={p.id} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2 text-xs flex items-center justify-between gap-2">
                            <span className="font-medium truncate">{p.name}</span>
                            <Badge variant={p.stock <= 0 ? 'secondary' : 'outline'} className="shrink-0">
                              {p.stock} {p.unit}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {subTab === 'products' && (
            <Card>
              <CardContent className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant={prodRank === 'sales' ? 'default' : 'outline'} size="sm" onClick={() => setProdRank('sales')}>
                    Savdo summasi
                  </Button>
                  <Button variant={prodRank === 'qty' ? 'default' : 'outline'} size="sm" onClick={() => setProdRank('qty')}>
                    Sotilgan soni
                  </Button>
                  <Button variant={prodRank === 'profit' ? 'default' : 'outline'} size="sm" onClick={() => setProdRank('profit')}>
                    Eng ko'p foyda
                  </Button>
                  <Button variant={prodRank === 'demand' ? 'default' : 'outline'} size="sm" onClick={() => setProdRank('demand')}>
                    Talab yuqori (qoldiq oz)
                  </Button>
                </div>

                {prodList.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Bu ro'yxat bo'yicha ma'lumot topilmadi.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {prodList.map((p, idx) => (
                      <div
                        key={p.id}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2.5 text-xs flex items-start justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug break-words">
                            {idx + 1}. {p.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                            {p.category_name} • Qoldiq: <b>{p.stock} {p.unit}</b>
                            {p.days_cover !== null && p.days_cover <= 5 ? ` (~${p.days_cover} kunga yetadi)` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-zinc-950 dark:text-zinc-50 whitespace-nowrap">
                            {prodRank === 'profit'
                              ? `+${fmt(p.est_profit)} so'm`
                              : `${fmt(p.gross_sales)} so'm`}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                            {fmtPct(p.gross_sales, totalProdSales)} • {p.items_sold} {p.unit}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {subTab === 'problems' && (
            <Card>
              <CardContent className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap gap-1.5">
                  <Button variant={probFilter === 'all' ? 'default' : 'outline'} size="sm" onClick={() => setProbFilter('all')}>
                    Barchasi
                  </Button>
                  <Button
                    variant={probFilter === 'negative_stock' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setProbFilter('negative_stock')}
                  >
                    Manfiy qoldiq ({data.problem_summary.negative_stock})
                  </Button>
                  <Button
                    variant={probFilter === 'out_of_stock_demand' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setProbFilter('out_of_stock_demand')}
                  >
                    Tugagan ({data.problem_summary.out_of_stock_demand})
                  </Button>
                  <Button
                    variant={probFilter === 'selling_below_cost' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setProbFilter('selling_below_cost')}
                  >
                    Zarar/foydasiz ({data.problem_summary.selling_below_cost})
                  </Button>
                  <Button
                    variant={probFilter === 'missing_price' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setProbFilter('missing_price')}
                  >
                    Narxi 0 ({data.problem_summary.missing_price})
                  </Button>
                  <Button
                    variant={probFilter === 'dead_stock' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setProbFilter('dead_stock')}
                  >
                    Sotilmayotgan ({data.problem_summary.dead_stock})
                  </Button>
                </div>

                {filteredProblems.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Bu turdagi muammoli tovarlar yo'q.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredProblems.map((p) => (
                      <div
                        key={`${p.id}-${p.problem_type}`}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 text-xs flex flex-col gap-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug break-words min-w-0">
                            {p.name}
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openProblemEdit(p)}
                            className="h-7 w-7 p-0 shrink-0"
                            title="Narx va ma'lumotlarni tahrirlash"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Qoldiq: <b className="text-zinc-800 dark:text-zinc-200">{p.stock} {p.unit}</b> • Kelish: {fmt(p.cost)} • Sotish: {fmt(p.sell)}
                          </span>
                          <Badge
                            variant="outline"
                            className="whitespace-normal text-left text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800"
                          >
                            {p.problem_reason}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <EditProductModal
        product={editing}
        meta={meta}
        onClose={() => setEditing(null)}
        onSaved={handleProblemSaved}
      />
    </div>
  );
}
