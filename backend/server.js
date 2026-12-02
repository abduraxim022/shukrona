import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import crypto from 'crypto';
import * as bito from './bito.js';
import * as ai from './ai.js';

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = Number(process.env.PORT || 3001);
const WEB_PIN = (process.env.WEB_PIN || '0709').trim() || '0709';
const SECRET = `${WEB_PIN}:${bito.BITO_API_KEY}`;
const pendingChat = new Map();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));

function makeToken() {
  return crypto.createHmac('sha256', SECRET).update('shukrona-session-v1').digest('hex');
}

function verifyToken(tok) {
  if (!tok) return false;
  const expected = makeToken();
  if (tok.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(expected));
}

function extractToken(req) {
  const hdr = req.headers['x-auth-token'];
  if (hdr) return String(hdr);
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/shukrona_auth=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function requireAuth(req, res, next) {
  if (!verifyToken(extractToken(req))) {
    return res.status(401).json({ detail: 'Avval PIN kod bilan kiring' });
  }
  next();
}

async function getMaps() {
  const [whNames, cats, sups, units] = await Promise.all([
    bito.getWarehousesMap(),
    bito.getCategories(),
    bito.getSuppliers(),
    bito.getUnits(),
  ]);
  const catMap = Object.fromEntries(cats.map((c) => [c._id || c.id, c.name || '']));
  const supMap = Object.fromEntries(sups.map((s) => [s._id || s.id, s.name || '']));
  return { whNames, cats, sups, units, catMap, supMap };
}

async function enrichProduct(it, whNames, catMap, supMap, opts = true) {
  const withDetails = typeof opts === 'boolean' ? opts : (opts.withDetails ?? true);
  const needSupplier = typeof opts === 'boolean' ? true : (opts.needSupplier ?? true);
  const needCostFallback = typeof opts === 'boolean' ? true : (opts.needCostFallback ?? true);

  const pid = it._id || it.id || '';
  const catId = it.category_id || it.category?._id || '';
  const catName = it.category?.name || catMap[catId] || 'Kategoriyasiz';
  const supIds = it.supplier_ids || [];
  const supNames = supIds.map((id) => supMap[id]).filter(Boolean);

  let cost = 0, sell = 0;
  if (withDetails && pid) {
    if (!needSupplier && !needCostFallback) {
      const quick = bito.getPricesQuick(pid);
      cost = quick.cost;
      sell = quick.sell;
    } else {
      const det = await bito.getProductPricesAndSupplier(pid, needSupplier && supNames.length === 0, needCostFallback);
      cost = det.cost;
      sell = det.sell;
      if (!supNames.length && det.extraSupplier) {
        supNames.push(det.extraSupplier);
      }
    }
  }

  const barcode = String(it.barcode || it.barcodes?.[0]?.barcode || '');
  const barcodes = Array.isArray(it._bcs) && it._bcs.length ? it._bcs : (barcode ? [barcode] : []);
  return {
    id: pid,
    name: it.name || '',
    sku: String(it.sku || ''),
    barcode,
    barcodes,
    plu: bito.extractPlu(it),
    stock: bito.extractStock(it),
    unit: bito.extractUnitName(it),
    breakdown: bito.extractStockBreakdown(it, whNames),
    cost,
    sell,
    category_id: catId,
    category_name: catName,
    supplier_ids: supIds,
    supplier_names: supNames,
  };
}

async function buildUpdatedProducts(productIds) {
  const uniq = [...new Set((productIds || []).filter(Boolean))];
  if (!uniq.length) return [];
  const { whNames, catMap, supMap } = await getMaps();
  const list = [];
  for (const pid of uniq) {
    const raw = bito.getCachedProductById(pid);
    if (raw) {
      list.push(
        await enrichProduct(raw, whNames, catMap, supMap, {
          withDetails: true,
          needSupplier: false,
          needCostFallback: false,
        })
      );
    }
  }
  return list;
}

// ── Health & Root ──
app.get('/', (_req, res) => res.json({ status: 'OK', service: 'Shukrona Taminot Node.js API' }));
app.head('/', (_req, res) => res.status(200).end());

// ── Auth ──
app.post('/api/auth/login', (req, res) => {
  const pin = String(req.body?.pin || '').trim();
  if (pin !== WEB_PIN) return res.status(401).json({ detail: "PIN kod noto'g'ri" });
  const token = makeToken();
  res.cookie('shukrona_auth', token, { httpOnly: true, sameSite: 'none', secure: true, maxAge: 30 * 86400 * 1000 });
  res.json({ ok: true, token });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie('shukrona_auth');
  res.json({ ok: true });
});

app.get('/api/auth/check', (req, res) => {
  res.json({ authenticated: verifyToken(extractToken(req)) });
});

// ── Meta ──
app.get('/api/meta', requireAuth, async (_req, res) => {
  try {
    const { whNames, cats, sups, units } = await getMaps();
    res.json({
      org_id: bito.ORG_ID,
      warehouse_id: bito.WAREHOUSE_ID,
      warehouse_name: whNames[bito.WAREHOUSE_ID] || 'Shukrona Premium',
      categories: cats.map((c) => ({ id: c._id || c.id, name: c.name || '' })),
      suppliers: sups.map((s) => ({ id: s._id || s.id, name: s.name || '' })),
      units: units.map((u) => ({ id: u._id || u.id, name: u.name || '', short_name: u.short_name || '' })),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

// ── Products ──
app.get('/api/products/catalog', requireAuth, async (req, res) => {
  try {
    const force = req.query.force === '1';
    const clientVersion = String(req.query.version || '');
    const [{ whNames, catMap, supMap }, all] = await Promise.all([
      getMaps(),
      bito.getAllProductsCached(force),
      bito.getAllPricesCached(force),
    ]);
    const version = bito.getCatalogVersion();
    if (!force && clientVersion && clientVersion === version) {
      return res.json({ unchanged: true, version });
    }
    const items = await Promise.all(
      all.map((it) => enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: false, needCostFallback: false }))
    );
    res.json({ unchanged: false, version, items });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/by-id', requireAuth, async (req, res) => {
  try {
    const id = String(req.query.id || '').trim();
    if (!id) return res.json({ item: null });
    const [{ whNames, catMap, supMap }] = await Promise.all([
      getMaps(),
      bito.getAllProductsCached(),
      bito.getAllPricesCached(),
    ]);
    let it = bito.getCachedProductById(id);
    if (!it) {
      try {
        it = (await bito.bitoGet(`/product/get-by-id/${id}`)).data || null;
        if (it) bito.upsertCachedProduct(it);
      } catch {}
    }
    if (!it) return res.json({ item: null });
    res.json({
      item: await enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: true, needCostFallback: true }),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/search', requireAuth, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ items: [] });
    const [{ whNames, catMap, supMap }] = await Promise.all([
      getMaps(),
      bito.getAllProductsCached(),
      bito.getAllPricesCached(),
    ]);
    let items = [];
    if (/^\d+$/.test(q)) {
      const one = await bito.findByBarcode(q);
      if (one) items = [one];
    }
    if (!items.length) items = await bito.searchProducts(q, 24);
    const enriched = await Promise.all(
      items.slice(0, 12).map((it, idx) =>
        enrichProduct(it, whNames, catMap, supMap, {
          withDetails: true,
          needSupplier: false,
          needCostFallback: idx < 4,
        })
      )
    );
    res.json({ items: enriched });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/by-barcode', requireAuth, async (req, res) => {
  try {
    const code = String(req.query.code || '').trim();
    const [{ whNames, catMap, supMap }, it] = await Promise.all([
      getMaps(),
      bito.findByBarcode(code),
      bito.getAllPricesCached(),
    ]);
    if (!it) return res.json({ item: null });
    res.json({ item: await enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: true, needCostFallback: true }) });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/by-category', requireAuth, async (req, res) => {
  try {
    const cid = String(req.query.category_id || '');
    const [{ whNames, catMap, supMap }, items] = await Promise.all([
      getMaps(),
      bito.getProductsByCategory(cid, 200),
      bito.getAllPricesCached(),
    ]);
    const enriched = await Promise.all(
      items.map((it, idx) =>
        enrichProduct(it, whNames, catMap, supMap, {
          withDetails: true,
          needSupplier: false,
          needCostFallback: idx < 8,
        })
      )
    );
    res.json({ items: enriched });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/by-supplier', requireAuth, async (req, res) => {
  try {
    const sid = String(req.query.supplier_id || '');
    const [{ whNames, catMap, supMap }, items] = await Promise.all([
      getMaps(),
      bito.getProductsBySupplier(sid, 200),
      bito.getAllPricesCached(),
    ]);
    const enriched = await Promise.all(
      items.map((it, idx) =>
        enrichProduct(it, whNames, catMap, supMap, {
          withDetails: true,
          needSupplier: false,
          needCostFallback: idx < 8,
        })
      )
    );
    res.json({ items: enriched });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/products/plu', requireAuth, async (req, res) => {
  try {
    const [{ whNames, catMap, supMap }, items] = await Promise.all([
      getMaps(),
      bito.findPluProducts({
        query: String(req.query.q || ''),
        latest: req.query.latest === 'true',
        pluMin: req.query.min_plu ? Number(req.query.min_plu) : null,
        pluMax: req.query.max_plu ? Number(req.query.max_plu) : null,
      }),
      bito.getAllPricesCached(),
    ]);
    const enriched = await Promise.all(
      items.slice(0, 24).map((it, idx) =>
        enrichProduct(it, whNames, catMap, supMap, {
          withDetails: true,
          needSupplier: false,
          needCostFallback: idx < 8,
        })
      )
    );
    res.json({ items: enriched });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/products/create', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    let pid = b.existing_product_id || '';
    if (!pid) {
      if (!String(b.name || '').trim()) return res.status(400).json({ detail: "Mahsulot nomi bo'sh" });
      let unitId = b.unit_id;
      if (!unitId) {
        const units = await bito.getUnits();
        const umap = bito.unitMap(units);
        unitId = umap.dona || umap['шт'] || units[0]?._id || units[0]?.id || '';
      }
      const created = await bito.createProduct({
        name: b.name.trim(),
        barcode: String(b.barcode || '').trim(),
        unitId,
        purchasePrice: Number(b.purchase_price || 0),
        sellingPrice: Number(b.selling_price || 0),
        categoryId: b.category_id || null,
        plu: String(b.plu || '').trim(),
      });
      pid = created._id || created.id || '';
      if (!pid) return res.status(500).json({ detail: 'Bito mahsulot ID sini qaytarmadi' });
    }

    let purchaseId = null;
    if (Number(b.quantity || 0) > 0) {
      const pRes = await bito.createPurchase({
        items: [{
          product_id: pid,
          amount: Number(b.quantity),
          cost: Number(b.purchase_price || 0),
          selling_price: Number(b.selling_price || 0),
        }],
        supplierId: !b.supplier_id || b.supplier_id === 'none' ? '' : b.supplier_id,
        note: '0709 mbt',
      });
      purchaseId = pRes._id || pRes.id || null;
    }
    const updated_products = await buildUpdatedProducts([pid]);
    res.json({
      ok: true,
      product_id: pid,
      purchase_id: purchaseId,
      updated_products,
      catalog_version: bito.getCatalogVersion(),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/products/update', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const out = await bito.updateProduct(b.product_id, {
      newName: b.new_name ?? null,
      newPlu: b.new_plu ?? null,
      newBarcode: b.new_barcode ?? null,
      newCategoryId: b.new_category_id ?? null,
      newCost: b.new_cost !== undefined && b.new_cost !== null ? Number(b.new_cost) : null,
      newSell: b.new_sell !== undefined && b.new_sell !== null ? Number(b.new_sell) : null,
    });
    const updated_products = await buildUpdatedProducts([b.product_id]);
    res.json({
      ok: true,
      plu_saved: out.pluSaved,
      product: out.refetched,
      cost: out.cost,
      sell: out.sell,
      updated_products,
      catalog_version: bito.getCatalogVersion(),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/products/capitalize', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    let prods = [];
    if (b.category_id) prods = await bito.getProductsByCategory(b.category_id, 1000);
    else if (b.supplier_id) prods = await bito.getProductsBySupplier(b.supplier_id, 1000);
    else prods = await bito.getAllProductsCached(true);

    const targets = [];
    for (const p of prods) {
      const pid = p._id || p.id;
      const raw = (p.name || '').trim();
      if (pid && raw && /^[a-zа-яўқғҳ]/.test(raw)) {
        targets.push({ id: pid, old: raw, new: raw[0].toUpperCase() + raw.slice(1) });
      }
    }
    if (b.dry_run) return res.json({ count: targets.length, preview: targets.slice(0, 15) });

    let ok = 0, failed = 0;
    for (let i = 0; i < targets.length; i += 5) {
      await Promise.all(targets.slice(i, i + 5).map(async (t) => {
        try { await bito.updateProduct(t.id, { newName: t.new }); ok++; } catch { failed++; }
      }));
    }
    bito.invalidateProductsCache();
    res.json({ ok: true, updated: ok, failed });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

// ── Suppliers & Categories ──
app.post('/api/suppliers/create', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, data: await bito.createSupplier(req.body.name, req.body.phone || '') });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/categories/create', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, data: await bito.createCategory(req.body.name) });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

// ── Barcode & Invoice AI ──
app.post('/api/barcode/scan-image', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ detail: 'Rasm yuklanmadi' });
    const info = await ai.aiClassifyPhoto(req.file.buffer, req.file.mimetype);
    const barcode = String(info.barcode || '').replace(/\D/g, '');
    res.json({ barcode, product_hint: info.product_hint || '' });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/invoice/analyze', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ detail: 'Rasm yuklanmadi' });
    const result = await ai.aiReadInvoice(req.file.buffer, req.file.mimetype);
    const products = result.products || [];
    if (!products.length) return res.json({ products: [], suggested_suppliers: [], invoice_number: '', supplier_hint: '' });

    const [unitsList, cats, sups, , pricesMap] = await Promise.all([
      bito.getUnits(),
      bito.getCategories(),
      bito.getSuppliers(),
      bito.getAllProductsCached(),
      bito.getAllPricesCached(),
    ]);
    const umap = bito.unitMap(unitsList);
    const donaId = umap.dona || umap['шт'] || unitsList[0]?._id || unitsList[0]?.id || '';
    const kgId = umap.kg || umap['кг'];
    const litrId = umap.litr || umap['л'] || umap.l;

    const enriched = [];
    for (const p of products) {
      const latinName = bito.toLatin(p.name || '');
      const origName = p.original_name || '';
      const bc = String(p.barcode || '').trim();

      const candidates = [];
      const seen = new Set();
      if (bc) {
        const ex = await bito.findByBarcode(bc);
        if (ex) { seen.add(ex._id || ex.id); candidates.push(ex); }
      }
      for (const qTry of [latinName, bito.toLatin(origName)].filter(Boolean)) {
        const fuzzy = await bito.searchProducts(qTry, 8);
        for (const c of fuzzy) {
          const cid = c._id || c.id;
          if (cid && !seen.has(cid)) { seen.add(cid); candidates.push(c); }
        }
      }
      const found = candidates[0] || null;

      const uKey = String(p.unit || 'dona').toLowerCase();
      let unitId = donaId, unitLabel = 'dona', isWeight = false;
      if (uKey.includes('kg') || uKey.includes('кг') || p.is_weight) {
        unitId = kgId || donaId; unitLabel = 'kg'; isWeight = true;
      } else if (uKey.includes('litr') || uKey === 'l' || uKey === 'л') {
        unitId = litrId || donaId; unitLabel = 'litr';
      } else {
        unitId = umap[uKey] || donaId;
      }

      const catObj = bito.matchCategory(bito.toLatin(p.category || ''), cats);
      enriched.push({
        ai_name: latinName,
        original_name: origName,
        barcode: bc,
        plu: '',
        quantity: Number(p.quantity || 1),
        unit_id: unitId,
        unit_label: unitLabel,
        is_weight: isWeight,
        purchase_price: Number(p.purchase_price || 0),
        selling_price: Number(p.selling_price || 0),
        category_id: catObj ? (catObj._id || catObj.id) : '',
        category_name: catObj ? catObj.name : '',
        is_new: !found,
        matched_id: found ? (found._id || found.id) : '',
        matched_name: found ? found.name : '',
        matched_stock: found ? bito.extractStock(found) : 0,
        candidates: candidates.slice(0, 10).map((c) => {
          const cid = c._id || c.id;
          const pr = pricesMap.get(cid) || { cost: 0, sell: 0 };
          return {
            id: cid,
            name: c.name || '',
            stock: bito.extractStock(c),
            unit: bito.extractUnitName(c),
            cost: pr.cost,
            sell: pr.sell,
            barcode: String(c.barcode || c.barcodes?.[0]?.barcode || ''),
          };
        }),
      });
    }

    const topSups = await ai.aiRankSuppliers(result.supplier || '', enriched.map((e) => e.ai_name), sups);
    res.json({
      products: enriched,
      invoice_number: result.invoice_number || '',
      supplier_hint: result.supplier || '',
      suggested_suppliers: topSups.map((s) => ({ id: s._id || s.id, name: s.name || '' })),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/invoice/submit', requireAuth, async (req, res) => {
  try {
    const { items = [], supplier_id = '', discount = 0 } = req.body || {};
    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({ detail: "Yuklash uchun mahsulotlar ro'yxati bo'sh" });
    }
    const unitsList = await bito.getUnits();
    const umap = bito.unitMap(unitsList);
    const defaultUnitId = umap.dona || umap['шт'] || unitsList[0]?._id || unitsList[0]?.id || '';

    const supplyEntries = [];
    const newOk = [], newFail = [], failedIndices = [];
    const createdMap = new Map(); // idx -> pid
    const touchedIds = [];

    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      if (!it || it.skip) continue;
      let pid = it.matched_id;
      if (it.is_new || !pid) {
        if (!String(it.ai_name || '').trim()) {
          newFail.push(`#${idx + 1}: Mahsulot nomi bo'sh`);
          failedIndices.push(idx);
          continue;
        }
        try {
          const created = await bito.createProduct({
            name: it.ai_name,
            barcode: it.barcode || '',
            unitId: it.unit_id || defaultUnitId,
            purchasePrice: Math.max(0, Number(it.purchase_price) || 0),
            sellingPrice: Math.max(0, Number(it.selling_price) || 0),
            categoryId: it.category_id || null,
            plu: String(it.plu || '').trim(),
          });
          pid = created._id || created.id || '';
          if (pid) {
            newOk.push(it.ai_name);
            createdMap.set(idx, pid);
            touchedIds.push(pid);
          } else {
            newFail.push(`${it.ai_name}: Bito mahsulot ID sini qaytarmadi`);
            failedIndices.push(idx);
            continue;
          }
        } catch (e) {
          newFail.push(e.message);
          failedIndices.push(idx);
          continue;
        }
      }
      const qtyNum = Number(it.quantity) || 0;
      if (pid && qtyNum > 0) {
        supplyEntries.push({
          idx,
          name: it.ai_name || '',
          product_id: pid,
          amount: qtyNum,
          cost: Math.max(0, Number(it.purchase_price) || 0),
          selling_price: Math.max(0, Number(it.selling_price) || 0),
        });
      }
    }

    if (!supplyEntries.length && newFail.length && !newOk.length) {
      return res.status(400).json({
        detail: newFail.join(' | '),
        new_ok: newOk,
        new_fail: newFail,
        failed_indices: failedIndices,
        created_products: Object.fromEntries(createdMap),
        count: 0,
      });
    }

    let purchaseId = null;
    let purchaseCount = 0;
    const sidClean = !supplier_id || supplier_id === 'none' ? '' : supplier_id;
    const discNum = Number(discount || 0);

    if (supplyEntries.length) {
      try {
        const pRes = await bito.createPurchase({
          items: supplyEntries,
          supplierId: sidClean,
          discount: discNum,
          note: '0709 mbt',
        });
        purchaseId = pRes._id || pRes.id || null;
        purchaseCount = supplyEntries.length;
        for (const s of supplyEntries) touchedIds.push(s.product_id);
      } catch (batchErr) {
        if (discNum <= 0 && supplyEntries.length > 1) {
          for (const s of supplyEntries) {
            try {
              const oneRes = await bito.createPurchase({
                items: [s],
                supplierId: sidClean,
                discount: 0,
                note: '0709 mbt',
              });
              if (!purchaseId) purchaseId = oneRes._id || oneRes.id || null;
              purchaseCount++;
              touchedIds.push(s.product_id);
            } catch (oneErr) {
              newFail.push(`${s.name || s.product_id}: ${oneErr.message}`);
              failedIndices.push(s.idx);
            }
          }
        } else {
          for (const s of supplyEntries) failedIndices.push(s.idx);
          const updated_products = await buildUpdatedProducts(touchedIds);
          return res.status(400).json({
            detail: batchErr.message,
            new_ok: newOk,
            new_fail: [...newFail, batchErr.message],
            failed_indices: [...new Set(failedIndices)],
            created_products: Object.fromEntries(createdMap),
            updated_products,
            catalog_version: bito.getCatalogVersion(),
            count: 0,
          });
        }
      }
    }

    const updated_products = await buildUpdatedProducts(touchedIds);
    const allFailed = purchaseCount === 0 && newFail.length > 0 && newOk.length === 0;
    if (allFailed) {
      return res.status(400).json({
        detail: newFail.join(' | '),
        new_ok: newOk,
        new_fail: newFail,
        failed_indices: [...new Set(failedIndices)],
        created_products: Object.fromEntries(createdMap),
        updated_products,
        catalog_version: bito.getCatalogVersion(),
        count: 0,
      });
    }

    res.json({
      ok: newFail.length === 0,
      new_ok: newOk,
      new_fail: newFail,
      failed_indices: [...new Set(failedIndices)],
      created_products: Object.fromEntries(createdMap),
      purchase_id: purchaseId,
      count: purchaseCount || newOk.length,
      updated_products,
      catalog_version: bito.getCatalogVersion(),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

// ── AI Chatbot & Analytics ──
function fmtMoney(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ');
}

function fmtMetricList(title, rows, lineFn) {
  if (!rows.length) return `${title}: Ma'lumot topilmadi.`;
  return `${title}:\n` + rows.map((r, i) => `${i + 1}. ${lineFn(r)}`).join('\n');
}

async function handleSingleChatAction(intent, { text, reqBody, whNames, catMap, supMap, reservedPlus }) {
  const action = intent?.action || 'reply';
  if (action === 'reply') return { reply: intent.text || 'Tushundim.' };

  const period = ['today', 'yesterday', 'week', 'month'].includes(intent.period) ? intent.period : 'today';

  if (action === 'sales_report') {
    const rep = await bito.getSalesReport(period);
    return { reply: `${rep.label} hisoboti:`, report: rep };
  }

  if (action === 'employee_report') {
    const dash = await bito.getAnalyticsDashboard(period);
    const lines = dash.employees.map((e) => ({
      name: e.name,
      sub: `${e.receipts} chek | O'rtacha: ${fmtMoney(e.average_sale)} so'm | Foyda: ${fmtMoney(e.profit)} so'm`,
      value: `${fmtMoney(e.gross_sales)} so'm`,
    }));
    const textReply = fmtMetricList(
      `Xodimlar (${dash.label})`,
      dash.employees,
      (e) => `${e.name} — ${fmtMoney(e.gross_sales)} so'm (${e.receipts} chek, foyda: ${fmtMoney(e.profit)} so'm${e.refunds ? `, qaytarish: ${e.refunds} ta / ${fmtMoney(e.refund)} so'm` : ''})`
    );
    return {
      reply: textReply,
      analytics_rows: lines,
    };
  }

  if (action === 'category_sales') {
    const q = (intent.query || '').trim();
    const resCat = await bito.queryCategorySales(q, period);
    if (!resCat.matched.length) {
      const topCats = resCat.all_categories.slice(0, 8);
      return {
        reply: `"${q}" kategoriyasi bo'yicha savdo topilmadi.\n\nAsosiy kategoriyalar (${resCat.label}):\n` +
          topCats.map((c, i) => `${i + 1}. ${c.name} — ${fmtMoney(c.gross_sales)} so'm (${c.items_sold} dona/kg, foyda: ${fmtMoney(c.profit)} so'm)`).join('\n'),
        analytics_rows: topCats.map((c) => ({
          name: c.name,
          sub: `${c.items_sold} birlik | Foyda: ${fmtMoney(c.profit)} so'm (${c.margin}%)`,
          value: `${fmtMoney(c.gross_sales)} so'm`,
        })),
      };
    }
    const header = resCat.matched
      .map((c) => `${c.name}: ${fmtMoney(c.gross_sales)} so'm (${c.items_sold} birlik, sof foyda: ${fmtMoney(c.profit)} so'm, marja: ${c.margin}%)`)
      .join('\n');
    const topStr = resCat.top_products.length
      ? `\n\nIchidagi top tovarlar:\n` + resCat.top_products.slice(0, 6).map((p, i) => `${i + 1}. ${p.name} — ${p.items_sold} ${p.unit} (${fmtMoney(p.gross_sales)} so'm)`).join('\n')
      : '';
    return {
      reply: `${resCat.label} bo'yicha kategoriya:\n${header}${topStr}`,
      analytics_rows: resCat.top_products.slice(0, 8).map((p) => ({
        name: p.name,
        sub: `${p.items_sold} ${p.unit} sotilgan | Qoldiq: ${p.stock} ${p.unit}`,
        value: `${fmtMoney(p.gross_sales)} so'm`,
      })),
    };
  }

  if (action === 'product_sales') {
    const q = (intent.query || '').trim() || (reqBody?.last_product?.name || '');
    if (!q) return { reply: "Qaysi mahsulot savdosini ko'rish kerakligini yozing." };
    const resProd = await bito.queryProductSales(q, period);
    if (!resProd.items.length) {
      return { reply: `"${q}" bo'yicha mahsulot topilmadi.` };
    }
    const soldOnes = resProd.items.filter((x) => x.items_sold > 0);
    const summaryLine = soldOnes.length
      ? `Jami sotilgan: ${resProd.total_qty_sold} birlik | Tushum: ${fmtMoney(resProd.total_gross_sales)} so'm${resProd.total_est_profit > 0 ? ` | Taxminiy foyda: ${fmtMoney(resProd.total_est_profit)} so'm` : ''}`
      : `${resProd.label} davrida bu mahsulotdan sotuv bo'lmagan.`;
    const rowsText = resProd.items
      .slice(0, 8)
      .map((p, i) => `${i + 1}. ${p.name} — ${p.items_sold} ${p.unit} (${fmtMoney(p.gross_sales)} so'm) | Qoldiq: ${p.stock} ${p.unit}`)
      .join('\n');
    return {
      reply: `"${q}" (${resProd.label}):\n${summaryLine}\n\n${rowsText}`,
      analytics_rows: resProd.items.slice(0, 8).map((p) => ({
        name: p.name,
        sub: `Qoldiq: ${p.stock} ${p.unit}${p.profit_known ? ` | Taxminiy foyda: ${fmtMoney(p.est_profit)} so'm` : ''}`,
        value: `${p.items_sold} ${p.unit} (${fmtMoney(p.gross_sales)} so'm)`,
      })),
    };
  }

  if (action === 'top_products') {
    const dash = await bito.getAnalyticsDashboard(period);
    const isDemand = intent.mode === 'demand';
    const list = isDemand && dash.high_demand_low_stock.length ? dash.high_demand_low_stock : dash.top_by_sales;
    const title = isDemand ? `Talabi yuqori va zaxirasi kamaygan tovarlar (${dash.label})` : `Eng ko'p sotilgan tovarlar (${dash.label})`;
    return {
      reply: fmtMetricList(title, list.slice(0, 10), (p) =>
        `${p.name} — ${p.items_sold} ${p.unit} (${fmtMoney(p.gross_sales)} so'm) | Qoldiq: ${p.stock} ${p.unit}${p.days_cover !== null ? ` (~${p.days_cover} kun)` : ''}`
      ),
      analytics_rows: list.slice(0, 10).map((p) => ({
        name: p.name,
        sub: `Sotilgan: ${p.items_sold} ${p.unit} | Qoldiq: ${p.stock} ${p.unit}${p.days_cover !== null ? ` (~${p.days_cover} kun)` : ''}`,
        value: `${fmtMoney(p.gross_sales)} so'm`,
      })),
    };
  }

  if (action === 'profitable_products') {
    const dash = await bito.getAnalyticsDashboard(period);
    const list = dash.top_by_profit.slice(0, 10);
    return {
      reply: fmtMetricList(`Eng ko'p foyda keltirgan tovarlar (${dash.label})`, list, (p) =>
        `${p.name} — +${fmtMoney(p.est_profit)} so'm foyda (${p.items_sold} ${p.unit}, savdo: ${fmtMoney(p.gross_sales)} so'm)`
      ),
      analytics_rows: list.map((p) => ({
        name: p.name,
        sub: `${p.items_sold} ${p.unit} | Savdo: ${fmtMoney(p.gross_sales)} so'm`,
        value: `+${fmtMoney(p.est_profit)} so'm`,
      })),
    };
  }

  if (action === 'problem_products') {
    const dash = await bito.getAnalyticsDashboard(period);
    const s = dash.problem_summary;
    const list = dash.problems.slice(0, 12);
    const header = `Muammoli tovarlar (${dash.label}):\nManfiy qoldiq: ${s.negative_stock} | Qoldiq 0 (talab bor): ${s.out_of_stock_demand} | Zarar narx: ${s.selling_below_cost} | Narxi 0: ${s.missing_price} | Sotilmayotgan (14+ kun): ${s.dead_stock}`;
    return {
      reply: `${header}\n\nAsosiylari:\n` + list.map((p, i) => `${i + 1}. ${p.name} — ${p.problem_reason}`).join('\n'),
      analytics_rows: list.map((p) => ({
        name: p.name,
        sub: `Qoldiq: ${p.stock} ${p.unit} | Kelish: ${fmtMoney(p.cost)} | Sotish: ${fmtMoney(p.sell)}`,
        value: p.problem_reason,
      })),
    };
  }

  if (action === 'analytics_overview') {
    const dash = await bito.getAnalyticsDashboard(period);
    return {
      reply: `${dash.label} tahlil kartasi:`,
      report: dash.summary,
      dashboard_preview: dash,
    };
  }

  if (action === 'check_stock') {
    const q = (intent.query || text).trim();
    const items = await bito.searchProducts(q, 10);
    const enriched = await Promise.all(
      items.slice(0, 5).map((it, idx) =>
        enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: false, needCostFallback: idx < 3 })
      )
    );
    if (!enriched.length) return { reply: `"${q}" bo'yicha omborda mahsulot topilmadi.` };
    return { reply: `"${q}" bo'yicha natijalar:`, products: enriched, last_product: enriched[0] };
  }

  if (action === 'check_plu' || action === 'latest_plu') {
    const items = action === 'latest_plu'
      ? await bito.findPluProducts({ latest: true, limit: Number(intent.count || 20) })
      : await bito.findPluProducts({
          query: intent.query || '',
          pluMin: intent.min_plu !== null && intent.min_plu !== undefined ? Number(intent.min_plu) : null,
          pluMax: intent.max_plu !== null && intent.max_plu !== undefined ? Number(intent.max_plu) : null,
        });
    const enriched = await Promise.all(
      items.slice(0, 10).map((it) => enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: false, needCostFallback: false }))
    );
    return { reply: enriched.length ? `${enriched.length} ta PLU topildi:` : 'PLU topilmadi.', products: enriched };
  }

  if (action === 'filter_category') {
    const cat = bito.matchCategory(intent.query || '', await bito.getCategories());
    if (!cat) return { reply: `"${intent.query}" kategoriyasi topilmadi.` };
    const items = await bito.getProductsByCategory(cat._id || cat.id, 30);
    const enriched = await Promise.all(
      items.slice(0, 10).map((it) => enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: false, needCostFallback: false }))
    );
    return { reply: `${cat.name}: ${enriched.length} ta`, products: enriched };
  }

  if (action === 'filter_supplier') {
    const sup = bito.matchSupplierByQuery(intent.query || '', await bito.getSuppliers());
    if (!sup) return { reply: `"${intent.query}" taminotchisi topilmadi.` };
    const items = await bito.getProductsBySupplier(sup._id || sup.id, 30);
    const enriched = await Promise.all(
      items.slice(0, 10).map((it) => enrichProduct(it, whNames, catMap, supMap, { withDetails: true, needSupplier: false, needCostFallback: false }))
    );
    return { reply: `${sup.name}: ${enriched.length} ta`, products: enriched };
  }

  const cid = crypto.randomBytes(5).toString('hex');

  if (action === 'add_stock') {
    const pq = (intent.product_query || '').trim();
    const qty = Number(intent.quantity || 0);
    if (qty <= 0) return { reply: pq ? `"${pq}" uchun nechta qo'shish kerakligini yozing.` : "Nechta qo'shish kerakligini yozing." };
    const found = pq ? await bito.findByName(pq) : (reqBody?.last_product ? await bito.findByName(reqBody.last_product.name) : null);
    if (!found) return { reply: `"${pq}" topilmadi.` };
    const pid = found._id || found.id;
    const det = await bito.getProductPricesAndSupplier(pid, false, true);
    const hasCost = intent.purchase_price !== null && intent.purchase_price !== undefined;
    const hasSell = intent.selling_price !== null && intent.selling_price !== undefined;
    const cost = hasCost ? Number(intent.purchase_price) : det.cost;
    const sell = hasSell ? Number(intent.selling_price) : det.sell;

    let supId = '', supName = 'Taminotchisiz', hasSupplier = false;
    if ((intent.supplier_query || '').trim()) {
      const ms = bito.matchSupplierByQuery(intent.supplier_query, await bito.getSuppliers());
      if (ms) { supId = ms._id || ms.id; supName = ms.name; hasSupplier = true; }
    }

    let catId = found.category_id || found.category?._id || '', catName = found.category?.name || '', hasCategory = false;
    if ((intent.category_query || '').trim()) {
      const mc = bito.matchCategory(intent.category_query, await bito.getCategories());
      if (mc) { catId = mc._id || mc.id; catName = mc.name; hasCategory = true; }
    }

    if (hasCost && hasSell && hasSupplier && hasCategory) {
      pendingChat.set(cid, { action: 'add_stock', productId: pid, name: found.name, qty, cost, sell, supId, catId });
      return {
        reply: 'Tasdiqlang:',
        confirm: {
          id: cid,
          title: `Omborga qo'shish: ${found.name}`,
          details: `${found.name}\nMiqdor: +${qty} ${bito.extractUnitName(found)}\nKelish: ${cost.toLocaleString()} so'm | Sotish: ${sell.toLocaleString()} so'm\nJami: ${(qty * cost).toLocaleString()} so'm\nTaminotchi: ${supName}\nKategoriya: ${catName || 'Kategoriyasiz'}`,
        },
      };
    }

    return {
      reply: `${found.name} (+${qty} ${bito.extractUnitName(found)}) uchun ma'lumotlarni tekshiring:`,
      add_draft: {
        product_id: pid,
        name: found.name,
        unit: bito.extractUnitName(found),
        qty,
        cost,
        sell,
        sup_id: supId || 'none',
        sup_name: supName,
        cat_id: catId,
        cat_name: catName || catMap[catId] || 'Kategoriyasiz',
        missing: { cost: !hasCost, sell: !hasSell, supplier: !hasSupplier, category: !hasCategory },
      },
    };
  }

  if (action === 'rename_product') {
    const pq = (intent.product_query || '').trim();
    const newName = bito.toLatin(intent.new_name || '');
    const found = pq ? await bito.findByName(pq) : (reqBody?.last_product ? await bito.findByName(reqBody.last_product.name) : null);
    if (!found || newName.length < 3) return { reply: `"${pq || 'mahsulot'}" topilmadi yoki nom qisqa.` };
    pendingChat.set(cid, { action: 'rename_product', id: found._id || found.id, newName });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: "Nomni o'zgartirish", details: `${found.name} -> ${newName}` } };
  }

  if (action === 'update_plu' || action === 'assign_free_plu') {
    const pq = (intent.product_query || '').trim();
    const found = pq ? await bito.findByName(pq) : (reqBody?.last_product ? await bito.findByName(reqBody.last_product.name) : null);
    if (!found) return { reply: `"${pq}" topilmadi.` };
    const all = await bito.getAllProductsCached();
    const usedMap = new Map();
    let maxUsed = 0;
    for (const p of all) {
      const pl = bito.extractPlu(p);
      if (/^\d+$/.test(pl)) {
        const num = Number(pl);
        usedMap.set(num, p.name || '');
        if (num > maxUsed) maxUsed = num;
      }
    }
    let newPlu = String(intent.new_plu || '').trim();
    let note = '';
    if (action === 'assign_free_plu') {
      const hasRange = intent.min_plu !== null && intent.min_plu !== undefined;
      const lo = hasRange ? Number(intent.min_plu) : 1;
      const hi = intent.max_plu != null ? Number(intent.max_plu) : Math.max(lo + 5000, maxUsed + 50);
      const freeList = [];
      for (let n = Math.min(lo, hi); n <= Math.max(lo, hi); n++) {
        if (!usedMap.has(n) && !reservedPlus.has(n)) {
          freeList.push(n);
          if (freeList.length >= 5) break;
        }
      }
      if (!freeList.length) return { reply: `${lo}-${hi} oralig'ida bo'sh PLU yo'q.` };
      reservedPlus.add(freeList[0]);
      newPlu = String(freeList[0]);
      note = `\nTahlil: ${usedMap.size} ta PLU band. Bo'sh PLU lar: ${freeList.join(', ')}\nTavsiya: ${newPlu}`;
    } else if (/^\d+$/.test(newPlu) && usedMap.has(Number(newPlu))) {
      note = `\nDiqqat: ${newPlu} PLU hozir "${usedMap.get(Number(newPlu))}" da band!`;
    }
    pendingChat.set(cid, { action: 'update_plu', id: found._id || found.id, newPlu });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: `PLU biriktirish: ${found.name}`, details: `${found.name}\nYangi PLU: ${newPlu}${note}` } };
  }

  if (action === 'move_category') {
    const pq = (intent.product_query || '').trim();
    const cq = (intent.category_name || '').trim();
    const matches = pq ? await bito.searchProducts(pq, 15) : [];
    if (!matches.length || !cq) return { reply: 'Mahsulot yoki kategoriya topilmadi.' };
    const cat = bito.matchCategory(cq, await bito.getCategories());
    const catName = cat ? cat.name : bito.toLatin(cq);
    pendingChat.set(cid, { action: 'move_category', ids: matches.map((m) => m._id || m.id), catId: cat ? (cat._id || cat.id) : '', catName, createCat: !cat });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: "Kategoriyaga o'tkazish", details: `${matches.length} ta mahsulot\nKategoriya: ${catName} (${cat ? 'mavjud' : 'yangi yaratiladi'})` } };
  }

  if (action === 'create_supplier') {
    const name = bito.toLatin(intent.name || '');
    pendingChat.set(cid, { action: 'create_supplier', name, phone: intent.phone || '' });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: 'Yangi taminotchi', details: name } };
  }

  if (action === 'create_category') {
    const name = bito.toLatin(intent.name || '');
    pendingChat.set(cid, { action: 'create_category', name });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: 'Yangi kategoriya', details: name } };
  }

  if (action === 'rename_supplier') {
    const sup = bito.matchSupplierByQuery(intent.supplier_query || '', await bito.getSuppliers());
    const newName = bito.toLatin(intent.new_name || '');
    if (!sup) return { reply: 'Taminotchi topilmadi.' };
    pendingChat.set(cid, { action: 'rename_supplier', id: sup._id || sup.id, newName });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: "Taminotchini o'zgartirish", details: `${sup.name} -> ${newName}` } };
  }

  if (action === 'update_price') {
    const pq = (intent.product_query || '').trim();
    const found = pq ? await bito.findByName(pq) : (reqBody?.last_product ? await bito.findByName(reqBody.last_product.name) : null);
    if (!found) return { reply: `"${pq}" topilmadi.` };
    const nc = intent.purchase_price !== null && intent.purchase_price !== undefined ? Number(intent.purchase_price) : null;
    const ns = intent.selling_price !== null && intent.selling_price !== undefined ? Number(intent.selling_price) : null;
    if (nc === null && ns === null) return { reply: `"${found.name}" uchun yangi kelish yoki sotish narxini yozing.` };
    const pid = found._id || found.id;
    const curPr = await bito.getProductPrices(pid);
    pendingChat.set(cid, { action: 'update_price', id: pid, name: found.name, newCost: nc, newSell: ns });
    const parts = [
      `Hozirgi: Kelish ${curPr.cost.toLocaleString()} | Sotish ${curPr.sell.toLocaleString()} so'm`,
    ];
    if (nc !== null) parts.push(`Yangi kelish: ${nc.toLocaleString()} so'm`);
    if (ns !== null) parts.push(`Yangi sotish: ${ns.toLocaleString()} so'm`);
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: `Narxni o'zgartirish`, details: `${found.name}\n${parts.join('\n')}` } };
  }

  if (action === 'delete_product') {
    const pq = (intent.product_query || '').trim();
    const found = pq ? await bito.findByName(pq) : (reqBody?.last_product ? await bito.findByName(reqBody.last_product.name) : null);
    if (!found) return { reply: `"${pq}" topilmadi.` };
    pendingChat.set(cid, { action: 'delete_product', id: found._id || found.id, name: found.name });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: "Mahsulotni o'chirish", details: `${found.name}\nDiqqat: Bito.uz dan o'chiriladi.` } };
  }

  if (action === 'capitalize_products') {
    let prods = [];
    if (intent.category_query) {
      const cat = bito.matchCategory(intent.category_query, await bito.getCategories());
      if (!cat) return { reply: `"${intent.category_query}" kategoriyasi topilmadi.` };
      prods = await bito.getProductsByCategory(cat._id || cat.id, 1000);
    } else if (intent.supplier_query) {
      const sup = bito.matchSupplierByQuery(intent.supplier_query, await bito.getSuppliers());
      if (!sup) return { reply: `"${intent.supplier_query}" taminotchisi topilmadi.` };
      prods = await bito.getProductsBySupplier(sup._id || sup.id, 1000);
    } else {
      prods = await bito.getAllProductsCached(true);
    }
    const targets = prods
      .filter((p) => (p.name || '').trim() && /^[a-zа-яўқғҳ]/.test((p.name || '').trim()))
      .map((p) => ({ id: p._id || p.id, new: p.name.trim()[0].toUpperCase() + p.name.trim().slice(1) }));
    if (!targets.length) return { reply: "Barcha mahsulotlarning bosh harfi allaqachon katta harfda." };
    pendingChat.set(cid, { action: 'capitalize_products', targets });
    return { reply: 'Tasdiqlang:', confirm: { id: cid, title: 'Bosh harfni katta qilish', details: `${targets.length} ta mahsulot (${targets[0].new}...)` } };
  }

  return { reply: "Buyruqni aniqroq yozing." };
}

