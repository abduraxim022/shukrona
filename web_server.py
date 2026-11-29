"""
Shukrona Taminot — FastAPI Web Backend
======================================
Serves the React (TSX) web app and exposes REST APIs backed by Bito.uz & Gemini AI.
"""

import os
import re
import hmac
import hashlib
import asyncio
import logging
from pathlib import Path
from typing import Optional, Any

from fastapi import FastAPI, HTTPException, Request, Response, UploadFile, File, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import bot

logger = logging.getLogger("web_server")

WEB_PIN = os.getenv("WEB_PIN", "0709").strip() or "0709"
_SECRET = f"{WEB_PIN}:{bot.BITO_API_KEY}".encode("utf-8")
_COOKIE_NAME = "shukrona_auth"
_DIST_DIR = Path(__file__).parent / "web" / "dist"

app = FastAPI(title="Shukrona Taminot Web")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Pending chatbot confirmations keyed by short token
_PENDING_CHAT: dict[str, dict[str, Any]] = {}


def _make_token() -> str:
    return hmac.new(_SECRET, b"shukrona-session-v1", hashlib.sha256).hexdigest()


def _verify_token(token: Optional[str]) -> bool:
    if not token:
        return False
    return hmac.compare_digest(token, _make_token())


def require_auth(request: Request):
    token = request.cookies.get(_COOKIE_NAME) or request.headers.get("X-Auth-Token")
    if not _verify_token(token):
        raise HTTPException(status_code=401, detail="Avval PIN kod bilan kiring")


async def _enrich_product(it: dict, wh_names: dict, cat_map: dict, sup_map: dict, with_prices: bool = True) -> dict:
    pid = it.get("_id") or it.get("id") or ""
    cost, sell = (0.0, 0.0)
    if with_prices and pid:
        cost, sell = await bot.get_product_prices(pid)
    cat_id = it.get("category_id") or (it.get("category") or {}).get("_id") or ""
    cat_name = (it.get("category") or {}).get("name") or cat_map.get(cat_id, "") or "Kategoriyasiz"
    sup_ids = it.get("supplier_ids") or []
    sup_names = [sup_map[sid] for sid in sup_ids if sid in sup_map]
    return {
        "id": pid,
        "name": it.get("name", ""),
        "sku": str(it.get("sku") or ""),
        "barcode": str(it.get("barcode") or ""),
        "plu": bot._extract_plu(it),
        "stock": bot._extract_stock(it),
        "unit": bot._extract_unit_name(it),
        "breakdown": bot._extract_stock_breakdown(it, wh_names),
        "cost": cost,
        "sell": sell,
        "category_id": cat_id,
        "category_name": cat_name,
        "supplier_ids": sup_ids,
        "supplier_names": sup_names,
    }


async def _get_maps():
    wh_names, cats, sups, units = await asyncio.gather(
        bot.get_warehouses_map(),
        bot.get_categories(),
        bot.get_suppliers(),
        bot.get_units(),
    )
    cat_map = {(c.get("_id") or c.get("id")): c.get("name", "") for c in cats}
    sup_map = {(s.get("_id") or s.get("id")): s.get("name", "") for s in sups}
    return wh_names, cats, sups, units, cat_map, sup_map


# ── Auth ──────────────────────────────────────────────────────────

class LoginReq(BaseModel):
    pin: str


@app.post("/api/auth/login")
async def api_login(body: LoginReq, response: Response):
    if body.pin.strip() != WEB_PIN:
        raise HTTPException(status_code=401, detail="PIN kod noto'g'ri")
    tok = _make_token()
    response.set_cookie(
        key=_COOKIE_NAME,
        value=tok,
        httponly=True,
        samesite="lax",
        max_age=60 * 60 * 24 * 30,
    )
    return {"ok": True, "token": tok}


@app.post("/api/auth/logout")
async def api_logout(response: Response):
    response.delete_cookie(_COOKIE_NAME)
    return {"ok": True}


@app.get("/api/auth/check")
async def api_auth_check(request: Request):
    token = request.cookies.get(_COOKIE_NAME) or request.headers.get("X-Auth-Token")
    return {"authenticated": _verify_token(token)}


# ── Meta ──────────────────────────────────────────────────────────

