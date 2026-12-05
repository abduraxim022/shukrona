const BITO_BASE = 'https://api.bito.uz/integration-api/integration/api/v2';

export const BITO_API_KEY = process.env.BITO_API_KEY || '';
export const ORG_ID = (process.env.BITO_ORG_ID || '').trim() || '6ad0a7e7fc250673acd1a025';
export const WAREHOUSE_ID = (process.env.BITO_WAREHOUSE_ID || '').trim() || '6ad0a823e8a06e5f36fb201c';
export const CURRENCY_ID = (process.env.BITO_CURRENCY_ID || '').trim() || '6a0c2f1eda5d468be5c14c41';
export const RESPONSIBLE_ID = (process.env.BITO_RESPONSIBLE_ID || '').trim() || '6a952ce6bbcbe784b6f8b868';
export const PRICE_ID = (process.env.BITO_PRICE_ID || '').trim() || '6a0c3166f4fa2e6276a82259';
export const PLU_FIELD_ID = '6a8a8027c6a65ff7396f2f65';

const CYR_TO_LAT = {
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

export function toLatin(text) {
  if (!text) return '';
  return [...String(text)].map((ch) => CYR_TO_LAT[ch] ?? ch).join('').trim();
}

function capitalizeFirst(text) {
  const s = toLatin(text);
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

export function findCapitalizeTargets(list) {
  const targets = [];
  for (const item of list || []) {
    const id = item._id || item.id;
    const raw = (item.name || '').trim();
    if (id && raw && /^[a-zа-яўқғҳ]/.test(raw)) {
      targets.push({ id, old: raw, new: raw[0].toUpperCase() + raw.slice(1) });
    }
  }
  return targets;
}

export function normSearch(text) {
  if (!text) return '';
  let s = toLatin(text).toLowerCase();
  for (const ch of ["'", '’', '‘', 'ʻ', '`', 'ʼ', 'ˈ', '"', '-', '_']) {
    s = s.split(ch).join('');
  }
  return s.split(/\s+/).filter(Boolean).join(' ');
}

const UNIT_STOPWORDS = new Set(['kg', 'gr', 'g', 'ml', 'l', 'litr', 'dona', 'ta', 'sht', 'up', 'pachka']);

function fuzzyTokens(normText) {
  let s = normText.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
  const allToks = s.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const coreToks = allToks.filter((w) => !UNIT_STOPWORDS.has(w) && !/^\d+$/.test(w));
  return { allToks, coreToks: coreToks.length ? coreToks : allToks };
}

function similarity(a, b) {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) / maxLen > 0.35) return 0;
  // 1D Levenshtein row for fast comparison without 2D matrix allocations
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

export function fuzzyMatchScore(qn, nameN) {
  if (!qn || !nameN) return 0;
  if (qn === nameN) return 5.0;
  if (nameN.startsWith(qn)) return 4.2;
  if (nameN.includes(qn)) return 3.6;
  const qWords = qn.split(' ').filter((w) => w.length >= 2);
  if (qWords.length && qWords.every((w) => nameN.includes(w))) return 3.0;

  const { allToks: qAll, coreToks: qCore } = fuzzyTokens(qn);
  const { allToks: nAll, coreToks: nCore } = fuzzyTokens(nameN);
  if (!qCore.length || !nCore.length) return 0;

  const matchedScores = [];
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

// ── HTTP helpers ──
function headers() {
  return { 'api-key': BITO_API_KEY, 'Content-Type': 'application/json' };
}

function formatBitoErr(status, data) {
  const msg = data?.message ? String(data.message) : '';
  const rawExtra = data?.data ?? data?.errors ?? data?.error ?? '';
  let extra = '';
  if (typeof rawExtra === 'string') extra = rawExtra;
  else if (rawExtra && typeof rawExtra === 'object') {
    try { extra = JSON.stringify(rawExtra); } catch { extra = String(rawExtra); }
  }
  return `Bito ${status}: ${[msg, extra].filter(Boolean).join(' — ')}`;
}

export async function bitoPost(path, body) {
  const res = await fetch(`${BITO_BASE}${path}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatBitoErr(res.status, data));
  }
  return data;
}

export async function bitoGet(path) {
  const res = await fetch(`${BITO_BASE}${path}`, { headers: headers() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatBitoErr(res.status, data));
  }
  return data;
}

export async function bitoPut(path, body) {
  const res = await fetch(`${BITO_BASE}${path}`, {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatBitoErr(res.status, data));
  }
  return data;
}

export async function bitoDelete(path) {
  const res = await fetch(`${BITO_BASE}${path}`, { method: 'DELETE', headers: headers() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatBitoErr(res.status, data));
  }
  return data;
}

export async function deleteProduct(productId) {
  const res = await bitoDelete(`/product/delete/${productId}`);
  removeCachedProduct(productId);
  return res;
}

// ── Caches ──
let categoriesCache = [];
let categoriesCacheTs = 0;
let suppliersCache = [];
let suppliersCacheTs = 0;
let unitsCache = [];
let warehousesCache = {};
let priceIdsCache = {};
let paymentMethodsCache = [];
let paymentMethodsCacheTs = 0;
let cashboxesCache = [];
let cashboxesCacheTs = 0;
let itemIncomePaymentTypeId = '';
let productsCache = [];
let productsCacheTs = 0;
let productsFetchPromise = null;
const productsById = new Map();
const productsByBarcode = new Map();
const productsByPlu = new Map();
const productDetailsCache = new Map(); // pid -> { cost, sell, extraSupplier, supChecked, costChecked, ts }

let allPricesMap = new Map(); // pid -> { cost, sell }
let allPricesTs = 0;
let allPricesComplete = false;
let allPricesFetchPromise = null;
const WRITE_OVERLAY_TTL_MS = 90_000;
const recentWriteOverlay = new Map();
const serverBootId = Date.now().toString(36);
let catalogSeq = 1;

function getWriteOverlay(productId) {
  if (!productId) return null;
  const ov = recentWriteOverlay.get(productId);
  if (!ov) return null;
  if (Date.now() > ov.expiresAt) {
    recentWriteOverlay.delete(productId);
    return null;
  }
  return ov;
}

function recordWriteOverlay(productId, patch = {}) {
  if (!productId) return null;
  const prev = getWriteOverlay(productId) || {};
  const next = { ...prev, ...patch, expiresAt: Date.now() + WRITE_OVERLAY_TTL_MS };
  recentWriteOverlay.set(productId, next);
  return next;
}

function setProductMainWarehouseStock(prod, targetTotal) {
  if (!prod || !Number.isFinite(targetTotal)) return;
  const amt = Math.max(0, Math.round(targetTotal * 1000) / 1000);
  if (WAREHOUSE_ID) {
    if (!prod._warehouses || typeof prod._warehouses !== 'object' || Array.isArray(prod._warehouses)) {
      prod._warehouses = {};
    }
    const otherSum = Object.entries(prod._warehouses)
      .filter(([wid]) => wid !== WAREHOUSE_ID)
      .reduce((s, [, w]) => s + Number(w?.amount || w?.quantity || w?.stock || 0), 0);
    const newMain = Math.max(0, Math.round((amt - otherSum) * 1000) / 1000);
    prod._warehouses[WAREHOUSE_ID] = { ...(prod._warehouses[WAREHOUSE_ID] || {}), amount: newMain };
  }
  if (Array.isArray(prod.warehouses) && prod.warehouses.length) {
    const targetWh = prod.warehouses.find((x) => (x.warehouse_id || x.warehouse?._id) === WAREHOUSE_ID) || prod.warehouses[0];
    const otherSum = prod.warehouses
      .filter((w) => w !== targetWh)
      .reduce((s, w) => s + Number(w?.amount || w?.quantity || w?.stock || 0), 0);
    if (targetWh) targetWh.amount = Math.max(0, Math.round((amt - otherSum) * 1000) / 1000);
  }
  prod.amount = amt;
}

// Guard cached docs against Bito's 2-17s async purchase/write-off settlement lag
function applyWriteOverlayToProduct(prod) {
  if (!prod) return prod;
  const pid = prod._id || prod.id || '';
  const ov = getWriteOverlay(pid);
  if (!ov) return prod;
  const curStock = extractStock(prod);
  if (ov.exactStock !== undefined && ov.exactStock !== null) {
    if (Math.abs(curStock - ov.exactStock) > 0.0001) {
      setProductMainWarehouseStock(prod, ov.exactStock);
    }
  } else if (ov.minStock !== undefined && ov.minStock !== null) {
    if (curStock + 0.0001 < ov.minStock) {
      setProductMainWarehouseStock(prod, ov.minStock);
    }
  }
  if (ov.supplierId) {
    const curIds = Array.isArray(prod.supplier_ids) ? prod.supplier_ids : [];
    if (!curIds.includes(ov.supplierId)) {
      prod.supplier_ids = [...curIds, ov.supplierId];
    }
  }
  return prod;
}

export function getCatalogVersion() {
  return `${serverBootId}-${catalogSeq}`;
}

export function getPricesQuick(productId) {
  const base = allPricesMap.get(productId) || { cost: 0, sell: 0 };
  const ov = getWriteOverlay(productId);
  if (!ov) return base;
  return {
    cost: ov.cost > 0 ? ov.cost : base.cost,
    sell: ov.sell > 0 ? ov.sell : base.sell,
  };
}

export function getCachedProductById(productId) {
  return productsById.get(productId) || null;
}

export function bumpCatalogVersion() {
  catalogSeq++;
  invalidateAnalyticsCache();
}

async function _refreshProductWithRaw(productId) {
  if (!productId) return { doc: null, rawStock: null };
  productDetailsCache.delete(productId);
  const ov = getWriteOverlay(productId);
  const prevPrice = allPricesMap.get(productId) || { cost: 0, sell: 0 };
  const [prodRes, det] = await Promise.all([
    bitoGet(`/product/get-by-id/${productId}`).catch(() => null),
    getProductPricesAndSupplier(productId, false, true).catch(() => prevPrice),
  ]);
  const fresh = prodRes?.data || null;
  const rawStock = fresh ? extractStock(fresh) : null;
  const cost = (ov?.cost > 0 ? ov.cost : 0) || Number(det?.cost || 0) || prevPrice.cost || 0;
  const sell = (ov?.sell > 0 ? ov.sell : 0) || Number(det?.sell || 0) || prevPrice.sell || 0;
  if (cost > 0 || sell > 0) {
    allPricesMap.set(productId, { cost, sell });
  }
  if (fresh) {
    upsertCachedProduct(fresh);
  } else {
    bumpCatalogVersion();
  }
  return { doc: productsById.get(productId) || fresh || null, rawStock };
}

export async function refreshProductById(productId) {
  const { doc } = await _refreshProductWithRaw(productId);
  return doc;
}

function indexProduct(it) {
  if (!it) return;
  applyWriteOverlayToProduct(it);
  const pid = it._id || it.id || '';
  it._norm = normSearch(it.name || '');
  const codes = [];
  if (it.barcode) codes.push(String(it.barcode).trim());
  if (Array.isArray(it.barcodes)) {
    for (const b of it.barcodes) {
      const bc = typeof b === 'string' ? b.trim() : String(b?.barcode || '').trim();
      if (bc && !codes.includes(bc)) codes.push(bc);
    }
  }
  it._bc = codes[0] || '';
  it._bcs = codes;
  it._plu = extractPlu(it);
  if (pid) productsById.set(pid, it);
  for (const bc of codes) {
    if (bc) productsByBarcode.set(bc, it);
  }
  if (it._plu && !productsByPlu.has(it._plu)) {
    productsByPlu.set(it._plu, it);
  }
}

function rebuildProductIndexes(list) {
  productsById.clear();
  productsByBarcode.clear();
  productsByPlu.clear();
  for (const it of list) indexProduct(it);
}

export function upsertCachedProduct(prod) {
  if (!prod) return;
  const pid = prod._id || prod.id || '';
  if (!pid) return;
  indexProduct(prod);
  if (productsCache.length) {
    const idx = productsCache.findIndex((p) => (p._id || p.id) === pid);
    if (idx >= 0) productsCache[idx] = prod;
    else productsCache.unshift(prod);
  }
  productDetailsCache.delete(pid);
  bumpCatalogVersion();
}

export function removeCachedProduct(productId) {
  if (!productId) return;
  const existing = productsById.get(productId);
  if (existing) {
    for (const bc of existing._bcs || []) productsByBarcode.delete(bc);
    if (existing._plu && productsByPlu.get(existing._plu) === existing) productsByPlu.delete(existing._plu);
  }
  productsById.delete(productId);
  if (productsCache.length) {
    productsCache = productsCache.filter((p) => (p._id || p.id) !== productId);
  }
  productDetailsCache.delete(productId);
  allPricesMap.delete(productId);
  recentWriteOverlay.delete(productId);
  bumpCatalogVersion();
}

export function invalidateProductsCache(hard = false) {
  if (hard) {
    productsCacheTs = 0;
    allPricesTs = 0;
    productDetailsCache.clear();
  } else {
    // Trigger background refresh on next read without stalling interactive searches
    if (productsCacheTs > 0) productsCacheTs = Math.min(productsCacheTs, Date.now() - 181_000);
    if (allPricesTs > 0) allPricesTs = Math.min(allPricesTs, Date.now() - 181_000);
  }
}

export async function getUnits() {
  if (unitsCache.length) return unitsCache;
  unitsCache = (await bitoGet('/units-of-measure/get-all')).data || [];
  return unitsCache;
}

export async function getAllowedUnits() {
  const all = await getUnits();
  const pick = (fn) => all.find(fn);
  const dona = pick((u) => ['piece', 'pcs'].includes(String(u.system_code || '').toLowerCase()) || normSearch(u.name) === 'dona' || normSearch(u.short_name) === 'dona');
  const kg = pick((u) => String(u.system_code || '').toLowerCase() === 'kilogram' || normSearch(u.name) === 'kg' || normSearch(u.short_name) === 'kg');
  return [dona, kg].filter(Boolean);
}

export function unitMap(units) {
  const map = {};
  for (const u of units) {
    for (const k of [u.name || '', u.short_name || '']) {
      if (k) map[k.toLowerCase()] = u._id || u.id;
    }
  }
  return map;
}

export async function getCategories(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && categoriesCache.length && now - categoriesCacheTs < 60_000) return categoriesCache;
  const d = await bitoPost('/category/get-paging', { page: 1, limit: 200 });
  categoriesCache = d?.data?.data || [];
  categoriesCacheTs = Date.now();
  return categoriesCache;
}

export async function getSuppliers(search = '', forceRefresh = false) {
  if (search) {
    const d = await bitoPost('/supplier/get-paging', { page: 1, limit: 200, search });
    return d?.data?.data || [];
  }
  const now = Date.now();
  if (!forceRefresh && suppliersCache.length && now - suppliersCacheTs < 60_000) return suppliersCache;
  const all = [];
  let page = 1;
  while (true) {
    const d = await bitoPost('/supplier/get-paging', { page, limit: 200 });
    const batch = d?.data?.data || [];
    const total = Number(d?.data?.total || batch.length);
    all.push(...batch);
    if (!batch.length || all.length >= total || page >= 10) break;
    page++;
  }
  suppliersCache = all;
  suppliersCacheTs = Date.now();
  return all;
}

export async function getWarehousesMap() {
  if (Object.keys(warehousesCache).length) return warehousesCache;
  const list = (await bitoPost('/warehouse/get-all', {})).data || [];
  const map = {};
  for (const w of list) {
    const wid = w._id || w.id;
    if (wid) map[wid] = w.name || wid;
  }
  warehousesCache = map;
  return map;
}

export async function getPriceIds() {
  if (Object.keys(priceIdsCache).length) return priceIdsCache;
  const list = (await bitoGet('/price/get-all')).data || [];
  const res = {};
  for (const p of list) {
    const pid = p._id || p.id;
    const pname = (p.name || '').toLowerCase();
    const ptype = (p.type || '').toLowerCase();
    if (ptype === 'income' || ['tannarx', 'kelish', 'zakup', 'cost', 'приход'].some((w) => pname.includes(w))) res.tannarx = pid;
    else if (ptype === 'sale' || ['sotuv', 'sotish', 'rozn', 'продаж', 'asosiy'].some((w) => pname.includes(w))) res.sotuv = pid;
  }
  if (!res.tannarx && PRICE_ID) res.tannarx = PRICE_ID;
  if (!res.sotuv && list.length) {
    for (const p of list) {
      const pid = p._id || p.id;
      if (pid !== res.tannarx) { res.sotuv = pid; break; }
    }
  }
  priceIdsCache = res;
  return res;
}

const purchaseSupplierCache = new Map();

export async function getAllPricesCached(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && allPricesTs > 0) {
    if (now - allPricesTs > 180_000 && !allPricesFetchPromise) {
      refreshAllPrices().catch(() => {});
    }
    return allPricesMap;
  }
  return refreshAllPrices();
}

async function refreshAllPrices() {
  if (allPricesFetchPromise) return allPricesFetchPromise;
  allPricesFetchPromise = (async () => {
    try {
      const pids = await getPriceIds();
      const first = await bitoPost('/price/items/get-paging', { page: 1, limit: 200, organization_id: ORG_ID });
      const batch1 = first?.data?.data || [];
      const total = Number(first?.data?.total || batch1.length);
      const rows = [...batch1];
      const maxPages = Math.min(100, Math.ceil(total / 200));
      if (maxPages >= 2) {
        const rest = await Promise.all(
          Array.from({ length: maxPages - 1 }, (_, i) =>
            bitoPost('/price/items/get-paging', { page: i + 2, limit: 200, organization_id: ORG_ID })
              .then((r) => r?.data?.data || [])
              .catch(() => [])
          )
        );
        for (const b of rest) rows.push(...b);
      }
      const nextMap = new Map();
      for (const row of rows) {
        const prodId = row.product_id || row.product?._id || '';
        if (!prodId) continue;
        const rpid = row.price_id || row.price?._id || '';
        const amt = Number(row.amount || 0);
        const prev = nextMap.get(prodId) || { cost: 0, sell: 0 };
        if (rpid === pids.tannarx) prev.cost = amt;
        else if (rpid === pids.sotuv) prev.sell = amt;
        nextMap.set(prodId, prev);
      }
      for (const [ovPid] of recentWriteOverlay.entries()) {
        const ov = getWriteOverlay(ovPid);
        if (ov && (ov.cost > 0 || ov.sell > 0)) {
          const cur = nextMap.get(ovPid) || { cost: 0, sell: 0 };
          nextMap.set(ovPid, {
            cost: ov.cost > 0 ? ov.cost : cur.cost,
            sell: ov.sell > 0 ? ov.sell : cur.sell,
          });
        }
      }
      allPricesMap = nextMap;
      allPricesComplete = total <= maxPages * 200;
      allPricesTs = Date.now();
      bumpCatalogVersion();
      return allPricesMap;
    } catch {
      return allPricesMap;
    } finally {
      allPricesFetchPromise = null;
    }
  })();
  return allPricesFetchPromise;
}

export async function getProductPricesAndSupplier(productId, needSupplier = false, needCostFallback = true) {
  const ov = getWriteOverlay(productId);
  const cached = productDetailsCache.get(productId);
  if (
    cached &&
    Date.now() - cached.ts < 300_000 &&
    (!needSupplier || cached.supChecked) &&
    (!needCostFallback || cached.costChecked)
  ) {
    return {
      cost: ov?.cost > 0 ? ov.cost : cached.cost,
      sell: ov?.sell > 0 ? ov.sell : cached.sell,
      extraSupplier: cached.extraSupplier,
    };
  }

  let cost = ov?.cost > 0 ? ov.cost : 0;
  let sell = ov?.sell > 0 ? ov.sell : 0;
  let extraSupplier = cached?.extraSupplier || '';
  try {
    const pricesMap = await getAllPricesCached();
    const mapped = pricesMap.get(productId);
    if (mapped) {
      cost = mapped.cost || cost;
      sell = mapped.sell || sell;
    }
    if (!mapped || (needCostFallback && cost === 0)) {
      const pids = await getPriceIds();
      const priceRes = await bitoPost('/price/items/get-paging', {
        page: 1,
        limit: 10,
        organization_id: ORG_ID,
        product_id: productId,
      }).catch(() => ({}));
      for (const row of priceRes?.data?.data || []) {
        const rpid = row.price_id || row.price?._id || '';
        const amt = Number(row.amount || 0);
        if (rpid === pids.tannarx && amt > 0) cost = amt;
        else if (rpid === pids.sotuv && amt > 0) sell = amt;
      }
      if (cost > 0 || sell > 0) {
        const prev = allPricesMap.get(productId) || { cost: 0, sell: 0 };
        allPricesMap.set(productId, { cost: cost || prev.cost, sell: sell || prev.sell });
      }
    }

    const wantStockQuery = (needCostFallback && cost === 0) || needSupplier;
    if (wantStockQuery) {
      const stockRes = await bitoPost('/product-stock/get-paging', {
        page: 1,
        limit: 5,
        product_id: productId,
      }).catch(() => ({}));
      const stockRows = stockRes?.data?.data || [];
      for (const srow of stockRows) {
        if (cost === 0) {
          const c = Number(srow.cost || srow.initial_cost || 0);
          if (c > 0) cost = c;
        }
        if (needSupplier && !extraSupplier && srow.purchase_id) {
          const purId = srow.purchase_id;
          if (purchaseSupplierCache.has(purId)) {
            extraSupplier = purchaseSupplierCache.get(purId);
          } else {
            try {
              const pur = (await bitoGet(`/purchase/get-by-id/${purId}`)).data || {};
              const sname = pur.supplier?.name || '';
              purchaseSupplierCache.set(purId, sname);
              extraSupplier = sname;
            } catch {}
          }
        }
      }
    }
  } catch {}

  if (ov) {
    if (ov.cost > 0) cost = ov.cost;
    if (ov.sell > 0) sell = ov.sell;
  }

  productDetailsCache.set(productId, {
    cost,
    sell,
    extraSupplier,
    supChecked: needSupplier || Boolean(cached?.supChecked),
    costChecked: needCostFallback || Boolean(cached?.costChecked),
    ts: Date.now(),
  });
  return { cost, sell, extraSupplier };
}

export async function getProductPrices(productId) {
  const { cost, sell } = await getProductPricesAndSupplier(productId, false, true);
  return { cost, sell };
}

async function fetchAllProductsFresh() {
  if (productsFetchPromise) return productsFetchPromise;
  productsFetchPromise = (async () => {
    try {
      const first = await bitoPost('/product/get-paging', { page: 1, limit: 200 });
      const batch1 = first?.data?.data || [];
      const total = Number(first?.data?.total || batch1.length);
      const all = [...batch1];
      const pages = Math.min(100, Math.ceil(total / 200));
      if (pages >= 2) {
        const rest = await Promise.all(
          Array.from({ length: pages - 1 }, (_, i) =>
            bitoPost('/product/get-paging', { page: i + 2, limit: 200 }).then((r) => r?.data?.data || []).catch(() => [])
          )
        );
        for (const b of rest) all.push(...b);
      }
      const seenPids = new Set(all.map((p) => p._id || p.id).filter(Boolean));
      for (const [ovPid] of recentWriteOverlay.entries()) {
        const ov = getWriteOverlay(ovPid);
        if (ov?.rawProduct && !seenPids.has(ovPid)) {
          all.unshift(ov.rawProduct);
          seenPids.add(ovPid);
        }
      }
      rebuildProductIndexes(all);
      productsCache = all;
      productsCacheTs = Date.now();
      bumpCatalogVersion();
      return all;
    } finally {
      productsFetchPromise = null;
    }
  })();
  return productsFetchPromise;
}

export async function getAllProductsCached(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && productsCache.length) {
    if (now - productsCacheTs > 180_000 && !productsFetchPromise) {
      fetchAllProductsFresh().catch(() => {});
    }
    return productsCache;
  }
  return fetchAllProductsFresh();
}

export function extractStock(item) {
  const whMap = item._warehouses;
  if (whMap && typeof whMap === 'object' && !Array.isArray(whMap)) {
    const vals = Object.values(whMap);
    if (vals.length) return vals.reduce((s, w) => s + Number(w?.amount || w?.quantity || w?.stock || 0), 0);
  }
  const whs = item.warehouses;
  if (Array.isArray(whs) && whs.length) {
    return whs.reduce((s, w) => s + Number(w.amount || w.quantity || w.stock || 0), 0);
  }
  if (Array.isArray(item.organizations) && item.organizations.length) {
    const orgSum = item.organizations.reduce((s, o) => s + Number(o?.amount || 0), 0);
    if (orgSum !== 0) return orgSum;
  }
  return Number(item.amount || item.quantity || item.stock || 0);
}

export function extractStockBreakdown(item, whNames) {
  const parts = [];
  const whMap = item._warehouses;
  if (whMap && typeof whMap === 'object' && !Array.isArray(whMap)) {
    for (const [wid, w] of Object.entries(whMap)) {
      const qty = Number(w?.amount || w?.quantity || w?.stock || 0);
      if (qty !== 0) parts.push(`${whNames[wid] || 'Ombor'}: ${qty}`);
    }
    return parts.join(', ');
  }
  const whs = item.warehouses || [];
  for (const w of whs) {
    const qty = Number(w.amount || w.quantity || w.stock || 0);
    if (qty !== 0) {
      const wid = w.warehouse_id || w.warehouse?._id || '';
      parts.push(`${whNames[wid] || 'Ombor'}: ${qty}`);
    }
  }
  return parts.join(', ');
}

export function extractUnitName(item) {
  return item.measure?.short_name || item.measure?.name || 'dona';
}

export function extractMinStock(item) {
  const whMap = item?._warehouses;
  if (whMap && typeof whMap === 'object' && !Array.isArray(whMap)) {
    const w = (WAREHOUSE_ID && whMap[WAREHOUSE_ID]) || Object.values(whMap)[0];
    if (w) return Number(w.red_line || w.yellow_line || w.standard || 0);
  }
  const whs = item?.warehouses;
  if (Array.isArray(whs) && whs.length) {
    const w = whs.find((x) => (x.warehouse_id || x.warehouse?._id) === WAREHOUSE_ID) || whs[0];
    if (w) return Number(w.red_line || w.yellow_line || w.standard || 0);
  }
  return 0;
}

export function extractPlu(item) {
  for (const cf of item.custom_fields || []) {
    if (cf._id === PLU_FIELD_ID || String(cf.name || '').toLowerCase().includes('plu')) {
      const v = cf.value;
      if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
    }
  }
  return '';
}

export async function searchProducts(query, limit = 30) {
  const q = (query || '').trim();
  if (!q) return [];
  const qn = normSearch(q);
  const all = await getAllProductsCached();

  // Instant O(1) exact barcode / PLU match check first
  const exactBc = productsByBarcode.get(q);
  const exactPlu = /^\d+$/.test(q) ? productsByPlu.get(q) : null;

  const qWords = qn.split(' ').filter((w) => w.length >= 2);
  const scored = [];
  const seen = new Set();

  if (exactBc) {
    const id = exactBc._id || exactBc.id;
    seen.add(id);
    scored.push({ s: 6.5, it: exactBc });
  }
  if (exactPlu && !seen.has(exactPlu._id || exactPlu.id)) {
    const id = exactPlu._id || exactPlu.id;
    seen.add(id);
    scored.push({ s: 6.0, it: exactPlu });
  }

  // Fast pass: substring / word-inclusion / partial barcode
  for (const it of all) {
    const id = it._id || it.id;
    if (seen.has(id)) continue;
    const bc = it._bc ?? '';
    if (bc && (bc === q || (q.length >= 4 && bc.includes(q)))) {
      seen.add(id);
      scored.push({ s: bc === q ? 6.5 : 4.5, it });
      continue;
    }
    const nameNorm = it._norm ?? normSearch(it.name || '');
    if (nameNorm.includes(qn)) {
      seen.add(id);
      const sc = nameNorm === qn ? 5.2 : (nameNorm.startsWith(qn) ? 4.3 : 3.6);
      scored.push({ s: sc, it });
    } else if (qWords.length > 1 && qWords.every((w) => nameNorm.includes(w))) {
      seen.add(id);
      scored.push({ s: 3.1, it });
    }
  }

  // Fuzzy fallback pass only if fast substring search found fewer than 6 hits
  if (scored.length < 6 && qn.length >= 3) {
    for (const it of all) {
      const id = it._id || it.id;
      if (seen.has(id)) continue;
      const nameNorm = it._norm ?? normSearch(it.name || '');
      const sc = fuzzyMatchScore(qn, nameNorm);
      if (sc > 0) {
        seen.add(id);
        scored.push({ s: sc, it });
      }
    }
  }

  scored.sort((a, b) => {
    const diff = b.s - a.s;
    if (Math.abs(diff) > 0.35) return diff;
    return extractStock(b.it) - extractStock(a.it) || diff;
  });
  return scored.slice(0, limit).map((x) => x.it);
}

export async function findByBarcode(barcode) {
  const clean = String(barcode || '').trim();
  if (!clean) return null;
  await getAllProductsCached();
  const hit = productsByBarcode.get(clean);
  if (hit) return hit;
  try {
    const d = await bitoPost('/product/get-by-barcode', { barcode: clean, organization_id: ORG_ID });
    if (d?.data) {
      upsertCachedProduct(d.data);
      return d.data;
    }
  } catch {}
  return null;
}

export async function findByName(name, origName = '') {
  for (const q of [name, origName]) {
    if (!q) continue;
    const items = await searchProducts(q, 10);
    if (items.length) return items[0];
  }
  return null;
}

export async function findPluProducts({ query = '', limit = 60, latest = false, pluMin = null, pluMax = null } = {}) {
  const all = await getAllProductsCached();
  if (latest) {
    const byId = new Map();
    try {
      const d = await bitoPost('/product/get-paging', { page: 1, limit: 50 });
      for (const it of d?.data?.data || []) {
        const id = it._id || it.id;
        if (id) byId.set(id, it);
      }
    } catch {}
    for (const it of all) {
      const id = it._id || it.id;
      if (id && !byId.has(id)) byId.set(id, it);
    }
    return [...byId.values()]
      .filter((it) => extractPlu(it))
      .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
      .slice(0, limit);
  }

  let lo = pluMin, hi = pluMax;
  const q = (query || '').trim();
  const m = q.toLowerCase().match(/^(\d+)\s*(?:-|–|dan)\s*(\d+)(?:\s*gacha)?$/);
  if (lo === null && hi === null && m) {
    lo = Number(m[1]);
    hi = Number(m[2]);
  }
  if (lo !== null || hi !== null) {
    const a = lo ?? 0, b = hi ?? 1e9;
    const minV = Math.min(a, b), maxV = Math.max(a, b);
    return all
      .filter((it) => {
        const p = extractPlu(it);
        return /^\d+$/.test(p) && Number(p) >= minV && Number(p) <= maxV;
      })
      .sort((x, y) => Number(extractPlu(x)) - Number(extractPlu(y)))
      .slice(0, limit);
  }

  if (q && /^\d+$/.test(q)) {
    const exact = all.filter((it) => extractPlu(it) === q);
    if (exact.length) return exact;
  }
  const qn = normSearch(q);
  const pluItems = all.filter((it) => extractPlu(it));
  if (!qn) return pluItems.slice(0, limit);
  return all.filter((it) => normSearch(it.name || '').includes(qn) || extractPlu(it).includes(q)).slice(0, limit);
}

// Bito Open API omits custom_fields for a few products edited via back-api UI (_custom_fields).
// Keep these verified Bito ERP PLUs seeded so they are never falsely treated as free.
const KNOWN_BITO_HIDDEN_PLUS = {
  25: 'Sirniy palochka',
  33: 'Rizo Rizq',
  105: 'Bruni Mini Keks 40Gr',
  393: 'Bito ERP (PLU 393)',
  396: 'Bito ERP (PLU 396)',
  397: 'Deya vafli kg',
  398: 'Pomidor arzon',
  800: 'Tvarogli',
};

export function collectUsedPlus(allProducts) {
  const usedMap = new Map(Object.entries(KNOWN_BITO_HIDDEN_PLUS).map(([k, v]) => [Number(k), v]));
  let maxUsed = 800;
  for (const p of allProducts || []) {
    const pl = extractPlu(p);
    if (/^\d+$/.test(pl)) {
      const num = Number(pl);
      usedMap.set(num, p.name || '');
      if (num > maxUsed) maxUsed = num;
    }
  }
  return { usedMap, maxUsed };
}

export function findFreePluNumbers(
  usedMap,
  maxUsed,
  { count = 5, minPlu = null, maxPlu = null, extraExcluded = null } = {}
) {
  let lo = 1;
  if (minPlu !== null && minPlu !== undefined) {
    lo = Math.min(minPlu, maxPlu ?? minPlu);
  } else {
    // Advance past the dense main PLU block (ignoring detached high outliers like 800/801)
    const sorted = [...usedMap.keys()].filter((n) => n > 0).sort((a, b) => a - b);
    let tail = 0;
    for (const n of sorted) {
      if (n - tail <= 50) tail = n;
      else break;
    }
    lo = tail + 1;
  }
  const hi = maxPlu !== null && maxPlu !== undefined ? Math.max(lo, maxPlu) : Math.max(lo + count + 100, maxUsed + count + 50);
  const free = [];
  for (let n = lo; n <= hi; n++) {
    if (!usedMap.has(n) && !(extraExcluded && extraExcluded.has(n))) {
      free.push(n);
      if (free.length >= count) break;
    }
  }
  return free;
}

export async function getProductsByCategory(catId, limit = 1000) {
  try {
    const perPage = Math.min(limit, 200);
    const out = [];
    let page = 1;
    while (out.length < limit) {
      const d = await bitoPost('/product/get-paging', { page, limit: perPage, category_id: catId });
      const batch = d?.data?.data || [];
      const total = Number(d?.data?.total || batch.length);
      out.push(...batch);
      if (!batch.length || out.length >= total || page >= 15) break;
      page++;
    }
    return out.slice(0, limit);
  } catch {
    const all = await getAllProductsCached();
    return all.filter((p) => (p.category_id || p.category?._id) === catId).slice(0, limit);
  }
}

export async function getProductsBySupplier(supId, limit = 100) {
  const all = await getAllProductsCached();
  return all.filter((p) => (p.supplier_ids || []).includes(supId)).slice(0, limit);
}

export function matchCategory(aiCat, categories) {
  if (!aiCat) return null;
  const aiN = normSearch(aiCat);
  return (
    categories.find((c) => normSearch(c.name) === aiN) ||
    categories.find((c) => normSearch(c.name).includes(aiN) || aiN.includes(normSearch(c.name))) ||
    null
  );
}

export function matchSupplierByQuery(query, suppliers) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return null;
  const direct = suppliers.find((s) => (s.name || '').toLowerCase().includes(q));
  if (direct) return direct;
  const words = q.split(/\W+/).filter((w) => w.length >= 3);
  let best = null, bestScore = 0;
  for (const s of suppliers) {
    const sn = (s.name || '').toLowerCase();
    const sc = words.filter((w) => sn.includes(w)).length;
    if (sc > bestScore) { bestScore = sc; best = s; }
  }
  return bestScore > 0 ? best : null;
}

let lastAssignedSku = 0;

async function getNextSku(bumpMin = 0) {
  const all = await getAllProductsCached();
  const used = new Set(all.map((p) => String(p.sku || '').trim()).filter(Boolean));
  let maxNum = Math.max(14540, lastAssignedSku, bumpMin);
  for (const s of used) {
    if (/^\d+$/.test(s) && s.length <= 7) maxNum = Math.max(maxNum, Number(s));
  }
  let cand = maxNum + 1;
  while (used.has(String(cand)) && cand <= 9999999) cand++;
  lastAssignedSku = cand;
  return String(cand);
}

export async function createProduct({ name, barcode = '', unitId, purchasePrice = 0, sellingPrice = 0, categoryId = null, plu = '' }) {
  const cleanName = capitalizeFirst(name);
  if (!cleanName) throw new Error("Mahsulot nomi bo'sh");

  const cleanBc = String(barcode || '').trim();
  const cleanPlu = String(plu || '').trim();

  await getAllProductsCached();
  if (cleanBc) {
    const existingBc = productsByBarcode.get(cleanBc) || (await findByBarcode(cleanBc));
    if (existingBc) {
      throw new Error(`"${cleanName}": shtrix-kod (${cleanBc}) allaqachon "${existingBc.name}" mahsulotida mavjud`);
    }
  }
  if (cleanPlu && productsByPlu.has(cleanPlu)) {
    throw new Error(`"${cleanName}": PLU (${cleanPlu}) allaqachon "${productsByPlu.get(cleanPlu).name}" da band`);
  }

  let resolvedUnitId = unitId;
  if (!resolvedUnitId) {
    const units = await getUnits();
    const umap = unitMap(units);
    resolvedUnitId = umap.dona || umap['шт'] || units[0]?._id || units[0]?.id || '';
  }
  if (!resolvedUnitId) throw new Error("O'lchov birligi topilmadi");

  const pids = await getPriceIds();
  const costVal = Math.max(0, Number(purchasePrice) || 0);
  const sellVal = Math.max(0, Number(sellingPrice) || 0);
  const pricesArr = [];
  if (pids.tannarx && costVal > 0) pricesArr.push({ price_id: pids.tannarx, amount: costVal });
  if (pids.sotuv && sellVal > 0) pricesArr.push({ price_id: pids.sotuv, amount: sellVal });

  const payload = {
    name: cleanName,
    sku: await getNextSku(),
    measure_id: resolvedUnitId,
    barcode: cleanBc,
    barcodes: cleanBc ? [{ barcode: cleanBc, is_active: true }] : [],
    is_product: true,
    is_semi_product: false,
    is_material: false,
    is_marked: false,
    organizations: ORG_ID ? [{
      organization_id: ORG_ID,
      is_available: true,
      is_available_for_sale: true,
      ...(pricesArr.length ? { prices: pricesArr } : {}),
    }] : [],
  };
  if (categoryId) payload.category_id = categoryId;
  if (cleanPlu) {
    payload.custom_fields = [{ _id: PLU_FIELD_ID, value: /^\d+$/.test(cleanPlu) ? Number(cleanPlu) : cleanPlu }];
  }

  let created;
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      created = (await bitoPost('/product/create', payload)).data || {};
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      const msg = String(e.message || '').toLowerCase();
      if (msg.includes('sku')) {
        if (attempt === 0) {
          await getAllProductsCached(true).catch(() => {});
          payload.sku = await getNextSku(Number(payload.sku) + 1);
        } else if (attempt === 1) {
          payload.sku = String(Math.floor(Date.now() % 9000000) + 1000000);
        } else {
          delete payload.sku;
        }
        continue;
      }
      throw e;
    }
  }
  if (lastErr) throw lastErr;

  const cpid = created._id || created.id || '';
  if (cpid) {
    recordWriteOverlay(cpid, {
      minStock: 0,
      ...(costVal > 0 ? { cost: costVal } : {}),
      ...(sellVal > 0 ? { sell: sellVal } : {}),
      rawProduct: created,
    });
    upsertCachedProduct(created);
    allPricesMap.set(cpid, { cost: costVal, sell: sellVal });
    const full = await refreshProductById(cpid).catch(() => null);
    if (costVal > 0 || sellVal > 0) {
      const curPr = allPricesMap.get(cpid) || { cost: 0, sell: 0 };
      allPricesMap.set(cpid, { cost: costVal || curPr.cost, sell: sellVal || curPr.sell });
    }
    if (full) {
      recordWriteOverlay(cpid, { rawProduct: full });
      return full;
    }
  }
  return created;
}

export async function updateProduct(productId, { newName = null, newPlu = null, newBarcode = null, newCategoryId = null, newCost = null, newSell = null } = {}) {
  const cur = (await bitoGet(`/product/get-by-id/${productId}`)).data;
  if (!cur) throw new Error('Mahsulot Bito.uz da topilmadi');

  const updatingPrice = newCost !== null || newSell !== null;
  const pids = updatingPrice ? await getPriceIds() : {};
  const curPrices = updatingPrice ? await getProductPrices(productId) : { cost: 0, sell: 0 };

  const cAmt = newCost !== null ? Number(newCost) : curPrices.cost;
  const sAmt = newSell !== null ? Number(newSell) : curPrices.sell;

  const orgList = Array.isArray(cur.organizations) ? [...cur.organizations] : [];
  let seenMainOrg = false;
  const orgs = orgList.map((o) => {
    const entry = {
      organization_id: o.organization_id,
      is_available: Boolean(o.is_available ?? true),
      is_available_for_sale: Boolean(o.is_available_for_sale ?? true),
      max_stock: o.max_stock || 0,
      yellow_line: o.yellow_line || 0,
      red_line: o.red_line || 0,
      standard: o.standard || 0,
    };
    if (o.organization_id === ORG_ID) {
      seenMainOrg = true;
      if (updatingPrice) {
        const pricesArr = [];
        if (pids.tannarx && (cAmt > 0 || newCost !== null)) pricesArr.push({ price_id: pids.tannarx, amount: cAmt });
        if (pids.sotuv && (sAmt > 0 || newSell !== null)) pricesArr.push({ price_id: pids.sotuv, amount: sAmt });
        if (pricesArr.length) entry.prices = pricesArr;
      } else if (Array.isArray(o.prices) && o.prices.length) {
        entry.prices = o.prices;
      }
    } else if (Array.isArray(o.prices) && o.prices.length) {
      entry.prices = o.prices;
    }
    return entry;
  });

  if (updatingPrice && !seenMainOrg && ORG_ID) {
    const pricesArr = [];
    if (pids.tannarx && (cAmt > 0 || newCost !== null)) pricesArr.push({ price_id: pids.tannarx, amount: cAmt });
    if (pids.sotuv && (sAmt > 0 || newSell !== null)) pricesArr.push({ price_id: pids.sotuv, amount: sAmt });
    orgs.push({
      organization_id: ORG_ID,
      is_available: true,
      is_available_for_sale: true,
      ...(pricesArr.length ? { prices: pricesArr } : {}),
    });
  }

  const barcodeVal = newBarcode !== null ? newBarcode : (cur.barcode || '');
  const barcodesVal = newBarcode !== null ? (newBarcode ? [{ barcode: newBarcode, is_active: true }] : []) : (cur.barcodes || []);

  const payload = {
    _id: productId,
    name: newName ? toLatin(newName) : (cur.name || ''),
    sku: cur.sku || '',
    measure_id: cur.measure?._id || cur.measure_id || '',
    organizations: orgs,
    is_semi_product: Boolean(cur.is_semi_product),
    is_product: Boolean(cur.is_product ?? true),
    is_material: Boolean(cur.is_material),
    is_marked: Boolean(cur.is_marked),
    is_variant: Boolean(cur.is_variant),
    box_item: cur.box_item || 0,
    barcode: barcodeVal,
    barcodes: barcodesVal,
    supplier_ids: cur.supplier_ids || [],
  };
  const catVal = newCategoryId !== null ? newCategoryId : cur.category_id;
  if (catVal) payload.category_id = catVal;
  if (cur.warehouse_number) payload.warehouse_number = cur.warehouse_number;

  if (newPlu !== null) {
    const pluVal = /^\d+$/.test(String(newPlu).trim()) ? Number(newPlu) : String(newPlu).trim();
    const cfs = (cur.custom_fields || []).filter((cf) => cf._id).map((cf) => ({ ...cf }));
    const foundCf = cfs.find((cf) => cf._id === PLU_FIELD_ID);
    if (foundCf) foundCf.value = pluVal;
    else cfs.push({ _id: PLU_FIELD_ID, value: pluVal });
    payload.custom_fields = cfs;
  }

  const res = (await bitoPut('/product/update', payload)).data || {};
  const refetched = (await bitoGet(`/product/get-by-id/${productId}`)).data || {};
  const rawStock = refetched && (refetched._id || refetched.id) ? extractStock(refetched) : null;
  if (updatingPrice) {
    recordWriteOverlay(productId, {
      ...(cAmt > 0 ? { cost: cAmt } : {}),
      ...(sAmt > 0 ? { sell: sAmt } : {}),
      rawProduct: refetched,
    });
  } else if (refetched && (refetched._id || refetched.id)) {
    recordWriteOverlay(productId, { rawProduct: refetched });
  }
  upsertCachedProduct(refetched);
  if (updatingPrice) {
    allPricesMap.set(productId, { cost: cAmt, sell: sAmt });
    productDetailsCache.set(productId, {
      cost: cAmt,
      sell: sAmt,
      extraSupplier: '',
      supChecked: false,
      costChecked: true,
      ts: Date.now(),
    });
  }
  const pluSaved = newPlu !== null ? extractPlu(refetched) === String(newPlu).trim() : true;
  return { res, pluSaved, refetched, rawStock, cost: cAmt, sell: sAmt };
}

export async function createSupplier(name, phone = '') {
  const body = { name: toLatin(name), type: 'natural', organization_ids: [ORG_ID] };
  if (phone) body.phone_number = phone.trim();
  const res = (await bitoPost('/supplier/create', body)).data || {};
  suppliersCache = [];
  suppliersCacheTs = 0;
  return res;
}

export async function updateSupplierName(supplierId, newName) {
  return updateSupplier(supplierId, { newName });
}

export async function updateSupplier(supplierId, { newName = null, phone = null } = {}) {
  const payload = { _id: supplierId };
  if (newName !== null && String(newName).trim()) payload.name = toLatin(newName);
  if (phone !== null) payload.phone_number = String(phone).trim();
  const res = (await bitoPost('/supplier/update', payload)).data || {};
  suppliersCache = [];
  suppliersCacheTs = 0;
  bumpCatalogVersion();
  return res;
}

export async function deleteSupplier(supplierId) {
  const res = await bitoDelete(`/supplier/delete/${supplierId}`);
  suppliersCache = [];
  suppliersCacheTs = 0;
  invalidateProductsCache();
  bumpCatalogVersion();
  return res;
}

export async function createCategory(name) {
  const res = (await bitoPost('/category/create', { name: capitalizeFirst(name), organization_ids: [ORG_ID] })).data || {};
  categoriesCache = [];
  categoriesCacheTs = 0;
  return res;
}

export async function updateCategoryName(categoryId, newName) {
  const cur = (await bitoGet(`/category/get-by-id/${categoryId}`)).data || {};
  const payload = {
    _id: cur._id || categoryId,
    name: toLatin(newName),
    type: cur.type || 'product',
    is_available_for_sale: cur.is_available_for_sale !== undefined ? cur.is_available_for_sale : true,
    organization_ids: Array.isArray(cur.organization_ids) && cur.organization_ids.length ? cur.organization_ids : [ORG_ID],
  };
  if (cur.parent_id) payload.parent_id = cur.parent_id;
  if (cur.image) payload.image = cur.image;
  const res = (await bitoPut('/category/update', payload)).data || {};
  categoriesCache = [];
  categoriesCacheTs = 0;
  invalidateProductsCache();
  bumpCatalogVersion();
  return res;
}

export async function deleteCategory(categoryId) {
  const res = await bitoDelete(`/category/delete/${categoryId}`);
  categoriesCache = [];
  categoriesCacheTs = 0;
  invalidateProductsCache();
  bumpCatalogVersion();
  return res;
}

export async function getPaymentMethods(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && paymentMethodsCache.length && now - paymentMethodsCacheTs < 300_000) {
    return paymentMethodsCache;
  }
  const d = await bitoGet('/payment-method/get-all');
  const list = d?.data?.data || d?.data || [];
  paymentMethodsCache = list.filter((m) => !m.is_deleted && !m.is_archived && m.is_enabled !== false);
  paymentMethodsCacheTs = now;
  return paymentMethodsCache;
}

export async function getCashboxes(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cashboxesCache.length && now - cashboxesCacheTs < 300_000) {
    return cashboxesCache;
  }
  const d = await bitoGet('/cashbox/get-all');
  const all = (d?.data || []).filter((c) => !c.is_deleted && !c.is_archived);
  const orgBoxes = ORG_ID ? all.filter((c) => c.organization_id === ORG_ID) : all;
  const list = orgBoxes.length ? orgBoxes : all;
  // Prefer ordinary operational cashbox ('kassa') or 'main' consistently
  list.sort((a, b) => {
    const aKassa = normSearch(a.name) === 'kassa' ? 0 : a.type === 'main' ? 1 : 2;
    const bKassa = normSearch(b.name) === 'kassa' ? 0 : b.type === 'main' ? 1 : 2;
    return aKassa - bKassa;
  });
  cashboxesCache = list;
  cashboxesCacheTs = now;
  return cashboxesCache;
}

async function getItemIncomePaymentTypeId() {
  if (itemIncomePaymentTypeId) return itemIncomePaymentTypeId;
  const res = await bitoPost('/payment-type/get-all', {}).catch(() => null);
  const list = res?.data || [];
  const found = list.find((p) => p.payment_type === 'ITEM_INCOME' && !p.is_deleted)
    || list.find((p) => p.transaction_type === 'expense' && p.user_type === 'supplier' && !p.is_deleted);
  itemIncomePaymentTypeId = found?._id || found?.id || '6a0b10b5142583c466eb88ce';
  return itemIncomePaymentTypeId;
}

export async function payPurchaseExpense({ invoiceId, supplierId = '', amount, paymentMethodId, cashboxId = '' }) {
  const payAmt = Math.round(Number(amount || 0));
  if (!invoiceId || !paymentMethodId || payAmt <= 0) return null;

  const [paymentTypeId, cashboxes, supRes] = await Promise.all([
    getItemIncomePaymentTypeId(),
    getCashboxes(),
    supplierId && supplierId !== 'none' ? bitoGet(`/supplier/get-by-id/${supplierId}`).catch(() => null) : Promise.resolve(null),
  ]);

  let sid = supplierId;
  if (!sid || sid === 'none') {
    const sups = await getSuppliers();
    const noSup = sups.find((s) => normSearch(s.name) === 'taminotchisiz');
    sid = noSup?._id || noSup?.id || sups[0]?._id || '';
  }
  const personId = supRes?.data?.person?._id || supRes?.data?.person_id || sid;
  const cbId = cashboxId || cashboxes[0]?._id || cashboxes[0]?.id || '';
  if (!cbId) throw new Error('Kassa topilmadi');

  const payload = {
    invoice_id: invoiceId,
    payment_type_id: paymentTypeId,
    cashbox_id: cbId,
    payment_method_id: paymentMethodId,
    supplier_id: sid,
    person_id: personId,
    employee_id: RESPONSIBLE_ID,
    user_type: 'supplier',
    amount: payAmt,
    paid: payAmt,
    currency_id: CURRENCY_ID,
    atachments: [],
  };
  return (await bitoPost('/transaction/expense', payload)).data || {};
}

export async function reconcileInventory(items, note = 'Invertizatsiya') {
  const valid = (items || []).filter((it) => it && it.product_id && Number.isFinite(Number(it.counted)) && Number(it.counted) >= 0);
  if (!valid.length) return { adjusted_count: 0, shortage_count: 0, surplus_count: 0, unchanged_count: 0, touched_ids: [] };

  const shortages = [];
  const surpluses = [];
  const exactTargets = new Map();
  let unchanged = 0;

  // Fetch live current stock from Bito in batches of 6 so deltas are exact
  for (let i = 0; i < valid.length; i += 6) {
    const chunk = valid.slice(i, i + 6);
    await Promise.all(
      chunk.map(async (it) => {
        const pid = it.product_id;
        const target = Math.round(Number(it.counted) * 1000) / 1000;
        const cur = await bitoGet(`/product/get-by-id/${pid}`).then((r) => r?.data).catch(() => productsById.get(pid));
        if (!cur) return;
        const sysStock = Math.round(extractStock(cur) * 1000) / 1000;
        const delta = Math.round((target - sysStock) * 1000) / 1000;
        if (Math.abs(delta) < 0.0001) {
          unchanged++;
          return;
        }
        exactTargets.set(pid, { cur, target });
        if (delta < 0) {
          shortages.push({ product_id: pid, amount: Math.abs(delta) });
        } else {
          const pr = getPricesQuick(pid);
          surpluses.push({
            product_id: pid,
            amount: delta,
            cost: Number(it.cost || pr.cost || 0),
            selling_price: Number(it.sell || pr.sell || 0),
          });
        }
      })
    );
  }

  if (shortages.length) {
    const reasonId = await getWriteOffReasonId();
    await bitoPost('/write-off/create', {
      organization_id: ORG_ID,
      source_warehouse_id: WAREHOUSE_ID,
      currency_id: CURRENCY_ID,
      write_date: new Date().toISOString(),
      responsible_id: RESPONSIBLE_ID,
      reason_id: reasonId,
      action: 'remove',
      products: shortages,
      note: note || 'Invertizatsiya',
    });
  }

  if (surpluses.length) {
    await createPurchase({
      items: surpluses,
      supplierId: '',
      note: note || 'Invertizatsiya',
    });
  }

  for (const [pid, { cur, target }] of exactTargets.entries()) {
    setProductMainWarehouseStock(cur, target);
    recordWriteOverlay(pid, { exactStock: target, minStock: undefined, rawProduct: cur });
    upsertCachedProduct(cur);
  }
  if (exactTargets.size) {
    setTimeout(() => {
      for (const pid of exactTargets.keys()) refreshProductById(pid).catch(() => null);
    }, 5000);
  }

  return {
    adjusted_count: exactTargets.size,
    shortage_count: shortages.length,
    surplus_count: surpluses.length,
    unchanged_count: unchanged,
    touched_ids: [...exactTargets.keys()],
  };
}

function isHardClient4xx(err) {
  const m = String(err?.message || '');
  const match = m.match(/^Bito (\d{3}):/);
  if (!match) return false;
  const code = Number(match[1]);
  return code >= 400 && code < 500 && code !== 408 && code !== 429;
}

async function recoverCreatedPurchase({ startedAt, supplierId, note, expectedAmount, productIds }) {
  const delays = [0, 2000, 3000];
  const expectedSet = new Set(productIds);
  for (const ms of delays) {
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    try {
      const pageRes = await bitoPost('/purchase/get-paging', { page: 1, limit: 15 });
      const rows = pageRes?.data?.data || [];
      for (const row of rows) {
        const createdMs = Date.parse(row.created_at || '') || 0;
        if (createdMs && createdMs < startedAt - 20_000) continue;
        const rowSid = row.supplier_id || row.supplier?._id || '';
        if (supplierId && rowSid !== supplierId) continue;
        if (note && (row.note || '') !== note) continue;
        if (Math.abs(Number(row.total_amount || 0) - expectedAmount) > 0.05) continue;
        const det = await bitoGet(`/purchase/get-by-id/${row._id || row.id}`).then((r) => r?.data).catch(() => null);
        const detProds = det?.orders?.[0]?.products || [];
        const detMatch = detProds.length === expectedSet.size && detProds.every((p) => expectedSet.has(p.product_id || p._id));
        if (detMatch) return det;
      }
    } catch {}
  }
  return null;
}

async function syncPurchaseEffects(validItems, costSyncTargets, expectedStocks) {
  const BATCH_SIZE = 3;
  for (let i = 0; i < validItems.length; i += BATCH_SIZE) {
    const chunk = validItems.slice(i, i + BATCH_SIZE);
    await Promise.all(
      chunk.map(async (it) => {
        const pid = it.product_id;
        const knownPrice = getPricesQuick(pid);
        const costSync = costSyncTargets.get(pid);
        let rawStock = null;
        if (costSync) {
          const upd = await updateProduct(pid, {
            newCost: costSync.cost,
            ...(costSync.sell !== null ? { newSell: costSync.sell } : {}),
          }).catch(() => null);
          if (upd) rawStock = upd.rawStock ?? null;
        }
        if (rawStock === null) {
          const ref = await _refreshProductWithRaw(pid).catch(() => ({ rawStock: null }));
          rawStock = ref.rawStock;
        }
        const afterPr = allPricesMap.get(pid) || { cost: 0, sell: 0 };
        allPricesMap.set(pid, {
          cost: knownPrice.cost > 0 ? knownPrice.cost : afterPr.cost,
          sell: knownPrice.sell > 0 ? knownPrice.sell : afterPr.sell,
        });
        const expectedTotal = expectedStocks.get(pid) || 0;
        if (rawStock === null || rawStock + 0.0001 < expectedTotal) {
          setTimeout(() => refreshProductById(pid).catch(() => null), 6000);
        }
      })
    );
  }
  bumpCatalogVersion();
}

export async function createPurchase({ items, supplierId = '', note = '0709 mbt', discount = 0 }) {
  const [pids] = await Promise.all([
    getPriceIds(),
    getAllPricesCached().catch(() => allPricesMap),
  ]);
  const sotuvPid = pids.sotuv || pids.tannarx || PRICE_ID;

  let sid = supplierId;
  if (!sid || sid === 'none') {
    const sups = await getSuppliers();
    const noSup = sups.find((s) => normSearch(s.name) === 'taminotchisiz');
    if (noSup) sid = noSup._id || noSup.id;
    else {
      try {
        const created = await createSupplier('Taminotchisiz');
        sid = created._id || created.id || '';
      } catch {}
    }
    if (!sid && sups.length) sid = sups[0]._id || sups[0].id || '';
  }

  const rawValid = (items || []).filter((it) => it && it.product_id && Number(it.amount) > 0);
  if (!rawValid.length) return {};

  // Merge duplicate product_id rows so Bito purchase orders never reject duplicate lines
  const mergedMap = new Map();
  for (const it of rawValid) {
    const pid = it.product_id;
    const prev = mergedMap.get(pid);
    if (!prev) {
      mergedMap.set(pid, { ...it, amount: Number(it.amount) });
    } else {
      prev.amount += Number(it.amount);
      if (Number(it.cost) > 0) prev.cost = Number(it.cost);
      if (Number(it.selling_price) > 0) prev.selling_price = Number(it.selling_price);
    }
  }
  const validItems = [...mergedMap.values()];

  const totalRaw = validItems.reduce((s, it) => s + Number(it.amount || 1) * Math.max(0, Number(it.cost) || 0), 0);
  let ratio = 1;
  let finalNote = note || '0709 mbt';
  if (discount > 0 && totalRaw > 0) {
    ratio = Math.max(0, (totalRaw - discount) / totalRaw);
    finalNote = `${finalNote} (Chegirma: ${Math.round(discount).toLocaleString()} so'm)`;
  }

  const tashkentDate = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const payload = {
    organization_id: ORG_ID,
    warehouse_id: WAREHOUSE_ID,
    currency_id: CURRENCY_ID,
    responsible_id: RESPONSIBLE_ID,
    supplier_id: sid,
    state: 'done',
    is_auto_income: true,
    date: tashkentDate,
    orders: [{
      products: validItems.map((it) => {
        const cleanCost = Math.max(0, Number(it.cost) || 0);
        const cleanSell = Math.max(0, Number(it.selling_price) || 0);
        const finalCost = Math.round(cleanCost * ratio * 100) / 100;
        const line = {
          product_id: it.product_id,
          amount: Number(it.amount),
          cost: finalCost,
          extra_cost: 0,
          extra_costs: [],
          marks: [],
          prices: sotuvPid && cleanSell > 0
            ? [{ price_id: sotuvPid, amount: cleanSell }]
            : [],
        };
        const expRaw = String(it.expiration_date || '').trim();
        if (expRaw) {
          line.expiration_date = expRaw.includes('T') ? expRaw : `${expRaw.slice(0, 10)}T00:00:00.000Z`;
        }
        return line;
      }),
    }],
    additional_costs: [],
    note: finalNote,
  };

  const startedAt = Date.now();
  const expectedAmount = validItems.reduce((s, it) => s + Number(it.amount || 0), 0);
  let res;
  try {
    res = (await bitoPost('/purchase/create', payload)).data || {};
  } catch (postErr) {
    if (!isHardClient4xx(postErr)) {
      const recovered = await recoverCreatedPurchase({
        startedAt,
        supplierId: sid,
        note: finalNote,
        expectedAmount,
        productIds: validItems.map((it) => it.product_id),
      });
      if (recovered) res = recovered;
      else throw postErr;
    } else {
      throw postErr;
    }
  }
  const expectedStocks = new Map();
  const costSyncTargets = new Map();
  for (const it of validItems) {
    const pid = it.product_id;
    productDetailsCache.delete(pid);
    purchaseSupplierCache.delete(pid);
    const prev = getPricesQuick(pid);
    const newC = Number(it.cost || 0);
    const newS = Number(it.selling_price || 0);
    const finalCost = newC > 0 ? Math.round(newC * ratio * 100) / 100 : prev.cost;
    const finalSell = newS > 0 ? newS : prev.sell;
    if (finalCost > 0 && Math.abs(finalCost - (prev.cost || 0)) > 0.01) {
      costSyncTargets.set(pid, {
        cost: finalCost,
        sell: finalSell > 0 && Math.abs(finalSell - (prev.sell || 0)) > 0.01 ? finalSell : null,
      });
    }
    allPricesMap.set(pid, { cost: finalCost, sell: finalSell });

    const cachedProd = productsById.get(pid);
    const prevStock = cachedProd ? extractStock(cachedProd) : 0;
    const addAmt = Number(it.amount || 0);
    const expectedTotal = Math.round((prevStock + addAmt) * 1000) / 1000;
    expectedStocks.set(pid, expectedTotal);

    const supToSave = supplierId && supplierId !== 'none' ? supplierId : '';
    recordWriteOverlay(pid, {
      minStock: expectedTotal,
      exactStock: undefined,
      ...(finalCost > 0 ? { cost: finalCost } : {}),
      ...(finalSell > 0 ? { sell: finalSell } : {}),
      ...(supToSave ? { supplierId: supToSave } : {}),
    });
    if (cachedProd) applyWriteOverlayToProduct(cachedProd);
  }

  // Keep small purchases synchronous and offload larger batches so HTTP responses stay well under proxy timeouts
  if (validItems.length <= 5) {
    await syncPurchaseEffects(validItems, costSyncTargets, expectedStocks);
  } else {
    bumpCatalogVersion();
    syncPurchaseEffects(validItems, costSyncTargets, expectedStocks).catch(() => {});
  }
  return res;
}

function tashkentRange(period = 'today') {
  const offsetMs = 5 * 3600 * 1000;
  const nowTashkent = new Date(Date.now() + offsetMs);
  const y = nowTashkent.getUTCFullYear();
  const m = nowTashkent.getUTCMonth();
  const d = nowTashkent.getUTCDate();

  let startUtcMs = Date.UTC(y, m, d, 0, 0, 0, 0) - offsetMs;
  let endUtcMs = Date.UTC(y, m, d, 23, 59, 59, 999) - offsetMs;
  let label = 'Bugungi savdo';
  let periodDays = 1;

  if (period === 'yesterday') {
    startUtcMs -= 86400 * 1000;
    endUtcMs -= 86400 * 1000;
    label = 'Kechagi savdo';
    periodDays = 1;
  } else if (period === 'week') {
    startUtcMs -= 6 * 86400 * 1000;
    label = 'Oxirgi 7 kunlik savdo';
    periodDays = 7;
  } else if (period === 'month') {
    startUtcMs = Date.UTC(y, m, 1, 0, 0, 0, 0) - offsetMs;
    label = 'Shu oylik savdo';
    periodDays = Math.max(1, d);
  }

  return {
    label,
    periodDays,
    fromDate: new Date(startUtcMs).toISOString(),
    toDate: new Date(endUtcMs).toISOString(),
  };
}

export async function getSalesReport(period = 'today') {
  const { label, fromDate, toDate } = tashkentRange(period);
  const [summaryRes, pmRes] = await Promise.all([
    bitoPost('/reports/dashboard/summary', { organization_id: ORG_ID, from_date: fromDate, to_date: toDate }),
    bitoPost('/reports/sales/by-payment-method-pagin', { page: 1, limit: 50, organization_id: ORG_ID, from_date: fromDate, to_date: toDate }),
  ]);
  const s = summaryRes?.data || {};
  const pmData = pmRes?.data?.data || [];
  const pmTotals = pmRes?.data?.total_amounts || {};
  return {
    label,
    gross_sales: Number(s.gross_sales || pmTotals.gross_sales || 0),
    net_sales: Number(pmTotals.net_sales || s.gross_sales || 0),
    profit: Number(s.profit || pmTotals.profit || 0),
    receipts: Number(s.receipts || 0),
    average_receipt: Number(s.average_receipt || 0),
    refund: Number(pmTotals.refund || 0),
    margin: Number(s.margin || pmTotals.margin || 0),
    payment_methods: pmData.map((row) => ({
      name: row.payment_method_name || "Noma'lum",
      gross_sales: Number(row.gross_sales || 0),
      net_sales: Number(row.net_sales || 0),
      refund: Number(row.refund || 0),
      profit: Number(row.profit || 0),
    })),
  };
}

const snapshotCache = new Map();
const snapshotInFlight = new Map();
const dashboardCache = new Map();
const dashboardInFlight = new Map();
const ANALYTICS_TTL_MS = 60_000;

export function invalidateAnalyticsCache() {
  snapshotCache.clear();
  dashboardCache.clear();
}

export async function fetchProductSalesSnapshot(period = 'today', force = false) {
  const key = period || 'today';
  const cached = snapshotCache.get(key);
  if (!force && cached && Date.now() - cached.ts < ANALYTICS_TTL_MS) {
    return cached.data;
  }
  if (!force && snapshotInFlight.has(key)) {
    return snapshotInFlight.get(key);
  }
  const run = (async () => {
    try {
      const { fromDate, toDate, periodDays, label } = tashkentRange(key);
      const [first, allProds, pricesMap] = await Promise.all([
        bitoPost('/reports/sales/items/unsold-paging', {
          page: 1,
          limit: 500,
          organization_id: ORG_ID,
          from_date: fromDate,
          to_date: toDate,
        }),
        getAllProductsCached(),
        getAllPricesCached(),
      ]);
      const batch1 = first?.data?.data || [];
      const total = Number(first?.data?.total || batch1.length);
      const rawRows = [...batch1];
      const maxPages = Math.min(20, Math.ceil(total / 500));
      if (maxPages >= 2) {
        const rest = await Promise.all(
          Array.from({ length: maxPages - 1 }, (_, i) =>
            bitoPost('/reports/sales/items/unsold-paging', {
              page: i + 2,
              limit: 500,
              organization_id: ORG_ID,
              from_date: fromDate,
              to_date: toDate,
            })
              .then((r) => r?.data?.data || [])
              .catch(() => [])
          )
        );
        for (const b of rest) rawRows.push(...b);
      }

      const prodById = new Map(allProds.map((p) => [p._id || p.id, p]));
      const seenIds = new Set();
      const items = [];

      const buildItem = (pid, r = null, prod = null) => {
        const pr = pricesMap.get(pid) || { cost: 0, sell: 0 };
        const itemsSold = Number(r?.items_sold || 0);
        const grossSales = Number(r?.gross_sales || 0);
        const stock = r && r.quantity !== undefined && r.quantity !== null
          ? Number(r.quantity)
          : (prod ? extractStock(prod) : 0);
        const cost = Number(pr.cost || 0);
        const sell = Number(pr.sell || 0);
        const profitKnown = cost > 0 && grossSales > 0;
        const estProfit = profitKnown ? Math.round(grossSales - itemsSold * cost) : 0;
        const velocity = periodDays > 0 ? itemsSold / periodDays : itemsSold;
        const daysCover = velocity > 0 ? Math.round((Math.max(0, stock) / velocity) * 10) / 10 : null;
        const catObj = Array.isArray(r?.categories) && r.categories[0] ? r.categories[0] : null;
        return {
          id: pid,
          name: r?.product_name || prod?.name || "Noma'lum",
          unit: r?.measure?.short_name || r?.measure?.name || (prod ? extractUnitName(prod) : 'dona'),
          category_id: catObj?._id || prod?.category_id || prod?.category?._id || '',
          category_name: r?.category_name || catObj?.name || prod?.category?.name || 'Kategoriyasiz',
          stock: Math.round(stock * 1000) / 1000,
          items_sold: Math.round(itemsSold * 1000) / 1000,
          gross_sales: Math.round(grossSales),
          days_in_warehouse: Number(r?.days_in_warehouse || 0),
          cost,
          sell,
          est_profit: estProfit,
          profit_known: profitKnown,
          days_cover: daysCover,
          plu: prod ? extractPlu(prod) : '',
        };
      };

      for (const r of rawRows) {
        const pid = r._id || r.product_id || '';
        if (!pid || seenIds.has(pid)) continue;
        seenIds.add(pid);
        items.push(buildItem(pid, r, prodById.get(pid) || null));
      }
      for (const p of allProds) {
        const pid = p._id || p.id;
        if (!pid || seenIds.has(pid)) continue;
        seenIds.add(pid);
        items.push(buildItem(pid, null, p));
      }

      const payload = { period: key, label, period_days: periodDays, items };
      snapshotCache.set(key, { ts: Date.now(), data: payload });
      return payload;
    } finally {
      snapshotInFlight.delete(key);
    }
  })();
  snapshotInFlight.set(key, run);
  return run;
}

export function computeProblemProducts(items, perTypeLimit = 30) {
  const counts = {
    negative_stock: 0,
    out_of_stock_demand: 0,
    selling_below_cost: 0,
    missing_price: 0,
    dead_stock: 0,
  };
  const buckets = {
    negative_stock: [],
    out_of_stock_demand: [],
    selling_below_cost: [],
    missing_price: [],
    dead_stock: [],
  };

  for (const it of items) {
    if (it.stock < 0) {
      counts.negative_stock++;
      buckets.negative_stock.push({ ...it, severity: 100, problem_type: 'negative_stock', problem_reason: `Manfiy qoldiq: ${it.stock} ${it.unit}` });
    } else if (it.items_sold > 0 && it.stock <= 0) {
      counts.out_of_stock_demand++;
      buckets.out_of_stock_demand.push({ ...it, severity: 90 + Math.min(9, it.items_sold), problem_type: 'out_of_stock_demand', problem_reason: `Tugagan (${it.items_sold} ${it.unit} sotilgan)` });
    } else if (it.cost > 0 && it.sell > 0 && it.sell <= it.cost) {
      counts.selling_below_cost++;
      buckets.selling_below_cost.push({ ...it, severity: 85, problem_type: 'selling_below_cost', problem_reason: `Kelish ${it.cost} >= Sotish ${it.sell}` });
    } else if ((it.stock > 0 || it.items_sold > 0) && (it.cost <= 0 || it.sell <= 0)) {
      counts.missing_price++;
      const why = it.cost <= 0 && it.sell <= 0 ? 'Kelish va sotish narxi 0' : it.cost <= 0 ? 'Kelish narxi 0' : 'Sotish narxi 0';
      buckets.missing_price.push({ ...it, severity: 70 + (it.items_sold > 0 ? 10 : 0), problem_type: 'missing_price', problem_reason: why });
    } else if (it.stock > 0 && it.items_sold === 0 && it.days_in_warehouse >= 14) {
      counts.dead_stock++;
      buckets.dead_stock.push({ ...it, severity: Math.min(60, 20 + it.days_in_warehouse / 5), problem_type: 'dead_stock', problem_reason: `${it.days_in_warehouse} kundan beri sotilmagan` });
    }
  }

  const byOrder = [];
  for (const key of ['negative_stock', 'out_of_stock_demand', 'selling_below_cost', 'missing_price', 'dead_stock']) {
    buckets[key].sort((a, b) => b.severity - a.severity || b.gross_sales - a.gross_sales || b.stock - a.stock);
    byOrder.push(...buckets[key].slice(0, perTypeLimit));
  }
  return { counts, items: byOrder };
}

export async function getAnalyticsDashboard(period = 'today', force = false) {
  const key = period || 'today';
  const cached = dashboardCache.get(key);
  if (!force && cached && Date.now() - cached.ts < ANALYTICS_TTL_MS) {
    return cached.data;
  }
  if (!force && dashboardInFlight.has(key)) {
    return dashboardInFlight.get(key);
  }
  const run = (async () => {
    try {
      const { fromDate, toDate, label, periodDays } = tashkentRange(key);
      const [summary, empRes, catRes, snap] = await Promise.all([
        getSalesReport(key),
        bitoPost('/reports/sales/by-employee-pagin', { page: 1, limit: 50, organization_id: ORG_ID, from_date: fromDate, to_date: toDate }),
        bitoPost('/reports/sales/by-category-pagin', { page: 1, limit: 100, organization_id: ORG_ID, from_date: fromDate, to_date: toDate }),
        fetchProductSalesSnapshot(key, force),
      ]);

      const employees = (empRes?.data?.data || [])
        .map((e) => ({
          id: e.employee_id || e._id || '',
          name: e.employee_name || "Noma'lum",
          gross_sales: Math.round(Number(e.gross_sales || 0)),
          net_sales: Math.round(Number(e.net_sales || 0)),
          cost: Math.round(Number(e.cost || 0)),
          profit: Math.round(Number(e.profit || 0)),
          receipts: Number(e.receipts || 0),
          refunds: Number(e.refunds || 0),
          refund: Math.round(Number(e.refund || 0)),
          items_sold: Math.round(Number(e.items_sold || 0) * 100) / 100,
          average_sale: Math.round(Number(e.average_sale || 0)),
        }))
        .sort((a, b) => b.gross_sales - a.gross_sales);

      const categories = (catRes?.data?.data || [])
        .map((c) => ({
          id: c.category_id || c._id || '',
          name: c.category_name === 'No Category' || !c.category_name ? 'Kategoriyasiz' : c.category_name,
          gross_sales: Math.round(Number(c.gross_sales || 0)),
          net_sales: Math.round(Number(c.net_sales || 0)),
          cost: Math.round(Number(c.cost || 0)),
          profit: Math.round(Number(c.profit || 0)),
          items_sold: Math.round(Number(c.items_sold || 0) * 100) / 100,
          refund: Math.round(Number(c.refund || 0)),
          margin: Math.round(Number(c.margin || 0) * 10) / 10,
        }))
        .sort((a, b) => b.gross_sales - a.gross_sales);

      const active = snap.items.filter((x) => x.items_sold > 0 || x.gross_sales > 0);
      const top_by_sales = [...active].sort((a, b) => b.gross_sales - a.gross_sales).slice(0, 15);
      const top_by_qty = [...active].sort((a, b) => b.items_sold - a.items_sold).slice(0, 15);
      const top_by_profit = [...active]
        .filter((x) => x.profit_known && x.est_profit > 0)
        .sort((a, b) => b.est_profit - a.est_profit)
        .slice(0, 15);

      const high_demand_low_stock = [...active]
        .filter((x) => x.stock <= 0 || (x.days_cover !== null && x.days_cover <= 5))
        .sort((a, b) => b.items_sold - a.items_sold)
        .slice(0, 15);

      const problemData = computeProblemProducts(snap.items, 30);

      const result = {
        period: key,
        label,
        period_days: periodDays,
        generated_at: new Date().toISOString(),
        summary,
        active_products_count: active.length,
        total_products_count: snap.items.length,
        employees,
        categories,
        top_by_sales,
        top_by_qty,
        top_by_profit,
        high_demand_low_stock,
        problem_summary: problemData.counts,
        problems: problemData.items,
      };
      dashboardCache.set(key, { ts: Date.now(), data: result });
      return result;
    } finally {
      dashboardInFlight.delete(key);
    }
  })();
  dashboardInFlight.set(key, run);
  return run;
}

export async function queryCategorySales(query, period = 'today') {
  const dash = await getAnalyticsDashboard(period);
  const snap = await fetchProductSalesSnapshot(period);
  const qn = normSearch(query || '');
  const matched = dash.categories
    .map((c) => ({ c, sc: fuzzyMatchScore(qn, normSearch(c.name)) }))
    .filter((x) => x.sc >= 1.2 || (qn && normSearch(x.c.name).includes(qn)))
    .sort((a, b) => b.sc - a.sc || b.c.gross_sales - a.c.gross_sales)
    .map((x) => x.c);

  const catIds = new Set(matched.map((c) => c.id).filter(Boolean));
  const topProducts = snap.items
    .filter((it) => it.items_sold > 0 && (catIds.has(it.category_id) || (qn && normSearch(it.category_name).includes(qn))))
    .sort((a, b) => b.gross_sales - a.gross_sales)
    .slice(0, 10);

  return {
    period,
    label: dash.label,
    matched,
    top_products: topProducts,
    all_categories: dash.categories.slice(0, 12),
  };
}

export async function queryProductSales(query, period = 'today') {
  const snap = await fetchProductSalesSnapshot(period);
  const qn = normSearch(query || '');
  if (!qn) {
    return { period, label: snap.label, items: snap.items.filter((x) => x.items_sold > 0).slice(0, 10) };
  }
  const scored = snap.items
    .map((it) => {
      const nn = normSearch(it.name);
      let sc = 0;
      if (nn === qn) sc = 5.0;
      else if (nn.startsWith(qn)) sc = 4.2;
      else if (nn.includes(qn)) sc = 3.6;
      else sc = fuzzyMatchScore(qn, nn);
      return { it, sc };
    })
    .filter((x) => x.sc >= 1.2)
    .sort((a, b) => {
      if (Math.abs(a.sc - b.sc) > 0.6) return b.sc - a.sc;
      return b.it.items_sold - a.it.items_sold || b.it.stock - a.it.stock;
    })
    .slice(0, 12)
    .map((x) => x.it);

  return {
    period,
    label: snap.label,
    items: scored,
    total_qty_sold: Math.round(scored.reduce((s, x) => s + x.items_sold, 0) * 1000) / 1000,
    total_gross_sales: scored.reduce((s, x) => s + x.gross_sales, 0),
    total_est_profit: scored.reduce((s, x) => s + (x.profit_known ? x.est_profit : 0), 0),
  };
}

let writeOffReasonIdCache = '';

export async function getWriteOffReasonId() {
  if (writeOffReasonIdCache) return writeOffReasonIdCache;
  const r = await bitoPost('/reason/get-paging', { page: 1, limit: 20, type: 'write_off' }).catch(() => null);
  const existing = r?.data?.data?.[0]?._id || r?.data?.data?.[0]?.id || '';
  if (existing) {
    writeOffReasonIdCache = existing;
    return existing;
  }
  const created = await bitoPost('/reason/create', {
    name: 'Qoldiq tuzatish',
    type: 'write_off',
    description: 'Shukrona Taminot qoldiqni kamaytirish',
    is_active: true,
  });
  const newId = created?.data?._id || created?.data?.id || '';
  if (!newId) throw new Error('Bito chiqim (write_off) sababi topilmadi');
  writeOffReasonIdCache = newId;
  return newId;
}

export async function adjustProductStock(productId, targetStock, note = 'Qoldiq tuzatish') {
  const targetNum = Math.round(Number(targetStock) * 1000) / 1000;
  if (!Number.isFinite(targetNum) || targetNum < 0) {
    throw new Error("Qoldiq miqdori 0 dan kichik bo'lmasligi kerak");
  }
  const curRes = await bitoGet(`/product/get-by-id/${productId}`);
  const cur = curRes?.data;
  if (!cur) throw new Error('Mahsulot topilmadi');
  const curStock = Math.round(extractStock(cur) * 1000) / 1000;
  const delta = Math.round((targetNum - curStock) * 1000) / 1000;

  if (Math.abs(delta) < 0.0001) {
    return { ok: true, mode: 'unchanged', oldStock: curStock, newStock: curStock, delta: 0 };
  }

  if (delta > 0) {
    const pr = await getProductPrices(productId);
    await createPurchase({
      items: [{
        product_id: productId,
        amount: delta,
        cost: Number(pr.cost || 0),
        selling_price: Number(pr.sell || 0),
      }],
      supplierId: '',
      note: note || 'Qoldiq tuzatish',
    });
  } else {
    let remaining = Math.abs(delta);
    const reasonId = await getWriteOffReasonId();
    const whMap = cur._warehouses && typeof cur._warehouses === 'object' ? cur._warehouses : {};
    const whEntries = Object.entries(whMap)
      .map(([wid, w]) => ({ wid, amt: Number(w?.amount || 0) }))
      .sort((a, b) => (a.wid === WAREHOUSE_ID ? -1 : b.wid === WAREHOUSE_ID ? 1 : b.amt - a.amt));

    const ops = [];
    for (const { wid, amt } of whEntries) {
      if (remaining <= 0) break;
      if (amt > 0) {
        const take = Math.min(amt, remaining);
        ops.push({ wid, amt: Math.round(take * 1000) / 1000 });
        remaining = Math.round((remaining - take) * 1000) / 1000;
      }
    }
    if (remaining > 0.0001) {
      const existingMain = ops.find((o) => o.wid === WAREHOUSE_ID);
      if (existingMain) existingMain.amt = Math.round((existingMain.amt + remaining) * 1000) / 1000;
      else ops.push({ wid: WAREHOUSE_ID, amt: remaining });
    }

    const whDeductions = new Map();
    for (const op of ops) {
      if (op.amt <= 0) continue;
      await bitoPost('/write-off/create', {
        organization_id: ORG_ID,
        source_warehouse_id: op.wid,
        currency_id: CURRENCY_ID,
        write_date: new Date().toISOString(),
        responsible_id: RESPONSIBLE_ID,
        reason_id: reasonId,
        action: 'remove',
        products: [{ product_id: productId, amount: op.amt }],
        note: note || 'Qoldiq tuzatish',
      });
      whDeductions.set(op.wid, (whDeductions.get(op.wid) || 0) + op.amt);
    }

    // Apply exact warehouse balances immediately in memory before read-after-write sync
    if (cur._warehouses && typeof cur._warehouses === 'object') {
      for (const [wid, ded] of whDeductions.entries()) {
        if (cur._warehouses[wid]) {
          cur._warehouses[wid] = {
            ...cur._warehouses[wid],
            amount: Math.round((Number(cur._warehouses[wid].amount || 0) - ded) * 1000) / 1000,
          };
        }
      }
    }
    recordWriteOverlay(productId, { exactStock: targetNum, minStock: undefined, rawProduct: cur });
    upsertCachedProduct(cur);
    await new Promise((r) => setTimeout(r, 350));
    const refetched = await bitoGet(`/product/get-by-id/${productId}`).then((x) => x?.data || null).catch(() => null);
    if (refetched && Math.abs(extractStock(refetched) - targetNum) < 0.01) {
      upsertCachedProduct(refetched);
    } else {
      setTimeout(() => refreshProductById(productId).catch(() => null), 1500);
    }
    invalidateAnalyticsCache();
  }

  return {
    ok: true,
    mode: delta > 0 ? 'purchase' : 'write_off',
    oldStock: curStock,
    newStock: targetNum,
    delta,
  };
}

export async function getPurchaseHistory(limit = 30) {
  const res = await bitoPost('/purchase/get-paging', {
    page: 1,
    limit: Math.min(50, Math.max(1, Number(limit) || 30)),
    organization_id: ORG_ID,
  });
  const rows = res?.data?.data || [];
  return rows.map((r) => ({
    id: r._id || r.id || '',
    number: r.number || '',
    created_at: r.created_at || r.date || '',
    date: r.date || r.created_at || '',
    state: r.state || '',
    supplier_id: r.supplier_id || r.supplier?._id || '',
    supplier_name: r.supplier?.name || 'Taminotchisiz',
    responsible_name: r.responsible?.full_name || '',
    note: r.note || '',
    total_amount: Math.round(Number(r.total_amount || 0) * 1000) / 1000,
    total_cost: Math.round(Number(r.total_cost || 0)),
    total_discount: Math.round(Number(r.total_discount || 0)),
    total_to_pay: Math.round(Number(r.total_to_pay || r.total_cost || 0)),
  }));
}

export async function getPurchaseById(purchaseId) {
  const res = await bitoGet(`/purchase/get-by-id/${purchaseId}`);
  const d = res?.data;
  if (!d) return null;
  const rawItems = (d.orders || []).flatMap((o) => o.products || []);
  return {
    id: d._id || d.id || purchaseId,
    number: d.number || '',
    created_at: d.created_at || d.date || '',
    supplier_name: d.supplier?.name || 'Taminotchisiz',
    responsible_name: d.responsible?.full_name || '',
    note: d.note || '',
    total_amount: Math.round(Number(d.total_amount || 0) * 1000) / 1000,
    total_cost: Math.round(Number(d.total_cost || 0)),
    total_discount: Math.round(Number(d.total_discount || 0)),
    total_to_pay: Math.round(Number(d.total_to_pay || d.total_cost || 0)),
    items: rawItems.map((it) => ({
      product_id: it.product_id || it._id || '',
      name: it.name || '',
      barcode: it.barcode || '',
      unit: it.measure?.short_name || it.measure?.name || 'dona',
      amount: Math.round(Number(it.amount || 0) * 1000) / 1000,
      cost: Math.round(Number(it.cost || 0)),
      total_cost: Math.round(Number(it.total_cost || (Number(it.amount || 0) * Number(it.cost || 0)))),
    })),
  };
}

function extractSizeTokens(normText) {
  const matches = normText.match(/\d+(?:[.,]\d+)?\s*(?:kg|gr|g|ml|l|litr|sht|dona|pachka|mg)?/g) || [];
  return matches.map((m) => m.replace(/\s+/g, '').replace(',', '.'));
}

export async function matchInvoiceProductCandidates(latinName, origName = '', barcode = '') {
  const pool = new Map();
  const addCands = (list) => {
    for (const c of list || []) {
      const id = c?._id || c?.id;
      if (id && !pool.has(id)) pool.set(id, c);
    }
  };

  if (barcode) {
    const exact = await findByBarcode(barcode);
    if (exact) return [exact];
  }

  const queries = [latinName, toLatin(origName)].map((x) => String(x || '').trim()).filter(Boolean);
  for (const qTry of queries) {
    addCands(await searchProducts(qTry, 12));
  }

  // Also search by core words (brand + main noun) so long/noisy invoice lines still surface close matches
  const qNorm = normSearch(latinName || toLatin(origName));
  const coreWords = qNorm
    .split(' ')
    .filter((w) => w.length >= 3 && !UNIT_STOPWORDS.has(w) && !/^\d+$/.test(w));
  if (coreWords.length >= 2) {
    addCands(await searchProducts(coreWords.slice(0, 2).join(' '), 10));
  }
  if (pool.size < 4 && coreWords.length >= 1) {
    addCands(await searchProducts(coreWords[0], 10));
  }

  const qSizes = extractSizeTokens(qNorm);
  const scored = [...pool.values()].map((c, idx) => {
    const cNorm = normSearch(c.name || '');
    let sc = Math.max(fuzzyMatchScore(qNorm, cNorm), idx === 0 ? 1.5 : 0.8);
    if (qSizes.length) {
      const cSizes = extractSizeTokens(cNorm);
      if (cSizes.some((s) => qSizes.includes(s))) sc += 2.2;
      else if (cSizes.length) sc -= 0.9;
    }
    const overlap = coreWords.filter((w) => cNorm.includes(w)).length;
    if (coreWords.length) sc += (overlap / coreWords.length) * 1.4;
    if (extractStock(c) > 0) sc += 0.2;
    return { c, sc };
  });

  scored.sort((a, b) => b.sc - a.sc || extractStock(b.c) - extractStock(a.c));
  return scored.slice(0, 10).map((x) => x.c);
}
