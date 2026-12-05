import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import type { Product } from './api';

const DB_NAME = 'shukrona_crm_db';
const DB_STORE = 'catalog_store';
const DB_KEY = 'main';

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo',
  ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh',
  ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h',
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'Yo',
  Ж: 'J', З: 'Z', И: 'I', Й: 'Y', К: 'K', Л: 'L', М: 'M',
  Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', У: 'U',
  Ф: 'F', Х: 'X', Ц: 'Ts', Ч: 'Ch', Ш: 'Sh', Щ: 'Sh',
  Ъ: '', Ы: 'I', Ь: '', Э: 'E', Ю: 'Yu', Я: 'Ya',
  Ў: "O'", Қ: 'Q', Ғ: "G'", Ҳ: 'H',
};

function toLatin(text: string): string {
  if (!text) return '';
  let out = '';
  for (const ch of text) out += CYR_TO_LAT[ch] ?? ch;
  return out.trim();
}

export function normSearch(text: string): string {
  if (!text) return '';
  let s = toLatin(text).toLowerCase();
  for (const ch of ["'", '’', '‘', 'ʻ', '`', 'ʼ', 'ˈ', '"', '-', '_']) {
    s = s.split(ch).join('');
  }
  return s.split(/\s+/).filter(Boolean).join(' ');
}

const UNIT_STOPWORDS = new Set(['kg', 'gr', 'g', 'ml', 'l', 'litr', 'dona', 'ta', 'sht', 'up', 'pachka']);

function fuzzyTokens(normText: string) {
  const s = normText.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
  const allToks = s.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const coreToks = allToks.filter((w) => !UNIT_STOPWORDS.has(w) && !/^\d+$/.test(w));
  return { allToks, coreToks: coreToks.length ? coreToks : allToks };
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) / maxLen > 0.35) return 0;
  let prev = new Uint16Array(b.length + 1);
  let curr = new Uint16Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const d = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = d < ins ? (d < sub ? d : sub) : (ins < sub ? ins : sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return 1 - prev[b.length] / maxLen;
}

function fuzzyMatchScore(qn: string, nameN: string): number {
  if (!qn || !nameN) return 0;
  const { allToks: qAll, coreToks: qCore } = fuzzyTokens(qn);
  const { allToks: nAll, coreToks: nCore } = fuzzyTokens(nameN);
  if (!qCore.length || !nCore.length) return 0;

  const matchedScores: number[] = [];
  for (const qt of qCore) {
    let best = 0;
    for (const nt of nCore) {
      let r = 0;
      if (qt === nt) r = 1.0;
      else if (qt.length >= 3 && nt.length >= 3 && (nt.includes(qt) || qt.includes(nt))) r = 0.9;
      else r = similarity(qt, nt);
      if (r > best) best = r;
    }
    if (best >= 0.72) matchedScores.push(best);
  }
  if (!matchedScores.length) return 0;

  const covQ = matchedScores.length / qCore.length;
  const covN = matchedScores.length / nCore.length;
  if (qCore.length === 1) {
    if (matchedScores[0] < 0.78) return 0;
  } else {
    if (matchedScores.length < 2 && covQ < 0.5) return 0;
    if (Math.max(covQ, covN) < 0.45) return 0;
  }

  const overall = similarity([...qAll].sort().join(' '), [...nAll].sort().join(' '));
  const avgTok = matchedScores.reduce((s, v) => s + v, 0) / matchedScores.length;
  return 1.0 + covQ + 0.5 * avgTok + 0.4 * overall;
}

interface StoredCatalog {
  items: Product[];
  version: string;
  syncedAt: number;
}

interface IndexedItem {
  p: Product;
  norm: string;
  phonetic: string;
  tokens: string[];
  bcs: string[];
  skuLower: string;
}

function toPhonetic(norm: string): string {
  return norm.replace(/h/g, 'x').replace(/q/g, 'k');
}

export interface CatalogStatus {
  count: number;
  ready: boolean;
  syncing: boolean;
  syncedAt: number;
  version: string;
}