@app.get("/api/meta", dependencies=[Depends(require_auth)])
async def api_meta():
    wh_names, cats, sups, units, _, _ = await _get_maps()
    return {
        "org_id": bot.ORG_ID,
        "warehouse_id": bot.WAREHOUSE_ID,
        "warehouse_name": wh_names.get(bot.WAREHOUSE_ID, ""),
        "categories": [{"id": c.get("_id") or c.get("id"), "name": c.get("name", "")} for c in cats],
        "suppliers": [{"id": s.get("_id") or s.get("id"), "name": s.get("name", "")} for s in sups],
        "units": [{"id": u.get("_id") or u.get("id"), "name": u.get("name", ""), "short_name": u.get("short_name", "")} for u in units],
    }


# ── Products & Search ─────────────────────────────────────────────

@app.get("/api/products/search", dependencies=[Depends(require_auth)])
async def api_search(q: str = "", limit: int = 24):
    q = q.strip()
    if not q:
        return {"items": []}
    wh_names, _, _, _, cat_map, sup_map = await _get_maps()
    items = []
    if q.isdigit():
        one = await bot.find_by_barcode(q)
        if one:
            items = [one]
    if not items:
        items = await bot.search_products(q, limit=min(limit, 40))
    enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=True) for it in items[:20]))
    return {"items": enriched}


@app.get("/api/products/by-barcode", dependencies=[Depends(require_auth)])
async def api_by_barcode(code: str):
    code = code.strip()
    if not code:
        raise HTTPException(400, "Shtrix-kod bo'sh")
    it = await bot.find_by_barcode(code)
    if not it:
        return {"item": None}
    wh_names, _, _, _, cat_map, sup_map = await _get_maps()
    return {"item": await _enrich_product(it, wh_names, cat_map, sup_map, with_prices=True)}


@app.get("/api/products/by-category", dependencies=[Depends(require_auth)])
async def api_by_category(category_id: str, limit: int = 50):
    wh_names, _, _, _, cat_map, sup_map = await _get_maps()
    items = await bot.get_products_by_category(category_id, limit=min(limit, 100))
    enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items))
    return {"items": enriched}


@app.get("/api/products/by-supplier", dependencies=[Depends(require_auth)])
async def api_by_supplier(supplier_id: str, limit: int = 50):
    wh_names, _, _, _, cat_map, sup_map = await _get_maps()
    items = await bot.get_products_by_supplier(supplier_id, limit=min(limit, 100))
    enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items))
    return {"items": enriched}


@app.get("/api/products/plu", dependencies=[Depends(require_auth)])
async def api_plu(q: str = "", min_plu: Optional[int] = None, max_plu: Optional[int] = None, latest: bool = False):
    wh_names, _, _, _, cat_map, sup_map = await _get_maps()
    items = await bot.find_plu_products(q, limit=60, latest=latest, plu_min=min_plu, plu_max=max_plu)
    enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items[:40]))
    return {"items": enriched}


class CreateProductReq(BaseModel):
    existing_product_id: Optional[str] = None
    name: str = ""
    unit_id: str = ""
    barcode: str = ""
    plu: str = ""
    category_id: Optional[str] = None
    quantity: float = 0.0
    purchase_price: float = 0.0
    selling_price: float = 0.0
    supplier_id: Optional[str] = None  # None or "" or "none" => Taminotchisiz


@app.post("/api/products/create", dependencies=[Depends(require_auth)])
async def api_create_product(body: CreateProductReq):
    pid = body.existing_product_id
    created_new = False
    if not pid:
        if not body.name.strip():
            raise HTTPException(400, "Mahsulot nomi bo'sh")
        unit_id = body.unit_id
        if not unit_id:
            units = await bot.get_units()
            umap = bot._unit_map(units)
            unit_id = umap.get("dona") or umap.get("шт") or ((units[0].get("_id") or units[0].get("id")) if units else "")
        created = await bot.create_product(
            name=body.name.strip(),
            barcode=body.barcode.strip(),
            unit_id=unit_id,
            purchase_price=body.purchase_price,
            selling_price=body.selling_price,
            category_id=body.category_id or None,
            plu=body.plu.strip(),
            is_weight=False,
        )
        pid = created.get("_id") or created.get("id")
        if not pid:
            raise HTTPException(500, "Bito mahsulot ID sini qaytarmadi")
        created_new = True
        bot._products_cache_ts = 0.0

    purchase_res = None
    if body.quantity > 0:
        sup_id = "" if (not body.supplier_id or body.supplier_id == "none") else body.supplier_id
        purchase_res = await bot.create_purchase(
            items=[{
                "product_id": pid,
                "amount": body.quantity,
                "cost": body.purchase_price,
                "selling_price": body.selling_price,
            }],
            supplier_id=sup_id,
            note="0709 mbt",
        )
        bot._products_cache_ts = 0.0

    return {
        "ok": True,
        "product_id": pid,
        "created_new": created_new,
        "purchase_id": (purchase_res.get("_id") or purchase_res.get("id")) if purchase_res else None,
    }


