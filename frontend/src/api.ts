export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  barcodes?: string[];
  plu: string;
  stock: number;
  min_stock?: number;
  unit: string;
  breakdown: string;
  cost: number;
  sell: number;
  category_id: string;
  category_name: string;
  supplier_ids: string[];
  supplier_names: string[];
}

export interface MetaData {
  org_id: string;
  warehouse_id: string;
  warehouse_name: string;
  categories: { id: string; name: string; item_count?: number }[];
  suppliers: { id: string; name: string; phone?: string }[];
  units: { id: string; name: string; short_name: string }[];
  payment_methods?: { id: string; name: string; type: string }[];
  cashboxes?: { id: string; name: string; type: string }[];
}

export interface InvoiceCandidate {
  id: string;
  name: string;
  stock: number;
  unit: string;
  cost?: number;
  sell?: number;
  barcode?: string;
}

export interface InvoiceItem {
  ai_name: string;
  original_name: string;
  barcode: string;
  plu: string;
  quantity: number;
  unit_id: string;
  unit_label: string;
  is_weight: boolean;
  purchase_price: number;
  selling_price: number;
  category_id: string;
  category_name: string;
  expiration_date?: string;
  is_new: boolean;
  skip?: boolean;
  matched_id: string;
  matched_name: string;
  matched_stock: number;
  candidates: InvoiceCandidate[];
}

export interface ChatConfirm {
  id: string;
  title: string;
  details: string;
  resolved?: string;
}

export interface ChatAddDraft {
  is_new?: boolean;
  product_id: string;
  name: string;
  unit: string;
  unit_id?: string;
  barcode?: string;
  plu?: string;
  qty: number;
  cost: number;
  sell: number;
  sup_id: string;
  sup_name: string;
  cat_id: string;
  cat_name: string;
  missing: {
    qty?: boolean;
    cost: boolean;
    sell: boolean;
    supplier: boolean;
    category: boolean;
  };
  resolved?: string;
}

export interface SalesReport {
  label: string;
  gross_sales: number;
  net_sales: number;
  profit: number;
  receipts: number;
  average_receipt: number;
  refund: number;
  margin: number;
  payment_methods: {
    name: string;
    gross_sales: number;
    net_sales: number;
    refund: number;
    profit: number;
  }[];
}

export interface AnalyticsRow {
  name: string;
  sub?: string;
  value: string;
}

export interface DashboardProductMetric {
  id: string;
  name: string;
  unit: string;
  category_id: string;
  category_name: string;
  stock: number;
  items_sold: number;
  gross_sales: number;
  days_in_warehouse: number;
  cost: number;
  sell: number;
  est_profit: number;
  profit_known: boolean;
  days_cover: number | null;
  plu?: string;
}

export interface DashboardEmployee {
  id: string;
  name: string;
  gross_sales: number;
  net_sales: number;
  cost: number;
  profit: number;
  receipts: number;
  refunds: number;
  refund: number;
  items_sold: number;
  average_sale: number;
}

export interface DashboardCategory {
  id: string;
  name: string;
  gross_sales: number;
  net_sales: number;
  cost: number;
  profit: number;
  items_sold: number;
  refund: number;
  margin: number;
}

export interface DashboardProblemItem extends DashboardProductMetric {
  problem_type: 'negative_stock' | 'out_of_stock_demand' | 'selling_below_cost' | 'missing_price' | 'dead_stock';
  problem_reason: string;
}

export interface DashboardData {
  period: 'today' | 'yesterday' | 'week' | 'month';
  label: string;
  period_days: number;
  generated_at: string;
  summary: SalesReport;
  active_products_count: number;
  total_products_count: number;
  employees: DashboardEmployee[];
  categories: DashboardCategory[];
  top_by_sales: DashboardProductMetric[];
  top_by_qty: DashboardProductMetric[];
  top_by_profit: DashboardProductMetric[];
  high_demand_low_stock: DashboardProductMetric[];
  problem_summary: {
    negative_stock: number;
    out_of_stock_demand: number;
    selling_below_cost: number;
    missing_price: number;
    dead_stock: number;
  };
  problems: DashboardProblemItem[];
}

export interface PurchaseSummary {
  id: string;
  number: string;
  created_at: string;
  date: string;
  state: string;
  supplier_id: string;
  supplier_name: string;
  responsible_name: string;
  note: string;
  total_amount: number;
  total_cost: number;
  total_discount: number;
  total_to_pay: number;
}

export interface PurchaseDetailItem {
  product_id: string;
  name: string;
  barcode: string;
  unit: string;
  amount: number;
  cost: number;
  total_cost: number;
}

export interface PurchaseDetail extends PurchaseSummary {
  items: PurchaseDetailItem[];
}

export interface ChatMessage {
  role: 'user' | 'bot';
  text: string;
  products?: Product[];
  confirm?: ChatConfirm;
  confirms?: ChatConfirm[];
  add_draft?: ChatAddDraft;
  add_drafts?: ChatAddDraft[];
  report?: SalesReport;
  analytics_rows?: AnalyticsRow[];
  dashboard_preview?: DashboardData;
}

const TOKEN_KEY = 'shukrona_token';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(t: string) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> || {}),
  };
  const tok = getToken();
  if (tok) headers['X-Auth-Token'] = tok;
  if (!(init.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, { ...init, headers, credentials: 'include' });
  if (res.status === 401) {
    setToken('');
    throw new Error('AUTH_REQUIRED');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || data.message || `Xato (${res.status})`);
    (err as any).data = data;
    throw err;
  }
  return data as T;
}

export const fmt = (n: number) => Math.round(n || 0).toLocaleString('uz-UZ');