app.post('/api/chat', requireAuth, async (req, res) => {
  try {
    const text = String(req.body?.message || '').trim();
    if (!text) return res.json({ reply: 'Xabar yozing.' });

    let parsed;
    try {
      parsed = await ai.aiChatIntent(text, req.body?.history || [], req.body?.last_product || null);
    } catch {
      parsed = { action: 'reply', text: "AI vaqtincha band, qayta urinib ko'ring." };
    }

    const actionList = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.actions) && parsed.actions.length
      ? parsed.actions
      : [parsed];

    if (actionList.length === 1 && (actionList[0]?.action || 'reply') === 'reply') {
      return res.json({ reply: actionList[0].text || 'Tushundim.' });
    }

    const [{ whNames, catMap, supMap }] = await Promise.all([
      getMaps(),
      bito.getAllProductsCached(),
      bito.getAllPricesCached(),
    ]);
    const reservedPlus = new Set();

    const results = [];
    for (const itemIntent of actionList.slice(0, 20)) {
      results.push(
        await handleSingleChatAction(itemIntent, {
          text,
          reqBody: req.body,
          whNames,
          catMap,
          supMap,
          reservedPlus,
        })
      );
    }

    if (results.length === 1) {
      return res.json(results[0]);
    }

    const confirms = results.map((r) => r.confirm).filter(Boolean);
    const add_drafts = results.map((r) => r.add_draft).filter(Boolean);
    const products = results.flatMap((r) => r.products || []);
    const analytics_rows = results.flatMap((r) => r.analytics_rows || []);
    const report = results.find((r) => r.report)?.report;
    const dashboard_preview = results.find((r) => r.dashboard_preview)?.dashboard_preview;
    const notes = results
      .filter((r) => !r.confirm && !r.add_draft && r.reply)
      .map((r) => r.reply);

    const headerParts = [];
    if (confirms.length) headerParts.push(`${confirms.length} ta amal tasdiqlash uchun tayyor:`);
    if (add_drafts.length) headerParts.push(`${add_drafts.length} ta mahsulot qo'shish uchun tayyor:`);
    if (notes.length) headerParts.push(...notes);

    res.json({
      reply: headerParts.join('\n') || 'Natija:',
      ...(products.length ? { products, last_product: products[0] } : {}),
      ...(analytics_rows.length ? { analytics_rows } : {}),
      ...(confirms.length ? { confirms } : {}),
      ...(add_drafts.length ? { add_drafts } : {}),
      ...(report ? { report } : {}),
      ...(dashboard_preview ? { dashboard_preview } : {}),
    });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.post('/api/chat/confirm', requireAuth, async (req, res) => {
  try {
    if (req.body?.direct_add) {
      const d = req.body.direct_add;
      if (d.cat_id) {
        await bito.updateProduct(d.product_id, { newCategoryId: d.cat_id }).catch(() => {});
      }
      await bito.createPurchase({
        items: [{
          product_id: d.product_id,
          amount: Number(d.qty || 1),
          cost: Number(d.cost || 0),
          selling_price: Number(d.sell || 0),
        }],
        supplierId: !d.sup_id || d.sup_id === 'none' ? '' : d.sup_id,
        note: '0709 mbt',
      });
      const updated_products = await buildUpdatedProducts([d.product_id]);
      return res.json({ ok: true, reply: `${d.name} ga +${d.qty} qo'shildi.`, updated_products, catalog_version: bito.getCatalogVersion() });
    }

    const p = pendingChat.get(req.body?.confirm_id);
    pendingChat.delete(req.body?.confirm_id);
    if (!p) return res.json({ ok: false, reply: 'Tasdiqlash muddati tugagan.' });
    if (!req.body?.approve) return res.json({ ok: true, reply: 'Bekor qilindi.' });

    if (p.action === 'add_stock') {
      if (p.catId) {
        await bito.updateProduct(p.productId, { newCategoryId: p.catId }).catch(() => {});
      }
      await bito.createPurchase({
        items: [{ product_id: p.productId, amount: p.qty, cost: p.cost, selling_price: p.sell }],
        supplierId: p.supId,
        note: '0709 mbt',
      });
      const updated_products = await buildUpdatedProducts([p.productId]);
      return res.json({ ok: true, reply: `${p.name} ga +${p.qty} qo'shildi.`, updated_products, catalog_version: bito.getCatalogVersion() });
    }
    if (p.action === 'rename_product') {
      await bito.updateProduct(p.id, { newName: p.newName });
      const updated_products = await buildUpdatedProducts([p.id]);
      return res.json({ ok: true, reply: `Nom o'zgartirildi: ${p.newName}`, updated_products, catalog_version: bito.getCatalogVersion() });
    }
    if (p.action === 'update_plu') {
      const out = await bito.updateProduct(p.id, { newPlu: p.newPlu });
      const updated_products = await buildUpdatedProducts([p.id]);
      return res.json({
        ok: true,
        reply: out.pluSaved ? `PLU yangilandi: ${p.newPlu}` : `Bito API PLU ni saqlashga ruxsat bermadi. Bito.uz dan ${p.newPlu} ni kiriting.`,
        updated_products,
        catalog_version: bito.getCatalogVersion(),
      });
    }
    if (p.action === 'move_category') {
      let cid = p.catId;
      if (p.createCat || !cid) {
        const nc = await bito.createCategory(p.catName);
        cid = nc._id || nc.id || '';
      }
      for (const pid of p.ids) await bito.updateProduct(pid, { newCategoryId: cid });
      const updated_products = await buildUpdatedProducts(p.ids);
      return res.json({ ok: true, reply: `${p.ids.length} ta mahsulot "${p.catName}" kategoriyasiga o'tkazildi.`, updated_products, catalog_version: bito.getCatalogVersion() });
    }
    if (p.action === 'create_supplier') {
      await bito.createSupplier(p.name, p.phone);
      return res.json({ ok: true, reply: `Taminotchi yaratildi: ${p.name}` });
    }
    if (p.action === 'create_category') {
      await bito.createCategory(p.name);
      return res.json({ ok: true, reply: `Kategoriya yaratildi: ${p.name}` });
    }
    if (p.action === 'rename_supplier') {
      await bito.updateSupplierName(p.id, p.newName);
      return res.json({ ok: true, reply: `Taminotchi nomi o'zgartirildi: ${p.newName}` });
    }
    if (p.action === 'update_price') {
      await bito.updateProduct(p.id, { newCost: p.newCost, newSell: p.newSell });
      const updated_products = await buildUpdatedProducts([p.id]);
      return res.json({ ok: true, reply: `${p.name} narxi yangilandi.`, updated_products, catalog_version: bito.getCatalogVersion() });
    }
    if (p.action === 'delete_product') {
      await bito.deleteProduct(p.id);
      return res.json({ ok: true, reply: `${p.name} o'chirildi.`, deleted_id: p.id, catalog_version: bito.getCatalogVersion() });
    }
    if (p.action === 'capitalize_products') {
      for (let i = 0; i < p.targets.length; i += 5) {
        await Promise.all(p.targets.slice(i, i + 5).map((t) => bito.updateProduct(t.id, { newName: t.new })));
      }
      bito.invalidateProductsCache();
      return res.json({ ok: true, reply: `${p.targets.length} ta mahsulotning bosh harfi katta harfga o'zgartirildi.` });
    }
    res.json({ ok: false, reply: "Noma'lum amal." });
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.get('/api/analytics/dashboard', requireAuth, async (req, res) => {
  try {
    const rawP = String(req.query.period || 'today').trim();
    const period = ['today', 'yesterday', 'week', 'month'].includes(rawP) ? rawP : 'today';
    const force = req.query.force === '1';
    const data = await bito.getAnalyticsDashboard(period, force);
    res.json(data);
  } catch (e) {
    res.status(500).json({ detail: e.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Shukrona Taminot Node.js Backend http://0.0.0.0:${PORT} da ishga tushdi`);
  // Server ishga tushishi bilan keshni oldindan yuklash
  Promise.all([getMaps(), bito.getAllProductsCached(), bito.getPriceIds(), bito.getAllPricesCached()]).catch(() => {});
});