class UpdateProductReq(BaseModel):
    product_id: str
    new_name: Optional[str] = None
    new_plu: Optional[str] = None
    new_barcode: Optional[str] = None
    new_category_id: Optional[str] = None


@app.post("/api/products/update", dependencies=[Depends(require_auth)])
async def api_update_product(body: UpdateProductReq):
    _, plu_saved, refetched = await bot.update_product(
        body.product_id,
        new_name=body.new_name,
        new_plu=body.new_plu,
        new_barcode=body.new_barcode,
        new_category_id=body.new_category_id,
    )
    return {"ok": True, "plu_saved": plu_saved, "product": refetched}


class CapitalizeReq(BaseModel):
    category_id: Optional[str] = None
    supplier_id: Optional[str] = None
    dry_run: bool = True


@app.post("/api/products/capitalize", dependencies=[Depends(require_auth)])
async def api_capitalize(body: CapitalizeReq):
    bot._products_cache_ts = 0.0
    if body.category_id:
        prods = await bot.get_products_by_category(body.category_id, limit=1000)
    elif body.supplier_id:
        prods = await bot.get_products_by_supplier(body.supplier_id, limit=1000)
    else:
        prods = await bot.get_all_products_cached()

    targets = []
    for p in prods:
        pid = p.get("_id") or p.get("id")
        raw_name = (p.get("name") or "").strip()
        if pid and raw_name and raw_name[0].isalpha() and raw_name[0].islower():
            targets.append({"id": pid, "old": raw_name, "new": raw_name[0].upper() + raw_name[1:]})

    if body.dry_run:
        return {"count": len(targets), "preview": targets[:15]}

    sem = asyncio.Semaphore(5)
    ok_cnt, fail_cnt = 0, 0

    async def _upd(t):
        nonlocal ok_cnt, fail_cnt
        async with sem:
            try:
                await bot.update_product(t["id"], new_name=t["new"])
                ok_cnt += 1
            except Exception:
                fail_cnt += 1

    await asyncio.gather(*(_upd(t) for t in targets))
    bot._products_cache_ts = 0.0
    return {"ok": True, "updated": ok_cnt, "failed": fail_cnt}


# ── Suppliers & Categories ────────────────────────────────────────

class CreateSupReq(BaseModel):
    name: str
    phone: str = ""


@app.post("/api/suppliers/create", dependencies=[Depends(require_auth)])
async def api_create_supplier(body: CreateSupReq):
    res = await bot.create_supplier(body.name, body.phone)
    return {"ok": True, "data": res}


class CreateCatReq(BaseModel):
    name: str


@app.post("/api/categories/create", dependencies=[Depends(require_auth)])
async def api_create_category(body: CreateCatReq):
    res = await bot.create_category(body.name)
    return {"ok": True, "data": res}


# ── Invoice & Barcode Image AI ────────────────────────────────────

@app.post("/api/barcode/scan-image", dependencies=[Depends(require_auth)])
async def api_scan_barcode_image(file: UploadFile = File(...)):
    img_bytes = await file.read()
    info = await asyncio.to_thread(bot.ai_classify_photo, img_bytes)
    barcode = re.sub(r"\D", "", str(info.get("barcode") or ""))
    hint = (info.get("product_hint") or "").strip()
    return {"barcode": barcode, "product_hint": hint}