let catalogItems: IndexedItem[] = [];
const byId = new Map<string, Product>();
const byBarcode = new Map<string, Product>();
const byPlu = new Map<string, Product>();
let currentVersion = '';
let lastSyncedAt = 0;
let isSyncing = false;
let idbLoaded = false;
let initPromise: Promise<void> | null = null;
let syncPromise: Promise<void> | null = null;
let syncSeq = 0;
let mutationEpoch = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function buildIndexes(list: Product[]) {
  byId.clear();
  byBarcode.clear();
  byPlu.clear();
  catalogItems = list.map((p) => {
    const bcs: string[] = [];
    if (p.barcode) bcs.push(p.barcode.trim());
    for (const extra of p.barcodes || []) {
      const c = String(extra || '').trim();
      if (c && !bcs.includes(c)) bcs.push(c);
    }
    byId.set(p.id, p);
    for (const bc of bcs) {
      if (bc && !byBarcode.has(bc)) byBarcode.set(bc, p);
    }
    if (p.plu && !byPlu.has(p.plu.trim())) {
      byPlu.set(p.plu.trim(), p);
    }
    const norm = normSearch(p.name || '');
    const tokens = norm.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean);
    return {
      p,
      norm,
      phonetic: toPhonetic(norm),
      tokens,
      bcs,
      skuLower: (p.sku || '').trim().toLowerCase(),
    };
  });
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredCatalog(): Promise<StoredCatalog | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(DB_KEY);
      req.onsuccess = () => resolve((req.result as StoredCatalog) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeStoredCatalog(data: StoredCatalog): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(data, DB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearStoredCatalog(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(DB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function initCatalog(): Promise<void> {
  if (idbLoaded) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const stored = await readStoredCatalog();
    if (stored && Array.isArray(stored.items) && stored.items.length > 0 && catalogItems.length === 0) {
      currentVersion = stored.version || '';
      lastSyncedAt = stored.syncedAt || 0;
      buildIndexes(stored.items);
    }
    idbLoaded = true;
    notify();
  })();
  return initPromise;
}

export async function syncCatalog(force = false): Promise<void> {
  if (syncPromise && !force) return syncPromise;
  const mySeq = ++syncSeq;
  const startEpoch = mutationEpoch;
  isSyncing = true;
  notify();
  const run = (async () => {
    let needResync = false;
    try {
      await initCatalog();
      const params = new URLSearchParams();
      if (force) params.set('force', '1');
      else if (currentVersion) params.set('version', currentVersion);
      const res = await apiFetch<{ unchanged: boolean; version: string; items?: Product[] }>(
        `/api/products/catalog?${params.toString()}`
      );
      if (mySeq !== syncSeq) return;
      if (startEpoch !== mutationEpoch) {
        // Local state changed while this sync was in-flight; avoid overwriting with older snapshot
        needResync = true;
        return;
      }
      if (!res.unchanged && Array.isArray(res.items)) {
        currentVersion = res.version || '';
        lastSyncedAt = Date.now();
        buildIndexes(res.items);
        writeStoredCatalog({
          items: res.items,
          version: currentVersion,
          syncedAt: lastSyncedAt,
        }).catch(() => {});
      } else if (res.version) {
        currentVersion = res.version;
        lastSyncedAt = Date.now();
      }
    } catch {
      // Keep any cached IndexedDB catalog active offline or on transient network failure
    } finally {
      if (mySeq === syncSeq) {
        isSyncing = false;
        syncPromise = null;
        notify();
        if (needResync) {
          syncCatalog(false).catch(() => {});
        }
      }
    }
  })();
  syncPromise = run;
  return run;
}

export function clearCatalog(): void {
  catalogItems = [];
  byId.clear();
  byBarcode.clear();
  byPlu.clear();
  currentVersion = '';
  lastSyncedAt = 0;
  idbLoaded = false;
  initPromise = null;
  syncPromise = null;
  syncSeq++;
  mutationEpoch++;
  clearStoredCatalog().catch(() => {});
  notify();
}

export function getCatalogProductLocal(id: string): Product | null {
  return byId.get(id) || null;
}

export function patchCatalogProduct(updated: Product, newVersion?: string): void {
  if (!updated?.id) return;
  mutationEpoch++;
  if (newVersion) currentVersion = newVersion;
  lastSyncedAt = Date.now();
  const list = catalogItems.map((x) => x.p);
  const idx = list.findIndex((p) => p.id === updated.id);
  if (idx >= 0) list[idx] = updated;
  else list.unshift(updated);
  buildIndexes(list);
  writeStoredCatalog({
    items: list,
    version: currentVersion,
    syncedAt: lastSyncedAt,
  }).catch(() => {});
  notify();
}

export function removeCatalogProduct(id: string, newVersion?: string): void {
  if (!id) return;
  mutationEpoch++;
  if (newVersion) currentVersion = newVersion;
  lastSyncedAt = Date.now();
  const list = catalogItems.map((x) => x.p).filter((p) => p.id !== id);
  buildIndexes(list);
  writeStoredCatalog({
    items: list,
    version: currentVersion,
    syncedAt: lastSyncedAt,
  }).catch(() => {});
  notify();
}

export function mergeCatalogProducts(fetched: Product[], newVersion?: string): void {
  if (!fetched.length) return;
  mutationEpoch++;
  if (newVersion) currentVersion = newVersion;
  lastSyncedAt = Date.now();
  const list = catalogItems.map((x) => x.p);
  for (const fp of fetched) {
    if (!fp?.id) continue;
    const idx = list.findIndex((p) => p.id === fp.id);
    if (idx < 0) list.unshift(fp);
    else list[idx] = fp;
  }
  buildIndexes(list);
  writeStoredCatalog({ items: list, version: currentVersion, syncedAt: lastSyncedAt }).catch(() => {});
  notify();
}

export function isCatalogReady(): boolean {
  return catalogItems.length > 0;
}

export function findCatalogBarcodeLocal(code: string): Product | null {
  const clean = (code || '').trim();
  if (!clean) return null;
  const direct = byBarcode.get(clean);
  if (direct) return direct;
  if (clean.length === 12) {
    const ean = byBarcode.get('0' + clean);
    if (ean) return ean;
  } else if (clean.length === 13 && clean.startsWith('0')) {
    const upc = byBarcode.get(clean.slice(1));
    if (upc) return upc;
  }
  return null;
}

export function searchCatalogLocal(query: string, limit = 30): Product[] {
  const q = (query || '').trim();
  if (!q || catalogItems.length === 0) return [];
  const qn = normSearch(q);
  const qLower = q.toLowerCase();

  const scored: { s: number; p: Product }[] = [];
  const seen = new Set<string>();

  const exactBc = findCatalogBarcodeLocal(q);
  if (exactBc) {
    seen.add(exactBc.id);
    scored.push({ s: 6.5, p: exactBc });
  }
  if (/^\d+$/.test(q)) {
    const exactPlu = byPlu.get(q);
    if (exactPlu && !seen.has(exactPlu.id)) {
      seen.add(exactPlu.id);
      scored.push({ s: 6.0, p: exactPlu });
    }
  }

  const qWords = qn.split(' ').filter((w) => w.length >= 2);
  const qToks = qn.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean);
  const qPhon = toPhonetic(qn);
  for (const item of catalogItems) {
    const id = item.p.id;
    if (seen.has(id)) continue;

    if (q.length >= 4 && item.bcs.some((bc) => bc.includes(q))) {
      seen.add(id);
      scored.push({ s: 4.5, p: item.p });
      continue;
    }
    if (q.length >= 3 && item.skuLower && item.skuLower === qLower) {
      seen.add(id);
      scored.push({ s: 4.4, p: item.p });
      continue;
    }
    if (qn && item.norm.includes(qn)) {
      seen.add(id);
      const sc = item.norm === qn ? 5.2 : item.norm.startsWith(qn) ? 4.3 : 3.6;
      scored.push({ s: sc, p: item.p });
    } else if (qToks.length > 1 && qToks.every((qw) => item.tokens.some((nt) => nt.startsWith(qw) || (qw.length >= 3 && nt.includes(qw))))) {
      seen.add(id);
      scored.push({ s: 3.3, p: item.p });
    } else if (qWords.length > 1 && qWords.every((w) => item.norm.includes(w))) {
      seen.add(id);
      scored.push({ s: 3.1, p: item.p });
    } else if (qPhon.length >= 3 && item.phonetic.includes(qPhon)) {
      seen.add(id);
      scored.push({ s: 2.8, p: item.p });
    }
  }

  if (scored.length < 6 && qn.length >= 3) {
    for (const item of catalogItems) {
      if (seen.has(item.p.id)) continue;
      const sc = fuzzyMatchScore(qn, item.norm);
      if (sc > 0) {
        seen.add(item.p.id);
        scored.push({ s: sc, p: item.p });
      }
    }
  }

  scored.sort((a, b) => {
    const diff = b.s - a.s;
    if (Math.abs(diff) > 0.3) return diff;
    return b.p.stock - a.p.stock || diff;
  });

  return scored.slice(0, limit).map((x) => x.p);
}

export function getLowStockCatalogLocal(
  opts: { maxThreshold?: number; onlyBitoLimit?: boolean; limit?: number } = {}
): { items: Product[]; zeroCount: number; low5Count: number; bitoLimitCount: number } {
  const { maxThreshold = 5, onlyBitoLimit = false, limit = 150 } = opts;
  let zeroCount = 0;
  let low5Count = 0;
  let bitoLimitCount = 0;
  const hits: Product[] = [];

  for (const { p } of catalogItems) {
    const s = Number(p.stock || 0);
    const minS = Number(p.min_stock || 0);
    if (s <= 0) zeroCount++;
    if (s <= 5) low5Count++;
    if (minS > 0 && s <= minS) bitoLimitCount++;

    if (onlyBitoLimit) {
      if (minS > 0 && s <= minS) hits.push(p);
    } else if (s <= maxThreshold) {
      hits.push(p);
    }
  }

  hits.sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));
  return { items: hits.slice(0, limit), zeroCount, low5Count, bitoLimitCount };
}

