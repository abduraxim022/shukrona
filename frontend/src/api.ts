export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  barcodes?: string[];
  plu: string;
  stock: number;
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
  categories: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  units: { id: string; name: string; short_name: string }[];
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
  product_id: string;
  name: string;
  unit: string;
  qty: number;
  cost: number;
  sell: number;
  sup_id: string;
  sup_name: string;
  cat_id: string;
  cat_name: string;
  missing: {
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

export interface ChatMessage {
  role: 'user' | 'bot';
  text: string;
  products?: Product[];
  confirm?: ChatConfirm;
  confirms?: ChatConfirm[];
  add_draft?: ChatAddDraft;
  add_drafts?: ChatAddDraft[];
  report?: SalesReport;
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