@app.post("/api/invoice/analyze", dependencies=[Depends(require_auth)])
async def api_invoice_analyze(file: UploadFile = File(...)):
    img_bytes = await file.read()
    result = await asyncio.to_thread(bot.ai_read_invoice, img_bytes)
    products = result.get("products", [])
    if not products:
        return {"products": [], "suggested_suppliers": [], "invoice_number": "", "supplier_hint": ""}

    units_list, cats, sups = await asyncio.gather(
        bot.get_units(),
        bot.get_categories(),
        bot.get_suppliers(),
    )
    umap = bot._unit_map(units_list)
    dona_id = umap.get("dona") or umap.get("шт") or ((units_list[0].get("_id") or units_list[0].get("id")) if units_list else "")
    kg_id = umap.get("kg") or umap.get("кг")
    litr_id = umap.get("litr") or umap.get("л") or umap.get("l")

    enriched = []
    for p in products:
        latin_name = bot._to_latin(p.get("name", ""))
        orig_name = p.get("original_name", "")
        bc = str(p.get("barcode") or "").strip()

        candidates = []
        if bc:
            exact_bc = await bot.find_by_barcode(bc)
            if exact_bc:
                candidates.append(exact_bc)
        fuzzy_list = await bot.search_products(latin_name or orig_name, limit=5)
        seen_ids = {c.get("_id") or c.get("id") for c in candidates}
        for c in fuzzy_list:
            cid = c.get("_id") or c.get("id")
            if cid and cid not in seen_ids:
                seen_ids.add(cid)
                candidates.append(c)

        found = candidates[0] if candidates else None

        unit_key = str(p.get("unit", "dona")).lower()
        if "kg" in unit_key or "кг" in unit_key or p.get("is_weight"):
            unit_id, unit_label, is_weight = (kg_id or dona_id), "kg", True
        elif "litr" in unit_key or unit_key in ("l", "л"):
            unit_id, unit_label, is_weight = (litr_id or dona_id), "litr", False
        else:
            unit_id, unit_label, is_weight = (umap.get(unit_key) or dona_id), "dona", False

        ai_cat = bot._to_latin(p.get("category", ""))
        cat_obj = bot.match_category(ai_cat, cats)

        enriched.append({
            "ai_name": latin_name,
            "original_name": orig_name,
            "barcode": bc,
            "plu": str(p.get("plu") or ""),
            "quantity": float(p.get("quantity", 1) or 1),
            "unit_id": unit_id,
            "unit_label": unit_label,
            "is_weight": is_weight,
            "purchase_price": float(p.get("purchase_price", 0) or 0),
            "selling_price": float(p.get("selling_price", 0) or 0),
            "category_id": (cat_obj.get("_id") or cat_obj.get("id")) if cat_obj else "",
            "category_name": cat_obj.get("name", "") if cat_obj else "",
            "is_new": found is None,
            "matched_id": (found.get("_id") or found.get("id")) if found else "",
            "matched_name": found.get("name", "") if found else "",
            "matched_stock": bot._extract_stock(found) if found else 0.0,
            "candidates": [
                {
                    "id": c.get("_id") or c.get("id"),
                    "name": c.get("name", ""),
                    "stock": bot._extract_stock(c),
                    "unit": bot._extract_unit_name(c),
                }
                for c in candidates[:5]
            ],
        })

    # Rank suppliers
    sup_hint = result.get("supplier", "")
    prod_names = [e["ai_name"] for e in enriched]
    top_sups, _ = await asyncio.to_thread(bot.ai_rank_suppliers, sup_hint, prod_names, sups)

    return {
        "products": enriched,
        "invoice_number": result.get("invoice_number", ""),
        "supplier_hint": sup_hint,
        "suggested_suppliers": [{"id": s.get("_id") or s.get("id"), "name": s.get("name", "")} for s in top_sups[:8]],
    }


class InvoiceSubmitItem(BaseModel):
    is_new: bool
    skip: bool = False
    matched_id: str = ""
    ai_name: str
    barcode: str = ""
    plu: str = ""
    quantity: float
    unit_id: str
    is_weight: bool = False
    purchase_price: float
    selling_price: float = 0.0
    category_id: str = ""


class InvoiceSubmitReq(BaseModel):
    items: list[InvoiceSubmitItem]
    supplier_id: str = ""  # "" or "none" => Taminotchisiz
    discount: float = 0.0