const KNOWN_BITO_HIDDEN_PLUS: Record<number, string> = {
  25: 'Sirniy palochka',
  33: 'Rizo Rizq',
  105: 'Bruni Mini Keks 40Gr',
  393: 'Bito ERP (PLU 393)',
  396: 'Bito ERP (PLU 396)',
  397: 'Deya vafli kg',
  398: 'Pomidor arzon',
  800: 'Tvarogli',
};

export function findCatalogPluLocal(plu: string, excludeProductId = ''): Product | null {
  const clean = String(plu || '').trim();
  if (!clean) return null;
  for (const item of catalogItems) {
    if (excludeProductId && item.p.id === excludeProductId) continue;
    if ((item.p.plu || '').trim() === clean) return item.p;
  }
  return null;
}

export function findUsedPluNameLocal(plu: string, excludeProductId = ''): string | null {
  const found = findCatalogPluLocal(plu, excludeProductId);
  if (found) return found.name;
  const clean = String(plu || '').trim();
  if (/^\d+$/.test(clean) && KNOWN_BITO_HIDDEN_PLUS[Number(clean)]) {
    return KNOWN_BITO_HIDDEN_PLUS[Number(clean)];
  }
  return null;
}

export function getFreePlusLocal(count = 5, extraUsed: string[] = [], excludeProductId = ''): string[] {
  const used = new Set<number>(Object.keys(KNOWN_BITO_HIDDEN_PLUS).map(Number));
  let maxUsed = 800;
  for (const item of catalogItems) {
    if (excludeProductId && item.p.id === excludeProductId) continue;
    const pl = (item.p.plu || '').trim();
    if (/^\d+$/.test(pl)) {
      const n = Number(pl);
      used.add(n);
      if (n > maxUsed) maxUsed = n;
    }
  }
  const extraSet = new Set<number>();
  for (const raw of extraUsed) {
    const s = String(raw || '').trim();
    if (/^\d+$/.test(s)) extraSet.add(Number(s));
  }
  const sorted = [...used].filter((n) => n > 0).sort((a, b) => a - b);
  let tail = 0;
  for (const n of sorted) {
    if (n - tail <= 50) tail = n;
    else break;
  }
  const free: string[] = [];
  for (let n = tail + 1; n <= Math.max(tail + count + 100, maxUsed + count + 50); n++) {
    if (!used.has(n) && !extraSet.has(n)) {
      free.push(String(n));
      if (free.length >= count) break;
    }
  }
  return free;
}