@app.post("/api/invoice/submit", dependencies=[Depends(require_auth)])
async def api_invoice_submit(body: InvoiceSubmitReq):
    supply_items = []
    new_ok, new_fail = [], []

    for it in body.items:
        if it.skip:
            continue
        pid = it.matched_id
        if it.is_new or not pid:
            try:
                created = await bot.create_product(
                    name=it.ai_name,
                    barcode=it.barcode,
                    unit_id=it.unit_id,
                    purchase_price=it.purchase_price,
                    selling_price=it.selling_price,
                    category_id=it.category_id or None,
                    plu=it.plu,
                    is_weight=it.is_weight,
                )
                pid = created.get("_id") or created.get("id") or ""
                if pid:
                    new_ok.append(it.ai_name)
                else:
                    new_fail.append(it.ai_name)
            except Exception as e:
                new_fail.append(f"{it.ai_name}: {e}")
                continue
        if pid:
            supply_items.append({
                "product_id": pid,
                "amount": it.quantity,
                "cost": it.purchase_price,
                "selling_price": it.selling_price,
            })

    purchase_id = None
    if supply_items:
        sup_id = "" if (not body.supplier_id or body.supplier_id == "none") else body.supplier_id
        res = await bot.create_purchase(
            items=supply_items,
            supplier_id=sup_id,
            discount=body.discount,
            note="0709 mbt",
        )
        purchase_id = res.get("_id") or res.get("id")
        bot._products_cache_ts = 0.0

    return {
        "ok": True,
        "new_ok": new_ok,
        "new_fail": new_fail,
        "purchase_id": purchase_id,
        "count": len(supply_items),
    }


# ── AI Chatbot with Confirmation ──────────────────────────────────

class ChatReq(BaseModel):
    message: str
    history: list[str] = []
    last_product: Optional[dict] = None


@app.post("/api/chat", dependencies=[Depends(require_auth)])
async def api_chat(body: ChatReq):
    text = body.message.strip()
    if not text:
        return {"reply": "Xabar yozing."}

    try:
        intent = await asyncio.to_thread(bot.ai_chat_intent, text, body.history[-6:], body.last_product)
    except Exception:
        intent = bot._local_chat_fallback(text) or {"action": "reply", "text": "AI vaqtincha band, qayta urinib ko'ring."}

    action = intent.get("action", "reply")

    # Read-only actions execute immediately
    if action == "reply":
        return {"reply": intent.get("text", "Tushundim.")}

    if action == "check_stock":
        q = (intent.get("query") or text).strip()
        wh_names, _, _, _, cat_map, sup_map = await _get_maps()
        items = await bot.search_products(q, limit=8)
        enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=True) for it in items[:6]))
        if not enriched:
            return {"reply": f"😕 «{q}» bo'yicha mahsulot topilmadi."}
        return {
            "reply": f"📦 «{q}» bo'yicha {len(enriched)} ta mahsulot topildi:",
            "products": enriched,
            "last_product": enriched[0],
        }

    if action in ("check_plu", "latest_plu"):
        wh_names, _, _, _, cat_map, sup_map = await _get_maps()
        if action == "latest_plu":
            items = await bot.find_plu_products("", limit=int(intent.get("count") or 20), latest=True)
            lbl = "Eng oxirgi PLU kodlar"
        else:
            q = (intent.get("query") or "").strip()
            lo = int(intent["min_plu"]) if intent.get("min_plu") is not None else None
            hi = int(intent["max_plu"]) if intent.get("max_plu") is not None else None
            items = await bot.find_plu_products(q, limit=40, plu_min=lo, plu_max=hi)
            lbl = f"PLU ({lo}-{hi})" if (lo is not None or hi is not None) else f"PLU ({q or 'barchasi'})"
        enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items[:20]))
        return {
            "reply": f"🔢 {lbl}: {len(enriched)} ta topildi" if enriched else f"😕 {lbl} topilmadi.",
            "products": enriched,
        }

    if action == "filter_category":
        cq = (intent.get("query") or "").strip()
        cats = await bot.get_categories()
        cat = bot.match_category(cq, cats)
        if not cat:
            return {"reply": f"😕 «{cq}» kategoriyasi topilmadi."}
        wh_names, _, _, _, cat_map, sup_map = await _get_maps()
        items = await bot.get_products_by_category(cat.get("_id") or cat.get("id"), limit=30)
        enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items[:20]))
        return {"reply": f"📂 {cat.get('name','')}: {len(enriched)} ta", "products": enriched}

    if action == "filter_supplier":
        sq = (intent.get("query") or "").strip()
        sups = await bot.get_suppliers()
        sup = bot._match_supplier_by_query(sq, sups)
        if not sup:
            return {"reply": f"😕 «{sq}» taminotchisi topilmadi."}
        wh_names, _, _, _, cat_map, sup_map = await _get_maps()
        items = await bot.get_products_by_supplier(sup.get("_id") or sup.get("id"), limit=30)
        enriched = await asyncio.gather(*(_enrich_product(it, wh_names, cat_map, sup_map, with_prices=False) for it in items[:20]))
        return {"reply": f"🏭 {sup.get('name','')}: {len(enriched)} ta", "products": enriched}

    # Mutating actions: build confirmation card!
    import uuid
    cid = uuid.uuid4().hex[:10]

    if action == "add_stock":
        pq = (intent.get("product_query") or "").strip()
        qty = float(intent.get("quantity") or 0)
        if qty <= 0:
            return {"reply": "❌ Nechta qo'shish kerakligini yozing (masalan: 10 ta)."}
        found = await bot.find_by_name(pq, bot._to_latin(pq)) if pq else (
            await bot.find_by_name(body.last_product["name"]) if body.last_product else None
        )
        if not found:
            return {"reply": f"😕 «{pq or 'Mahsulot'}» topilmadi."}
        pid = found.get("_id") or found.get("id")
        cost, sell = await bot.get_product_prices(pid)
        if intent.get("purchase_price"):
            cost = float(intent["purchase_price"])
        if intent.get("selling_price"):
            sell = float(intent["selling_price"])
        sq = (intent.get("supplier_query") or "").strip()
        sup_id, sup_name = "", "Taminotchisiz"
        if sq:
            sups = await bot.get_suppliers()
            m_sup = bot._match_supplier_by_query(sq, sups)
            if m_sup:
                sup_id = m_sup.get("_id") or m_sup.get("id")
                sup_name = m_sup.get("name", "")
        _PENDING_CHAT[cid] = {
            "action": "add_stock",
            "product_id": pid,
            "name": found.get("name", ""),
            "qty": qty,
            "cost": cost,
            "sell": sell,
            "supplier_id": sup_id,
        }
        return {
            "reply": "Tasdiqlang:",
            "confirm": {
                "id": cid,
                "title": "Omborga qo'shishni tasdiqlang",
                "details": f"📦 {found.get('name','')}\n➕ +{qty:g} {bot._extract_unit_name(found)}\n💰 Kelish: {cost:,.0f} so'm\n🏭 Taminotchi: {sup_name}",
            },
        }

    if action == "rename_product":
        pq = (intent.get("product_query") or "").strip()
        new_name = bot._to_latin((intent.get("new_name") or "").strip())
        found = await bot.find_by_name(pq, bot._to_latin(pq)) if pq else (
            await bot.find_by_name(body.last_product["name"]) if body.last_product else None
        )
        if not found or len(new_name) < 3:
            return {"reply": "😕 Mahsulot topilmadi yoki yangi nom juda qisqa."}
        _PENDING_CHAT[cid] = {"action": "rename_product", "id": found.get("_id") or found.get("id"), "new_name": new_name}
        return {
            "reply": "Tasdiqlang:",
            "confirm": {
                "id": cid,
                "title": "Mahsulot nomini o'zgartirish",
                "details": f"Eski: {found.get('name','')}\nYangi: {new_name}",
            },
        }

    if action in ("update_plu", "assign_free_plu"):
        pq = (intent.get("product_query") or "").strip()
        found = await bot.find_by_name(pq, bot._to_latin(pq)) if pq else (
            await bot.find_by_name(body.last_product["name"]) if body.last_product else None
        )
        if not found:
            return {"reply": f"😕 «{pq or 'Mahsulot'}» topilmadi."}
        if action == "assign_free_plu":
            lo = int(intent.get("min_plu") or 1)
            hi = int(intent["max_plu"]) if intent.get("max_plu") is not None else (lo + 5000)
            all_prods = await bot.get_all_products_cached()
            used = {int(bot._extract_plu(p)) for p in all_prods if bot._extract_plu(p).isdigit()}
            free_plu = next((n for n in range(min(lo, hi), max(lo, hi) + 1) if n not in used), None)
            if free_plu is None:
                return {"reply": f"😕 {lo}-{hi} oralig'ida bo'sh PLU qolmagan."}
            new_plu = str(free_plu)
        else:
            new_plu = str(intent.get("new_plu") or "").strip()
        _PENDING_CHAT[cid] = {"action": "update_plu", "id": found.get("_id") or found.get("id"), "new_plu": new_plu}
        return {
            "reply": "Tasdiqlang:",
            "confirm": {
                "id": cid,
                "title": "PLU kodini o'zgartirish",
                "details": f"📦 {found.get('name','')}\n🔢 Yangi PLU: {new_plu}",
            },
        }

    if action == "move_category":
        pq = (intent.get("product_query") or "").strip()
        cq = (intent.get("category_name") or "").strip()
        matches = await bot.search_products(pq, limit=15) if pq else (
            [await bot.find_by_name(body.last_product["name"])] if body.last_product else []
        )
        matches = [m for m in matches if m]
        if not matches or not cq:
            return {"reply": "😕 Mahsulot yoki kategoriya topilmadi."}
        cats = await bot.get_categories()
        cat = bot.match_category(cq, cats)
        cat_name = cat.get("name", "") if cat else bot._to_latin(cq)
        _PENDING_CHAT[cid] = {
            "action": "move_category",
            "ids": [m.get("_id") or m.get("id") for m in matches],
            "cat_id": (cat.get("_id") or cat.get("id")) if cat else "",
            "cat_name": cat_name,
            "create_cat": cat is None,
        }
        note = "yangi yaratiladi" if cat is None else "mavjud"
        return {
            "reply": "Tasdiqlang:",
            "confirm": {
                "id": cid,
                "title": "Kategoriyaga o'tkazish",
                "details": f"📦 {len(matches)} ta mahsulot ({matches[0].get('name','')})\n📂 Kategoriya: {cat_name} ({note})",
            },
        }

    if action == "create_supplier":
        name = bot._to_latin((intent.get("name") or "").strip())
        phone = (intent.get("phone") or "").strip()
        _PENDING_CHAT[cid] = {"action": "create_supplier", "name": name, "phone": phone}
        return {"reply": "Tasdiqlang:", "confirm": {"id": cid, "title": "Yangi taminotchi", "details": f"🏭 {name} {phone}"}}

    if action == "create_category":
        name = bot._to_latin((intent.get("name") or "").strip())
        _PENDING_CHAT[cid] = {"action": "create_category", "name": name}
        return {"reply": "Tasdiqlang:", "confirm": {"id": cid, "title": "Yangi kategoriya", "details": f"📂 {name}"}}

    if action == "rename_supplier":
        sq = (intent.get("supplier_query") or "").strip()
        new_name = bot._to_latin((intent.get("new_name") or "").strip())
        sup = bot._match_supplier_by_query(sq, await bot.get_suppliers())
        if not sup:
            return {"reply": f"😕 «{sq}» taminotchisi topilmadi."}
        _PENDING_CHAT[cid] = {"action": "rename_supplier", "id": sup.get("_id") or sup.get("id"), "new_name": new_name}
        return {"reply": "Tasdiqlang:", "confirm": {"id": cid, "title": "Taminotchi nomini o'zgartirish", "details": f"{sup.get('name','')} → {new_name}"}}

    if action == "capitalize_products":
        cat_q = (intent.get("category_query") or "").strip()
        sup_q = (intent.get("supplier_query") or "").strip()
        bot._products_cache_ts = 0.0
        if cat_q:
            cat = bot.match_category(cat_q, await bot.get_categories())
            if not cat:
                return {"reply": f"😕 «{cat_q}» kategoriyasi topilmadi."}
            prods = await bot.get_products_by_category(cat.get("_id") or cat.get("id"), limit=1000)
        elif sup_q:
            sup = bot._match_supplier_by_query(sup_q, await bot.get_suppliers())
            if not sup:
                return {"reply": f"😕 «{sup_q}» taminotchisi topilmadi."}
            prods = await bot.get_products_by_supplier(sup.get("_id") or sup.get("id"), limit=1000)
        else:
            prods = await bot.get_all_products_cached()
        targets = [
            {"id": p.get("_id") or p.get("id"), "new": p["name"].strip()[0].upper() + p["name"].strip()[1:]}
            for p in prods
            if (p.get("name") or "").strip() and (p.get("name") or "").strip()[0].isalpha() and (p.get("name") or "").strip()[0].islower()
        ]
        if not targets:
            return {"reply": "✅ Barcha mahsulotlarning bosh harfi allaqachon katta harfda!"}
        _PENDING_CHAT[cid] = {"action": "capitalize_products", "targets": targets}
        return {
            "reply": "Tasdiqlang:",
            "confirm": {
                "id": cid,
                "title": "Bosh harfni katta qilish",
                "details": f"{len(targets)} ta mahsulot yangilanadi (masalan: {targets[0]['new']})",
            },
        }

    return {"reply": "Buyruqni aniqroq yozing."}