export function getCatalogStatus(): CatalogStatus {
  return {
    count: catalogItems.length,
    ready: catalogItems.length > 0,
    syncing: isSyncing,
    syncedAt: lastSyncedAt,
    version: currentVersion,
  };
}

export function useCatalogStatus(): CatalogStatus {
  const [status, setStatus] = useState<CatalogStatus>(getCatalogStatus);
  useEffect(() => {
    const update = () => setStatus(getCatalogStatus());
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);
  return status;
}

export function suggestCategoriesForName(
  name: string,
  categories: { id: string; name: string }[],
  limit = 4
): { id: string; name: string; count: number }[] {
  const qn = normSearch(name);
  if (!qn || qn.length < 2 || !categories.length) return [];
  const catById = new Map(categories.map((c) => [c.id, c]));
  const scores = new Map<string, { score: number; count: number }>();

  const qWords = fuzzyTokens(qn).coreToks;
  for (const c of categories) {
    const cn = normSearch(c.name);
    if (!cn) continue;
    let sc = 0;
    if (cn.includes(qn) || qn.includes(cn)) sc = 6;
    else if (qWords.some((w) => w.length >= 3 && cn.includes(w))) sc = 3.5;
    if (sc > 0) scores.set(c.id, { score: sc, count: 1 });
  }

  for (const item of catalogItems) {
    const cid = item.p.category_id;
    if (!cid || !catById.has(cid)) continue;
    let sc = 0;
    if (item.norm.includes(qn)) sc = 4;
    else if (qWords.length) {
      let hits = 0;
      for (const w of qWords) {
        if (w.length >= 2 && item.norm.includes(w)) hits++;
      }
      if (hits > 0) sc = (hits / qWords.length) * 3;
      else {
        const fs = fuzzyMatchScore(qn, item.norm);
        if (fs >= 1.5) sc = fs * 0.8;
      }
    }
    if (sc > 0) {
      const prev = scores.get(cid) || { score: 0, count: 0 };
      prev.score += sc;
      prev.count += 1;
      scores.set(cid, prev);
    }
  }

  return [...scores.entries()]
    .map(([id, v]) => ({ id, name: catById.get(id)!.name, score: v.score, count: v.count }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ id, name: cname, count }) => ({ id, name: cname, count }));
}

export function suggestSuppliersForContext(
  opts: {
    productIds?: string[];
    directSupplierIds?: string[];
    categoryIds?: string[];
    names?: string[];
    suppliers: { id: string; name: string }[];
  },
  limit = 4
): {
  suggested: { id: string; name: string }[];
  orderedSuppliers: { id: string; name: string; suggested: boolean }[];
} {
  const { productIds = [], directSupplierIds = [], categoryIds = [], names = [], suppliers } = opts;
  const supMap = new Map(suppliers.map((s) => [s.id, s]));
  const scores = new Map<string, number>();

  const bump = (sid: string, w: number) => {
    if (!sid || !supMap.has(sid)) return;
    scores.set(sid, (scores.get(sid) || 0) + w);
  };

  for (const sid of directSupplierIds) bump(sid, 12);

  for (const pid of productIds) {
    const p = byId.get(pid);
    if (p?.supplier_ids?.length) {
      for (const sid of p.supplier_ids) bump(sid, 10);
    }
  }

  const catSet = new Set(categoryIds.filter(Boolean));
  if (catSet.size > 0) {
    for (const item of catalogItems) {
      if (catSet.has(item.p.category_id) && item.p.supplier_ids?.length) {
        for (const sid of item.p.supplier_ids) bump(sid, 2);
      }
    }
  }

  const nameTokens = names.flatMap((n) => fuzzyTokens(normSearch(n)).coreToks).filter((w) => w.length >= 3);
  if (nameTokens.length > 0 && scores.size < limit) {
    for (const item of catalogItems) {
      if (!item.p.supplier_ids?.length) continue;
      if (nameTokens.some((w) => item.norm.includes(w))) {
        for (const sid of item.p.supplier_ids) bump(sid, 1.5);
      }
    }
  }

  const suggestedIds = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
  const sugSet = new Set(suggestedIds);
  const suggested = suggestedIds.map((id) => supMap.get(id)!).filter(Boolean);
  const rest = suppliers.filter((s) => !sugSet.has(s.id));

  return {
    suggested,
    orderedSuppliers: [
      ...suggested.map((s) => ({ ...s, suggested: true })),
      ...rest.map((s) => ({ ...s, suggested: false })),
    ],
  };
}