class ChatConfirmReq(BaseModel):
    confirm_id: str
    approve: bool = True


@app.post("/api/chat/confirm", dependencies=[Depends(require_auth)])
async def api_chat_confirm(body: ChatConfirmReq):
    p = _PENDING_CHAT.pop(body.confirm_id, None)
    if not p:
        return {"ok": False, "reply": "❌ Tasdiqlash muddati tugagan."}
    if not body.approve:
        return {"ok": True, "reply": "❌ Bekor qilindi."}

    act = p["action"]
    if act == "add_stock":
        await bot.create_purchase(
            items=[{"product_id": p["product_id"], "amount": p["qty"], "cost": p["cost"], "selling_price": p["sell"]}],
            supplier_id=p["supplier_id"],
            note="0709 mbt",
        )
        bot._products_cache_ts = 0.0
        return {"ok": True, "reply": f"✅ {p['name']} ga +{p['qty']:g} qo'shildi!"}

    if act == "rename_product":
        await bot.update_product(p["id"], new_name=p["new_name"])
        return {"ok": True, "reply": f"✅ Nom o'zgartirildi: {p['new_name']}"}

    if act == "update_plu":
        _, saved, _ = await bot.update_product(p["id"], new_plu=p["new_plu"])
        if saved:
            return {"ok": True, "reply": f"✅ PLU yangilandi: {p['new_plu']}"}
        return {"ok": True, "reply": f"⚠️ Bito API mavjud mahsulot PLU sini saqlashga ruxsat bermadi. Bito.uz dan {p['new_plu']} ni kiriting."}

    if act == "move_category":
        cat_id = p["cat_id"]
        if p["create_cat"] or not cat_id:
            nc = await bot.create_category(p["cat_name"])
            cat_id = nc.get("_id") or nc.get("id") or ""
        for pid in p["ids"]:
            await bot.update_product(pid, new_category_id=cat_id)
        bot._products_cache_ts = 0.0
        return {"ok": True, "reply": f"✅ {len(p['ids'])} ta mahsulot «{p['cat_name']}» kategoriyasiga o'tkazildi!"}

    if act == "create_supplier":
        await bot.create_supplier(p["name"], p["phone"])
        return {"ok": True, "reply": f"✅ Taminotchi yaratildi: {p['name']}"}

    if act == "create_category":
        await bot.create_category(p["name"])
        return {"ok": True, "reply": f"✅ Kategoriya yaratildi: {p['name']}"}

    if act == "rename_supplier":
        await bot.update_supplier_name(p["id"], p["new_name"])
        return {"ok": True, "reply": f"✅ Taminotchi nomi o'zgartirildi: {p['new_name']}"}

    if act == "capitalize_products":
        sem = asyncio.Semaphore(5)
        ok_c = 0

        async def _u(t):
            nonlocal ok_c
            async with sem:
                await bot.update_product(t["id"], new_name=t["new"])
                ok_c += 1

        await asyncio.gather(*(_u(t) for t in p["targets"]))
        bot._products_cache_ts = 0.0
        return {"ok": True, "reply": f"✅ {ok_c} ta mahsulotning bosh harfi katta harfga o'zgartirildi!"}

    return {"ok": False, "reply": "Noma'lum amal."}


# ── Static React Frontend + UptimeRobot Health ────────────────────

if _DIST_DIR.exists() and (_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(_DIST_DIR / "assets")), name="assets")


@app.api_route("/", methods=["GET", "HEAD"])
async def serve_root():
    index_file = _DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse({"status": "OK", "app": "Shukrona Taminot"})


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(404)
    index_file = _DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse({"status": "OK"})
