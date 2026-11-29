"""
Bito.uz Taminot Telegram Boti — v6
====================================
Yangiliklar:
 - AI faktura o'qishda ruscha/kirill nomlar avtomatik Lotin (A-Z) alifbosiga o'tkaziladi
 - Dona / Kg / Litr aniq tahlil qilinadi
 - Omborda topilgan mahsulotlar nomi va qoldig'i darhol ko'rsatiladi
 - Doimiy Telegram menyu (BotCommand + pastki tugmalar paneli)
 - AI Chatbot: ombordagi qoldiqni so'rash va tasdiq bilan omborga qo'shish
 - /add — Qo'lda shablon forma orqali kiritish
"""

import os
import re
import json
import asyncio
import logging
import time
from difflib import SequenceMatcher
from typing import Optional
from datetime import date

import httpx
from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    ReplyKeyboardRemove,
    BotCommand,
    BotCommandScopeChat,
)
from telegram.ext import (
    Application,
    CommandHandler,
    MessageHandler,
    CallbackQueryHandler,
    ContextTypes,
    filters,
    ConversationHandler,
)
from google import genai as genai_client
from dotenv import load_dotenv

load_dotenv()
logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)
logger = logging.getLogger(__name__)

# ═══════════════════════════ SOZLAMALAR ════════════════════════════
TELEGRAM_TOKEN = os.getenv("TELEGRAM_TOKEN", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
BITO_API_KEY   = os.getenv("BITO_API_KEY", "")
BITO_BASE      = "https://api.bito.uz/integration-api/integration/api/v2"

ORG_ID         = os.getenv("BITO_ORG_ID")         or "6ad0a7e7fc250673acd1a025"  # Shukrona Premium
WAREHOUSE_ID   = os.getenv("BITO_WAREHOUSE_ID")   or "6ad0a823e8a06e5f36fb201c"  # SHUKRONA PREMIUM
CURRENCY_ID    = os.getenv("BITO_CURRENCY_ID")    or "6a0c2f1eda5d468be5c14c41"  # So'm
RESPONSIBLE_ID = os.getenv("BITO_RESPONSIBLE_ID") or "6a952ce6bbcbe784b6f8b868"
PRICE_ID       = os.getenv("BITO_PRICE_ID")       or "6a0c3166f4fa2e6276a82259"  # Tannarx

ALLOWED_USERS  = [int(x) for x in os.getenv("ALLOWED_USERS", "").split(",") if x.strip().isdigit()]

sessions: dict[int, dict] = {}
_categories_cache: list[dict] = []
_warehouses_cache: dict[str, str] = {}
_price_ids_cache: dict[str, str] = {}
_products_cache: list[dict] = []
_products_cache_ts: float = 0.0
_products_cache_lock = asyncio.Lock()
PLU_FIELD_ID = "6a8a8027c6a65ff7396f2f65"

AI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
]

# ═══════════════════════════ TRANSLITERATSIYA ══════════════════════

_CYR_TO_LAT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "j", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "x", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh",
    "ъ": "", "ы": "i", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "ў": "o'", "қ": "q", "ғ": "g'", "ҳ": "h",
    "А": "A", "Б": "B", "В": "V", "Г": "G", "Д": "D", "Е": "E", "Ё": "Yo",
    "Ж": "J", "З": "Z", "И": "I", "Й": "Y", "К": "K", "Л": "L", "М": "M",
    "Н": "N", "О": "O", "П": "P", "Р": "R", "С": "S", "Т": "T", "У": "U",
    "Ф": "F", "Х": "X", "Ц": "Ts", "Ч": "Ch", "Ш": "Sh", "Щ": "Sh",
    "Ъ": "", "Ы": "I", "Ь": "", "Э": "E", "Ю": "Yu", "Я": "Ya",
    "Ў": "O'", "Қ": "Q", "Ғ": "G'", "Ҳ": "H",
}

def _to_latin(text: str) -> str:
    """Kirill va boshqa kirill harflarini toza lotin (A-Z) alifbosiga o'tkazish."""
    if not text:
        return ""
    return "".join(_CYR_TO_LAT.get(ch, ch) for ch in str(text)).strip()

def _norm_search(text: str) -> str:
    """Katta/kichik harf va barcha o'/o‘/o’/g'/apostroflarni birxillashtirish."""
    if not text:
        return ""
    s = _to_latin(str(text)).lower()
    for ch in ("'", "’", "‘", "ʻ", "`", "ʼ", "ˈ", '"', "-", "_"):
        s = s.replace(ch, "")
    return " ".join(s.split())

_UNIT_STOPWORDS = {"kg", "gr", "g", "ml", "l", "litr", "dona", "ta", "sht", "up", "pachka"}

def _fuzzy_tokens(norm_text: str) -> tuple[list[str], list[str]]:
    """Matnni tokenlarga ajratish: (barcha tokenlar, o'lchov birligisiz asosiy so'zlar)."""
    s = re.sub(r"(\d)([a-z])", r"\1 \2", norm_text)
    s = re.sub(r"([a-z])(\d)", r"\1 \2", s)
    all_toks = [w for w in re.split(r"[^a-z0-9]+", s) if len(w) >= 2]
    core_toks = [w for w in all_toks if w not in _UNIT_STOPWORDS and not w.isdigit()]
    return all_toks, (core_toks or all_toks)

def _fuzzy_match_score(qn: str, name_n: str) -> float:
    """So'z tartibi har xil yoki imloviy xatoli nomlar uchun moslik bali (0 = mos emas)."""
    if not qn or not name_n:
        return 0.0
    if qn == name_n:
        return 5.0
    if name_n.startswith(qn):
        return 4.2
    if qn in name_n:
        return 3.6
    q_words = [w for w in qn.split() if len(w) >= 2]
    if q_words and all(w in name_n for w in q_words):
        return 3.0

    q_all, q_core = _fuzzy_tokens(qn)
    n_all, n_core = _fuzzy_tokens(name_n)
    if not q_core or not n_core:
        return 0.0

    matched_scores = []
    for qt in q_core:
        best_r = 0.0
        for nt in n_core:
            if qt == nt:
                r = 1.0
            elif len(qt) >= 3 and len(nt) >= 3 and (qt in nt or nt in qt):
                r = 0.9
            else:
                r = SequenceMatcher(None, qt, nt).ratio()
            if r > best_r:
                best_r = r
        if best_r >= 0.72:
            matched_scores.append(best_r)

    if not matched_scores:
        return 0.0

    cov_q = len(matched_scores) / len(q_core)
    cov_n = len(matched_scores) / len(n_core)
    if len(q_core) == 1:
        if matched_scores[0] < 0.78:
            return 0.0
    else:
        if len(matched_scores) < 2 and cov_q < 0.5:
            return 0.0
        if max(cov_q, cov_n) < 0.45:
            return 0.0

    overall = SequenceMatcher(None, " ".join(sorted(q_all)), " ".join(sorted(n_all))).ratio()
    avg_tok = sum(matched_scores) / len(matched_scores)
    return 1.0 + cov_q + 0.5 * avg_tok + 0.4 * overall

# ═══════════════════════════ BITO API ══════════════════════════════

def H():
    return {"api-key": BITO_API_KEY, "Content-Type": "application/json"}

async def _post(path: str, body: dict) -> dict:
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"{BITO_BASE}{path}", headers=H(), json=body)
        if r.status_code >= 400:
            logger.error(f"BITO POST {path} -> {r.status_code}: {r.text}")
            try:
                err = r.json()
                raise RuntimeError(f"Bito {r.status_code}: {err.get('message', '')} ({err.get('data', '')})")
            except RuntimeError:
                raise
            except Exception:
                r.raise_for_status()
        return r.json()

async def _get(path: str) -> dict:
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(f"{BITO_BASE}{path}", headers=H())
        r.raise_for_status()
        return r.json()

async def _put(path: str, body: dict) -> dict:
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.put(f"{BITO_BASE}{path}", headers=H(), json=body)
        if r.status_code >= 400:
            logger.error(f"BITO PUT {path} -> {r.status_code}: {r.text}")
            try:
                err = r.json()
                raise RuntimeError(f"Bito {r.status_code}: {err.get('message', '')} ({err.get('data', '')})")
            except RuntimeError:
                raise
            except Exception:
                r.raise_for_status()
        return r.json()

# ── Lookup funksiyalar ─────────────────────────────────────────────

async def get_units() -> list:
    return (await _get("/units-of-measure/get-all")).get("data", [])

async def get_categories() -> list:
    global _categories_cache
    if _categories_cache:
        return _categories_cache
    d = await _post("/category/get-paging", {"page": 1, "limit": 200})
    _categories_cache = d.get("data", {}).get("data", [])
    return _categories_cache

async def get_suppliers(search: str = "") -> list:
    """Barcha taminotchilarni olish (paging bilan to'liq ro'yxat)."""
    if search:
        d = await _post("/supplier/get-paging", {"page": 1, "limit": 200, "search": search})
        return d.get("data", {}).get("data", [])
    all_sups = []
    page = 1
    while True:
        d = await _post("/supplier/get-paging", {"page": page, "limit": 200})
        data = d.get("data", {})
        batch = data.get("data", [])
        total = int(data.get("total", len(batch)) or 0)
        all_sups.extend(batch)
        if not batch or len(all_sups) >= total or page >= 10:
            break
        page += 1
    return all_sups

async def get_organizations() -> list:
    return (await _get("/organization/get-all")).get("data", [])

async def get_warehouses() -> list:
    return (await _post("/warehouse/get-all", {})).get("data", [])

async def get_warehouses_map() -> dict[str, str]:
    global _warehouses_cache
    if _warehouses_cache:
        return _warehouses_cache
    whs = await get_warehouses()
    _warehouses_cache = {
        (w.get("_id") or w.get("id")): w.get("name", "Ombor")
        for w in whs if (w.get("_id") or w.get("id"))
    }
    return _warehouses_cache

async def get_currencies() -> list:
    return (await _get("/currency/get-all")).get("data", [])

async def get_employees() -> list:
    return (await _post("/employee/get-paging", {"page": 1, "limit": 100})).get("data", {}).get("data", [])

async def get_price_lists() -> list:
    return (await _get("/price/get-all")).get("data", [])

async def get_price_ids() -> dict[str, str]:
    """Tannarx va Sotuv narxi IDlarini olish."""
    global _price_ids_cache
    if _price_ids_cache:
        return _price_ids_cache
    plist = await get_price_lists()
    res = {"tannarx": PRICE_ID, "sotuv": ""}
    for p in plist:
        pid = p.get("_id") or p.get("id") or ""
        name = p.get("name", "").lower()
        if "tannarx" in name or "cost" in name:
            res["tannarx"] = pid
        elif "sotuv" in name or "sell" in name or "retail" in name:
            res["sotuv"] = pid
    _price_ids_cache = res
    return res

async def get_product_prices(product_id: str) -> tuple[float, float]:
    """Mahsulotning joriy (tannarx, sotuv_narxi) ni olish."""
    try:
        pids = await get_price_ids()
        d = await _post(
            "/price/items/get-paging",
            {"page": 1, "limit": 10, "organization_id": ORG_ID, "product_id": product_id},
        )
        items = d.get("data", {}).get("data", [])
        cost, sell = 0.0, 0.0
        for it in items:
            pid = it.get("price_id", "")
            amt = float(it.get("amount", 0) or 0)
            if pid == pids.get("tannarx"):
                cost = amt
            elif pid == pids.get("sotuv"):
                sell = amt
        return cost, sell
    except Exception:
        return 0.0, 0.0

def _extract_stock(product: dict) -> float:
    """Barcha omborlar (Umumiy ombor) bo'yicha joriy qoldiqni hisoblash."""
    if not product:
        return 0.0
    wh_map = product.get("_warehouses") or {}
    if wh_map:
        return sum(float(v.get("amount", 0) or 0) for v in wh_map.values() if isinstance(v, dict))
    orgs = product.get("organizations") or []
    if orgs:
        return sum(float(o.get("amount", 0) or 0) for o in orgs)
    return 0.0

def _extract_stock_breakdown(product: dict, wh_names: dict[str, str]) -> str:
    """Omborlar kesimida qoldiq matnini qaytarish."""
    wh_map = product.get("_warehouses") or {}
    parts = []
    for wid, info in wh_map.items():
        if not isinstance(info, dict):
            continue
        amt = float(info.get("amount", 0) or 0)
        if amt != 0:
            wname = wh_names.get(wid, "Ombor")
            parts.append(f"{wname}: {amt:g}")
    return ", ".join(parts)

def _extract_unit_name(product: dict) -> str:
    m = product.get("measure") or {}
    return m.get("short_name") or m.get("name") or "dona"

def _extract_plu(product: dict) -> str:
    """Mahsulot custom_fields ichidan PLU raqamini olish."""
    for cf in product.get("custom_fields") or []:
        if cf.get("_id") == PLU_FIELD_ID and cf.get("value") not in (None, ""):
            val = cf.get("value")
            if isinstance(val, float) and val.is_integer():
                return str(int(val))
            return str(val)
    return ""

async def get_all_products_cached(force: bool = False) -> list[dict]:
    """Barcha mahsulotlarni parallel yuklab 10 daqiqa keshda saqlash."""
    global _products_cache, _products_cache_ts
    now = time.time()
    if not force and _products_cache and (now - _products_cache_ts) < 600:
        return _products_cache
    async with _products_cache_lock:
        if not force and _products_cache and (time.time() - _products_cache_ts) < 600:
            return _products_cache
        async with httpx.AsyncClient(timeout=25) as client:
            r1 = await client.post(f"{BITO_BASE}/product/get-paging", headers=H(), json={"page": 1, "limit": 200})
            r1.raise_for_status()
            d1 = r1.json().get("data", {})
            total = int(d1.get("total", 0) or 0)
            items = list(d1.get("data", []))
            total_pages = (total + 199) // 200
            if total_pages > 1:
                sem = asyncio.Semaphore(6)
                async def fetch_p(pg: int):
                    async with sem:
                        rp = await client.post(f"{BITO_BASE}/product/get-paging", headers=H(), json={"page": pg, "limit": 200})
                        rp.raise_for_status()
                        return rp.json().get("data", {}).get("data", [])
                pages_res = await asyncio.gather(*(fetch_p(pg) for pg in range(2, total_pages + 1)), return_exceptions=True)
                for res in pages_res:
                    if isinstance(res, list):
                        items.extend(res)
            _products_cache = items
            _products_cache_ts = time.time()
    return _products_cache

def _update_cached_product(updated: dict):
    if not updated or not _products_cache:
        return
    uid_val = updated.get("_id") or updated.get("id")
    if not uid_val:
        return
    for idx, p in enumerate(_products_cache):
        if (p.get("_id") or p.get("id")) == uid_val:
            _products_cache[idx] = updated
            return
    _products_cache.insert(0, updated)

async def find_plu_products(
    query: str = "",
    limit: int = 200,
    latest: bool = False,
    plu_min: Optional[int] = None,
    plu_max: Optional[int] = None,
) -> list[dict]:
    """PLU bo'yicha, oraliq (300-400) bo'yicha yoki nom bo'yicha PLU li mahsulotlarni topish."""
    all_prods = await get_all_products_cached()

    if latest:
        # Yangi qo'shilgan/yangilangan mahsulotlar darhol ko'rinishi uchun 1-sahifani yangilab birlashtirish
        by_id: dict[str, dict] = {}
        try:
            d = await _post("/product/get-paging", {"page": 1, "limit": 50})
            for it in d.get("data", {}).get("data", []):
                pid = it.get("_id") or it.get("id")
                if pid:
                    by_id[pid] = it
        except Exception:
            pass
        for it in all_prods:
            pid = it.get("_id") or it.get("id")
            if pid and pid not in by_id:
                by_id[pid] = it
        plu_items = [it for it in by_id.values() if _extract_plu(it)]
        plu_items.sort(
            key=lambda it: max(str(it.get("updated_at") or ""), str(it.get("created_at") or "")),
            reverse=True,
        )
        return plu_items[:limit]

    q = (query or "").strip()
    if plu_min is None and plu_max is None and q:
        m_rng = re.match(r"^(\d+)\s*(?:-|–|dan)\s*(\d+)(?:\s*gacha)?$", q.lower())
        if m_rng:
            plu_min, plu_max = int(m_rng.group(1)), int(m_rng.group(2))

    if plu_min is not None or plu_max is not None:
        lo = plu_min if plu_min is not None else 0
        hi = plu_max if plu_max is not None else 10**9
        if lo > hi:
            lo, hi = hi, lo
        ranged = []
        for it in all_prods:
            p_str = _extract_plu(it)
            if p_str.isdigit():
                p_val = int(p_str)
                if lo <= p_val <= hi:
                    ranged.append((p_val, it))
        ranged.sort(key=lambda x: x[0])
        return [x[1] for x in ranged[:limit]]

    qn = _norm_search(q)

    if q and q.isdigit():
        exact = [it for it in all_prods if _extract_plu(it) == q]
        if exact:
            return exact
        return [it for it in all_prods if q in _extract_plu(it)][:limit]

    plu_items = [it for it in all_prods if _extract_plu(it)]
    if not qn:
        return plu_items[:limit]

    scored = []
    for it in all_prods:
        nn = _norm_search(it.get("name", ""))
        plu = _extract_plu(it)
        if qn in nn or (plu and q in plu):
            score = (2 if plu else 0) + (2 if nn == qn else (1 if nn.startswith(qn) else 0))
            scored.append((score, it))
    scored.sort(key=lambda x: -x[0])
    return [x[1] for x in scored[:limit]]

# ── Kategoriya moslashtirish ───────────────────────────────────────

def match_category(ai_category: str, categories: list) -> Optional[dict]:
    if not ai_category:
        return None
    ai_n = _norm_search(ai_category)
    for cat in categories:
        if _norm_search(cat.get("name", "")) == ai_n:
            return cat
    for cat in categories:
        cn = _norm_search(cat.get("name", ""))
        if ai_n in cn or cn in ai_n:
            return cat
    ai_words = set(ai_n.split())
    best, best_score = None, 0
    for cat in categories:
        cat_words = set(_norm_search(cat.get("name", "")).split())
        score = len(ai_words & cat_words)
        if score > best_score:
            best_score, best = score, cat
    return best if best_score > 0 else None

# ── Mahsulot qidirish ──────────────────────────────────────────────

async def find_by_barcode(barcode: str) -> Optional[dict]:
    if not barcode or not ORG_ID:
        return None
    try:
        d = await _post("/product/get-by-barcode", {"barcode": barcode, "organization_id": ORG_ID})
        return d.get("data")
    except Exception:
        return None

async def search_products(query: str, limit: int = 30) -> list[dict]:
    """Umumiy ombor bo'yicha katta/kichik harf va o/o'/o‘ farqsiz qidirish."""
    q = (query or "").strip()
    if not q:
        return []
    qn = _norm_search(q)
    try:
        all_prods = await get_all_products_cached()
        scored = []
        for it in all_prods:
            name_n = _norm_search(it.get("name", ""))
            barcode = str(it.get("barcode", "") or "")
            if q == barcode:
                scored.append((6.0, it))
            else:
                sc = _fuzzy_match_score(qn, name_n)
                if sc > 0:
                    scored.append((sc, it))
        scored.sort(key=lambda x: (-x[0], -_extract_stock(x[1])))
        if scored:
            return [x[1] for x in scored[:limit]]
    except Exception as e:
        logger.warning(f"Kesh qidiruv xatosi, API fallback: {e}")

    # API fallback bir nechta variant bilan
    variants = []
    for v in (q, _to_latin(q), q.replace("'", "").replace("’", "").replace("‘", ""), q.replace("o", "o'")):
        if v and v not in variants:
            variants.append(v)
    seen_ids = set()
    res = []
    for v in variants[:3]:
        try:
            d = await _post("/product/get-paging", {"page": 1, "limit": limit, "search": v})
            for it in d.get("data", {}).get("data", []):
                pid = it.get("_id") or it.get("id")
                if pid not in seen_ids:
                    seen_ids.add(pid)
                    res.append(it)
        except Exception:
            pass
    return res[:limit]

async def get_products_by_category(cat_id: str, limit: int = 200) -> list[dict]:
    try:
        d = await _post("/product/get-paging", {"page": 1, "limit": limit, "category_id": cat_id})
        return d.get("data", {}).get("data", [])
    except Exception:
        all_prods = await get_all_products_cached()
        return [p for p in all_prods if p.get("category_id") == cat_id][:limit]

async def get_products_by_supplier(sup_id: str, limit: int = 200) -> list[dict]:
    all_prods = await get_all_products_cached()
    matched = [p for p in all_prods if sup_id in (p.get("supplier_ids") or [])]
    return matched[:limit]

async def find_by_name(name: str, original_name: str = "") -> Optional[dict]:
    for q in [name, original_name]:
        if not q:
            continue
        items = await search_products(q, limit=10)
        if items:
            qn = _norm_search(q)
            for it in items:
                if qn in _norm_search(it.get("name", "")):
                    return it
            return items[0]
    return None

# ── Mahsulot yaratish ──────────────────────────────────────────────

_last_generated_sku: int = 0
_used_skus_session: set[str] = set()

async def get_next_sku() -> str:
    """Bito ketma-ketligida keyingi 6 xonadan oshmaydigan bo'sh SKU olish."""
    global _last_generated_sku
    used_skus: set[str] = set(_used_skus_session)
    latest_num = 0

    try:
        d = await _post("/product/get-paging", {"page": 1, "limit": 50})
        for it in d.get("data", {}).get("data", []):
            s = str(it.get("sku") or "").strip()
            if s:
                used_skus.add(s)
                if s.isdigit() and len(s) <= 6:
                    latest_num = max(latest_num, int(s))
    except Exception:
        pass

    try:
        all_prods = await get_all_products_cached()
        for it in all_prods:
            s = str(it.get("sku") or "").strip()
            if s:
                used_skus.add(s)
    except Exception:
        pass

    base = max(latest_num, _last_generated_sku, 10000)
    candidate = base + 1
    while str(candidate) in used_skus and candidate <= 999999:
        candidate += 1
    if candidate > 999999:
        candidate = 10000
        while str(candidate) in used_skus and candidate <= 999999:
            candidate += 1

    _last_generated_sku = candidate
    _used_skus_session.add(str(candidate))
    return str(candidate)

async def create_product(
    name: str,
    barcode: str,
    unit_id: str,
    purchase_price: float,
    selling_price: float,
    category_id: Optional[str] = None,
    plu: str = "",
    is_weight: bool = False,
) -> dict:
    pids = await get_price_ids()
    prices_arr = []
    if pids.get("tannarx"):
        prices_arr.append({"price_id": pids["tannarx"], "amount": float(purchase_price)})
    if pids.get("sotuv") and selling_price > 0:
        prices_arr.append({"price_id": pids["sotuv"], "amount": float(selling_price)})

    org_entry = {
        "organization_id": ORG_ID,
        "is_available": True,
        "is_available_for_sale": True,
    }
    if prices_arr:
        org_entry["prices"] = prices_arr

    clean_name = _to_latin(name)
    payload = {
        "name": clean_name,
        "measure_id": unit_id,
        "barcode": barcode or "",
        "barcodes": [{"barcode": barcode, "is_active": True}] if barcode else [],
        "is_product": True,
        "is_semi_product": False,
        "is_material": False,
        "is_marked": False,
        "organizations": [org_entry] if ORG_ID else [],
    }
    if category_id:
        payload["category_id"] = category_id
    if plu:
        plu_val = int(plu) if str(plu).strip().isdigit() else str(plu).strip()
        payload["custom_fields"] = [{"_id": PLU_FIELD_ID, "value": plu_val}]

    try:
        return (await _post("/product/create", payload)).get("data", {})
    except RuntimeError as e:
        if "sku" in str(e).lower():
            payload["sku"] = await get_next_sku()
            return (await _post("/product/create", payload)).get("data", {})
        raise

async def update_product(
    product_id: str,
    new_name: Optional[str] = None,
    new_plu: Optional[str] = None,
    new_barcode: Optional[str] = None,
    new_category_id: Optional[str] = None,
) -> tuple[dict, bool, dict]:
    """Mahsulot nomi, PLU, shtrix-kod yoki kategoriyasini yangilash. Qaytaradi: (data, plu_saqlandimi, refetched)."""
    cur = (await _get(f"/product/get-by-id/{product_id}")).get("data") or {}
    if not cur:
        raise RuntimeError("Mahsulot Bito.uz da topilmadi")

    measure_id = (cur.get("measure") or {}).get("_id") or cur.get("measure_id") or ""
    orgs = []
    for o in cur.get("organizations") or []:
        orgs.append({
            "organization_id":       o.get("organization_id"),
            "is_available":          bool(o.get("is_available", True)),
            "is_available_for_sale": bool(o.get("is_available_for_sale", True)),
            "max_stock":             o.get("max_stock", 0),
            "yellow_line":           o.get("yellow_line", 0),
            "red_line":              o.get("red_line", 0),
            "standard":              o.get("standard", 0),
        })

    barcode_val = new_barcode if new_barcode is not None else (cur.get("barcode", "") or "")
    barcodes_val = cur.get("barcodes", []) or []
    if new_barcode is not None:
        barcodes_val = [{"barcode": new_barcode, "is_active": True}] if new_barcode else []

    payload = {
        "_id":             product_id,
        "name":            _to_latin(new_name) if new_name else cur.get("name", ""),
        "sku":             cur.get("sku", ""),
        "measure_id":      measure_id,
        "organizations":   orgs,
        "is_semi_product": bool(cur.get("is_semi_product", False)),
        "is_product":      bool(cur.get("is_product", True)),
        "is_material":     bool(cur.get("is_material", False)),
        "is_marked":       bool(cur.get("is_marked", False)),
        "is_variant":      bool(cur.get("is_variant", False)),
        "box_item":        cur.get("box_item", 0) or 0,
        "barcode":         barcode_val,
        "barcodes":        barcodes_val,
        "supplier_ids":    cur.get("supplier_ids", []) or [],
    }
    cat_val = new_category_id if new_category_id is not None else cur.get("category_id")
    if cat_val:
        payload["category_id"] = cat_val
    if cur.get("warehouse_number"):
        payload["warehouse_number"] = cur["warehouse_number"]

    if new_plu is not None:
        plu_val = int(new_plu) if str(new_plu).strip().isdigit() else str(new_plu).strip()
        cfs = [dict(cf) for cf in (cur.get("custom_fields") or []) if cf.get("_id")]
        found_cf = False
        for cf in cfs:
            if cf.get("_id") == PLU_FIELD_ID:
                cf["value"] = plu_val
                found_cf = True
        if not found_cf:
            cfs.append({"_id": PLU_FIELD_ID, "value": plu_val})
        payload["custom_fields"] = cfs

    res = (await _put("/product/update", payload)).get("data", {})
    refetched = (await _get(f"/product/get-by-id/{product_id}")).get("data") or {}
    if refetched:
        _update_cached_product(refetched)
    plu_saved = True
    if new_plu is not None:
        plu_saved = (_extract_plu(refetched) == str(new_plu).strip())
    return res, plu_saved, refetched

async def update_supplier_name(supplier_id: str, new_name: str) -> dict:
    """Taminotchi nomini yangilash."""
    return (await _post("/supplier/update", {
        "_id":  supplier_id,
        "name": _to_latin(new_name),
    })).get("data", {})

async def create_supplier(name: str, phone: str = "") -> dict:
    """Yangi taminotchi yaratish."""
    body: dict = {
        "name":             _to_latin(name),
        "type":             "natural",
        "organization_ids": [ORG_ID],
    }
    if phone:
        body["phone_number"] = phone.strip()
    return (await _post("/supplier/create", body)).get("data", {})

async def create_category(name: str) -> dict:
    """Yangi kategoriya yaratish."""
    global _categories_cache
    res = (await _post("/category/create", {
        "name":             _to_latin(name),
        "organization_ids": [ORG_ID],
    })).get("data", {})
    _categories_cache = []
    return res

# ── Taminot yaratish ───────────────────────────────────────────────

async def create_purchase(items: list, supplier_id: str = "", note: str = "", discount: float = 0.0) -> dict:
    pids = await get_price_ids()
    sotuv_pid = pids.get("sotuv") or pids.get("tannarx") or PRICE_ID

    if not supplier_id or supplier_id == "none":
        sups = await get_suppliers()
        no_sup = next((s for s in sups if _norm_search(s.get("name", "")) == "taminotchisiz"), None)
        if no_sup:
            supplier_id = no_sup.get("_id") or no_sup.get("id") or ""
        else:
            try:
                created_sup = await create_supplier("Taminotchisiz")
                supplier_id = created_sup.get("_id") or created_sup.get("id") or ""
            except Exception:
                pass
        if not supplier_id and sups:
            supplier_id = sups[0].get("_id") or sups[0].get("id") or ""

    # Chegirma bo'lsa mahsulotlar tannarxidan proporsional ayirish
    total_raw = sum(float(it.get("amount", 1)) * float(it.get("cost", 0)) for it in items)
    ratio = 1.0
    if discount and discount > 0 and total_raw > 0:
        ratio = max(0.0, (total_raw - float(discount)) / total_raw)
        note = f"{note} (Chegirma: {_fmt(discount)} so'm)".strip()

    orders = [{
        "products": [
            {
                "product_id": it["product_id"],
                "amount":     float(it.get("amount", 1)),
                "cost":       round(float(it.get("cost", 0)) * ratio, 2),
                "extra_cost": 0,
                "extra_costs": [],
                "marks":      [],
                "prices":     [{"price_id": sotuv_pid, "amount": float(it.get("selling_price", 0))}]
                              if (sotuv_pid and float(it.get("selling_price", 0)) > 0) else [],
            }
            for it in items
        ]
    }]

    payload = {
        "organization_id":  ORG_ID,
        "warehouse_id":     WAREHOUSE_ID,
        "currency_id":      CURRENCY_ID,
        "responsible_id":   RESPONSIBLE_ID,
        "supplier_id":      supplier_id,
        "state":            "done",
        "is_auto_income":   True,
        "date":             date.today().strftime("%Y-%m-%d"),
        "orders":           orders,
        "additional_costs": [],
        "note":             note or "Telegram bot orqali kiritildi",
    }

    return (await _post("/purchase/create", payload)).get("data", {})

# ═══════════════════════════ GEMINI AI ═════════════════════════════

def _gemini_call(contents) -> str:
    """Timeout bilan va 503/504/404 bo'lsa keyingi modelga o'tib Gemini chaqirish."""
    client = genai_client.Client(
        api_key=GEMINI_API_KEY,
        http_options=genai_client.types.HttpOptions(timeout=20000),
    )
    last_err = None
    for model_name in AI_MODELS:
        try:
            resp = client.models.generate_content(model=model_name, contents=contents)
            return resp.text.strip()
        except Exception as e:
            last_err = e
            err_str = str(e)
            if any(k in err_str for k in ("503", "504", "429", "404", "UNAVAILABLE", "DEADLINE_EXCEEDED", "NOT_FOUND")):
                logger.warning(f"{model_name} xato, keyingisiga o'tilmoqda: {err_str[:80]}")
                continue
            raise
    raise last_err

def _clean_json(text: str) -> dict:
    if "```json" in text:
        text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text:
        text = text.split("```")[1].split("```")[0].strip()
    return json.loads(text)

def ai_classify_photo(image_bytes: bytes) -> dict:
    """Rasm faktura/nakladnoymi yoki bitta mahsulot/shtrix-kodmi aniqlash."""
    prompt = """
Ushbu rasmni tahlil qiling va FAQAT JSON qaytaring:
- Agar bu faktura, nakladnoy, chek yoki ko'p mahsulotli ro'yxat/jadval bo'lsa:
  {"type": "invoice"}
- Agar bu bitta mahsulot qadoqi, narx yorlig'i (cennik) yoki shtrix-kod (barcode) rasmi bo'lsa:
  {"type": "barcode", "barcode": "shtrix-kod ostidagi raqamlar (faqat raqam, bo'lmasa bo'sh)", "product_hint": "rasmda ko'ringan mahsulot nomi lotinchada yoki bo'sh"}
Faqat JSON qaytaring!
"""
    raw = _gemini_call([
        genai_client.types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
        prompt,
    ])
    return _clean_json(raw)

def ai_read_invoice(image_bytes: bytes) -> dict:
    prompt = """
Faktura/накладная/invoice rasmidan barcha mahsulotlarni o'qib, FAQAT JSON qaytaring:

{
  "products": [
    {
      "name": "Mahsulot nomi FAQAT LOTIN (ingliz/amerika) alifbosida",
      "original_name": "Fakturadagi asl yozuv",
      "barcode": "shtrix kod yoki bo'sh",
      "plu": "PLU kodi yoki bo'sh",
      "quantity": 10,
      "unit": "dona yoki kg yoki litr",
      "purchase_price": 5000,
      "selling_price": 7000,
      "total_price": 50000,
      "category": "kategoriya nomi lotinchada",
      "is_weight": false
    }
  ],
  "supplier": "Yetkazib beruvchi nomi yoki bo'sh",
  "date": "sana yoki bo'sh",
  "invoice_number": "faktura raqami yoki bo'sh",
  "total_sum": 0
}

MUHIM QOIDALAR:
1. "name" MAYDONI FAQAT LOTIN (Amerika/Ingliz A-Z) ALIFBOSIDA BO'LSIN!
   - Agar fakturada ruscha/kirillcha yozilgan bo'lsa, lotinchaga transliteratsiya qiling:
     Masalan: "Молоко" -> "Moloko", "Хлеб белый" -> "Xleb beliy", "Шоколад" -> "Shokolad", "Картошка" -> "Kartoshka", "Сахар" -> "Saxar", "Чай черный" -> "Chay chorniy".
   - Hech qanday kirill harfi bo'lmasin!
2. "unit" va "is_weight" ni diqqat bilan tahlil qiling:
   - Agar fakturada "шт", "дн", "уп", "пач", "кор", "блок", "dona" bo'lsa -> unit: "dona", is_weight: false
   - Agar fakturada "кг", "г", "гр", "вес", "kg" bo'lsa -> unit: "kg", is_weight: true
   - Agar fakturada "л", "мл", "litr" bo'lsa -> unit: "litr", is_weight: false
3. PLU: tarozida ishlatiladigan kod (kg mahsulotlarda bo'lsa yozing).
4. purchase_price: 1 dona/kg kelgan narxi (faqat raqam).
5. selling_price: sotish narxi (ko'rsatilmagan bo'lsa purchase_price * 1.25).
6. total_price: quantity * purchase_price.
7. total_sum: barcha total_price lar yig'indisi.
8. Faqat JSON qaytaring, boshqa hech narsa yozmang.
"""
    raw = _gemini_call([
        genai_client.types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
        prompt,
    ])
    return _clean_json(raw)

_PRODUCT_SUPPLIER_HINTS = {
    ("non", "baranki", "bulochka", "baton", "lepeshka", "xleb", "pechen", "tort", "pishiriq", "keks", "vafli"): ("novvoy", "pishiriq", "konditer", "shirinlik", "crafers", "yashkino", "miller", "fayz"),
    ("sut", "milk", "qatiq", "tvarog", "smetana", "qaymoq", "kefir", "sir", "pishloq", "maslo", "saryog"): ("sut", "milk", "smetana", "sir", "tvarog", "maselko", "lactel", "president"),
    ("suv", "cola", "pepsi", "fanta", "sprite", "sok", "sharbat", "ichimlik", "energetik", "flash", "pulpy", "borjomi", "choy", "kofe", "nescafe"): ("suv", "cola", "pepsi", "ichimlik", "flash", "pulpy", "borjomj", "choy", "nescafe"),
    ("gosht", "kolbasa", "sosiska", "tovuq", "akarachka", "farsh", "chuchvara"): ("gosht", "kolbasa", "akarachka", "chuchvara", "sherin", "toxtaniyoz"),
    ("olma", "banan", "uzum", "anor", "kartoshka", "piyoz", "sabzi", "pomidor", "bodring", "meva"): ("kartoshka", "piyoz", "meva"),
    ("chips", "lays", "semichka", "pist", "bodom", "yeryongoq", "popcorn", "kukuruz", "lapsha", "rollton", "bigbon", "buldak"): ("chips", "lays", "semichka", "popcorn", "rollton", "bigbon", "buldak", "pista"),
    ("sovun", "shampun", "gel", "salfetka", "bumaga", "qogoz", "pampers", "parfum", "tish", "krem", "poroshok"): ("sovun", "parfumeria", "salfetka", "bumaga", "pampers", "gel"),
    ("shokolad", "konfet", "kinder", "snikers", "chupa", "saqich", "xolva", "qand", "shirin"): ("shirinlik", "kinder", "snikers", "crafers", "konditer", "saqich", "xolva", "qand"),
    ("tuxum", "bedana"): ("tuxum", "bedana"),
    ("guruch", "un", "makaron", "yog", "shakar", "tuz", "tamat", "ziravor", "priprava"): ("guruch", "tamat", "predprava", "shakar"),
}

def ai_rank_suppliers(
    product_names: list[str],
    suppliers: list[dict],
    hint: str = "",
    preferred_ids: Optional[list[str]] = None,
) -> tuple[list[dict], list[dict]]:
    """Mahsulot nomlariga eng yaqin taminotchilarni tepaga saralash."""
    if not suppliers:
        return [], []

    top_indices: list[int] = []

    # 1) Mavjud mahsulotga biriktirilgan taminotchilar birinchi o'rinda
    if preferred_ids:
        pref_set = set(preferred_ids)
        for i, s in enumerate(suppliers, 1):
            if (s.get("_id") or s.get("id")) in pref_set and i not in top_indices:
                top_indices.append(i)

    # 2) AI orqali eng yaqin taminotchilarni aniqlash
    try:
        sup_lines = "\n".join(f"{i}: {s.get('name', '')}" for i, s in enumerate(suppliers, 1))
        prods_str = ", ".join(product_names[:10])
        hint_str = f" (Fakturadagi taminotchi: {hint})" if hint else ""
        prompt = (
            f"Mahsulotlar: {prods_str}{hint_str}\n\n"
            f"Taminotchilar ro'yxati:\n{sup_lines}\n\n"
            "Ushbu mahsulotlarga eng mos keladigan (masalan non/baranki uchun novvoy/pishiriq/shirinlik/konditer; "
            "sut uchun sut/milk; ichimlik uchun suv/cola/pepsi; kolbasa uchun kolbasa va h.k.) "
            "8-10 ta taminotchi raqamini tartib bilan FAQAT JSON ko'rinishida qaytaring:\n"
            '{"top": [58, 9, 34]}'
        )
        res = _clean_json(_gemini_call([prompt]))
        for idx in res.get("top", []):
            if isinstance(idx, int) and 1 <= idx <= len(suppliers) and idx not in top_indices:
                top_indices.append(idx)
    except Exception as e:
        logger.warning(f"AI supplier rank fallback: {e}")

    # 3) So'zlar va o'zbek/ruscha assotsiatsiya qoidalari (har doim ishlaydi)
    norm_prods = " ".join(_norm_search(p) for p in product_names + ([hint] if hint else []))
    q_words = {w for w in norm_prods.split() if len(w) >= 3}
    for p_keys, s_keys in _PRODUCT_SUPPLIER_HINTS.items():
        if any(pk in norm_prods for pk in p_keys):
            q_words.update(s_keys)

    for i, s in enumerate(suppliers, 1):
        sname = _norm_search(s.get("name", ""))
        if any(w in sname for w in q_words) and i not in top_indices:
            top_indices.append(i)

    top_set = set(top_indices[:10])
    top_list = [suppliers[i - 1] for i in top_indices[:10]]
    other_list = [s for i, s in enumerate(suppliers, 1) if i not in top_set]
    return top_list, other_list

def ai_chat_intent(user_text: str, history: list[str], last_product: Optional[dict]) -> dict:
    """Foydalanuvchi matnidan niyatni (qoldiq so'rash, qo'shish, suhbat) aniqlash."""
    last_info = (
        f"Oxirgi ko'rilgan mahsulot: {last_product.get('name')} "
        f"(omborda: {last_product.get('stock')} {last_product.get('unit')}, "
        f"tannarx: {last_product.get('cost')}, sotuv: {last_product.get('sell')})"
        if last_product else "Oxirgi ko'rilgan mahsulot yo'q."
    )
    hist_txt = "\n".join(history[-6:]) if history else "(bo'sh)"

    prompt = f"""
Siz Bito.uz do'kon va ombor boshqaruv yordamchisisiz. Foydalanuvchi o'zbek yoki rus tilida yozadi.
Kontekst:
{last_info}
Oldingi suhbat:
{hist_txt}

Foydalanuvchi xabari: "{user_text}"

FAQAT quyidagi JSON formatlaridan birini qaytaring:

1) Agar foydalanuvchi mahsulotning PLU kodini so'rasa yoki PLU raqamlarini chiqarishni so'rasa:
- Oddiy so'rov ("olma plu nechchi", "318 plu qaysi mahsulot", "plu raqamlarini chiqar", "tarozi kodlari"):
  {{"action": "check_plu", "query": "mahsulot nomi yoki PLU raqami (umumiy ro'yxat bo'lsa bo'sh qoldiring)"}}
- Ma'lum oraliqdagi PLU lar ("300 dan 400 gacha bolgan plularni chiqar", "100-200 plu kodlar"):
  {{"action": "check_plu", "min_plu": 300, "max_plu": 400}}

2) Agar foydalanuvchi mahsulot qoldig'i, kelish narxi (tannarxi), sotish narxi yoki bormi-yo'qligini so'rasa ("non nechta bor", "baranki narxi qancha", "chupa chups kelish va sotish narxi nechchi", "shuni narxi qancha", "olma bormi"):
{{"action": "check_stock", "query": "mahsulot nomi lotin yoki asl ko'rinishda (agar 'shuni', 'buni' desa oxirgi ko'rilgan mahsulot nomini yozing)"}}

3) Agar foydalanuvchi omborga mahsulot sonini qo'shmoqchi bo'lsa ("shunga 10 ta qosh", "non ga 20 ta qosh", "muhiddin aka non qosh 10 ta", "retro chupa chups 15 dona keldi 2200 dan"):
{{
  "action": "add_stock",
  "product_query": "mahsulot nomi (agar 'shunga', 'unga' desa bo'sh qoldiring)",
  "supplier_query": "taminotchi nomi agar xabarda aytilgan bo'lsa (masalan 'muhiddin aka', 'retro'), aks holda bo'sh",
  "quantity": 10,
  "purchase_price": null,
  "selling_price": null
}}
(Eslatma: narx aytilmagan bo'lsa null yozing; aytilgan bo'lsa raqam yozing.)

4) Agar foydalanuvchi mahsulot nomini o'zgartirmoqchi bo'lsa ("chupa chups nomini Chupa XL ga ozgartir", "shuni nomini Non 200gr qil"):
{{"action": "rename_product", "product_query": "eski mahsulot nomi (agar 'shuni', 'buni' desa bo'sh qoldiring)", "new_name": "yangi nom"}}

5) Agar foydalanuvchi mahsulotning PLU kodini o'zgartirmoqchi yoki qo'ymoqchi bo'lsa ("boyka olma plu sini 450 ga ozgartir", "shuni plu sini 399 qil", "olma ga plu 505 qoy"):
{{"action": "update_plu", "product_query": "mahsulot nomi (agar 'shuni', 'buni' desa bo'sh qoldiring)", "new_plu": "yangi PLU raqami"}}

6) Agar foydalanuvchi taminotchi nomini o'zgartirmoqchi bo'lsa ("taminotchi retro ni Retro Market ga ozgartir", "muhiddin aka taminotchi nomini Novvoy Muhiddin qil"):
{{"action": "rename_supplier", "supplier_query": "eski taminotchi nomi", "new_name": "yangi nom"}}

7) Agar foydalanuvchi ma'lum bir kategoriya bo'yicha mahsulotlarni filtrlashni so'rasa ("nam salfetkalar kategoriyasi", "dudlangan mahsulotlarni chiqar", "kategoriya bo'yicha"):
{{"action": "filter_category", "query": "kategoriya nomi (umumiy ro'yxat bo'lsa bo'sh qoldiring)"}}

8) Agar foydalanuvchi ma'lum bir taminotchi bo'yicha mahsulotlarni filtrlashni so'rasa ("retro taminotchi mahsulotlari", "muhiddin aka tovarlarini chiqar"):
{{"action": "filter_supplier", "query": "taminotchi nomi (umumiy ro'yxat bo'lsa bo'sh qoldiring)"}}

9) Agar foydalanuvchi yangi taminotchi yaratish yoki qo'shishni so'rasa ("yangi taminotchi qosh Novvoy Toshkent", "taminotchi yaratish Sardor +998901234567"):
{{"action": "create_supplier", "name": "taminotchi nomi", "phone": "telefon raqami yoki bo'sh"}}

10) Agar foydalanuvchi yangi kategoriya yaratish yoki qo'shishni so'rasa ("yangi kategoriya qosh Nonvoylik", "kategoriya yaratish Ichimliklar"):
{{"action": "create_category", "name": "kategoriya nomi"}}

11) Agar foydalanuvchi eng oxirgi qo'shilgan PLU kodlarini so'rasa ("eng oxirgi qoshilgan plular", "oxirgi plu lar", "yangi plu kodlar", "oxirgi 10 ta plu"):
{{"action": "latest_plu", "count": 20}}

12) Agar foydalanuvchi mahsulotni (yoki mahsulotlarni) ma'lum bir kategoriyaga qo'shish, o'tkazish yoki ko'chirishni so'rasa ("andalus kolbasa ni kolbasa kategoriyasiga qosh", "shuni ichimliklar kategoriyasiga kochir", "kolbasa mahsulotlarini kolbasa kategoriyasiga otkaz"):
{{"action": "move_category", "product_query": "mahsulot nomi (agar 'shuni', 'buni' desa bo'sh qoldiring)", "category_name": "kategoriya nomi"}}

13) Agar foydalanuvchi mahsulotlarning bosh harfini katta harfga o'zgartirishni so'rasa ("barcha mahsulotlarning bosh harfini katta qil", "dudlangan maxsulotlardagi barchasini bosh harfi katta bolsin", "retro taminotchi mahsulotlari bosh harfini katta qil"):
{{"action": "capitalize_products", "category_query": "kategoriya nomi agar aytilgan bo'lsa, aks holda bo'sh", "supplier_query": "taminotchi nomi agar aytilgan bo'lsa, aks holda bo'sh"}}

14) Agar foydalanuvchi mahsulotga ma'lum oraliqdagi yoki ma'lum sondan keyingi BO'SH PLU kodini topib biriktirishni so'rasa ("avakadoga 300 400 orasida bosh plu bolsa shunga kiritib ber", "olma ga 300 dan keyingi bosh plu qoy", "shunga 100 dan 200 gacha bosh plu biriktir"):
{{"action": "assign_free_plu", "product_query": "mahsulot nomi (agar 'shunga', 'bunga' desa bo'sh qoldiring)", "min_plu": 300, "max_plu": 400}}
(Eslatma: agar faqat "300 dan keyin" desa max_plu ni null yozing.)

15) Oddiy savol, salomlashish yoki tushuntirish bo'lsa:
{{"action": "reply", "text": "O'zbek tilida qisqa va foydali javob"}}

Faqat JSON qaytaring!
"""
    raw = _gemini_call([prompt])
    return _clean_json(raw)

# ═══════════════════════════ HELPERS ═══════════════════════════════

async def _allowed(update: Update) -> bool:
    if not ALLOWED_USERS:
        return True
    uid = update.effective_user.id if update.effective_user else None
    if uid not in ALLOWED_USERS:
        # Begona foydalanuvchiga umuman javob ham, xabar ham chiqarmaslik
        if update.callback_query:
            try:
                await update.callback_query.answer()
            except Exception:
                pass
        return False
    return True

def _unit_map(units: list) -> dict:
    result = {}
    for u in units:
        for key in [u.get("name", ""), u.get("short_name", "")]:
            if key:
                result[key.lower()] = u.get("_id") or u.get("id")
    return result

def _fmt(n) -> str:
    return f"{float(n):,.0f}"

def _esc(s) -> str:
    """Telegram Markdown uchun maxsus belgilarni xavfsizlash."""
    return str(s or "").replace("_", "\\_").replace("*", "\\*").replace("`", "'")

# ═══════════════════════════ COMMANDS ══════════════════════════════

def _start_inline_menu() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [
            InlineKeyboardButton("✍️ Qo'lda qo'shish", callback_data="menu_add"),
            InlineKeyboardButton("📦 Ombor qidirish", callback_data="menu_stock_hint"),
        ],
        [
            InlineKeyboardButton("🔢 PLU kodlari", callback_data="menu_plu"),
            InlineKeyboardButton("📂 Kategoriyalar", callback_data="menu_cats"),
        ],
        [
            InlineKeyboardButton("🏭 Taminotchilar", callback_data="menu_sups"),
            InlineKeyboardButton("⚙️ Holat", callback_data="menu_status"),
        ],
    ])

async def cmd_start(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    # Pastda avtomatik chiqadigan klaviaturani olib tashlash
    await update.message.reply_text(
        "👋 *Salom! Men Bito.uz Taminot va Ombor Botiman!*\n\n"
        "📸 *Faktura rasmini yuboring* — AI lotinchaga o'girib, dona/kg ni tahlil qiladi\n"
        "💬 *Chatbot* — Shunchaki yozing:\n"
        "   • _«non nechta bor»_ / _«baranki narxi»_\n"
        "   • _«olma plu nechchi»_ / _«shunga 10 ta qosh»_\n"
        "   • _«chupa chups nomini ... ga ozgartir»_\n\n"
        "📋 Buyruqlar pastdagi *Menu (/)* tugmasida doim tayyor:",
        parse_mode="Markdown",
        reply_markup=ReplyKeyboardRemove(),
    )
    await update.message.reply_text("⚡ *Tezkor bo'limlar:*", parse_mode="Markdown", reply_markup=_start_inline_menu())

async def cmd_menu(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    await update.message.reply_text("⚡ *Tezkor bo'limlar:*", parse_mode="Markdown", reply_markup=_start_inline_menu())

async def cmd_myid(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    uid = update.effective_user.id if update.effective_user else 0
    await update.message.reply_text(f"🆔 Sizning Telegram ID ingiz: `{uid}`", parse_mode="Markdown")

async def cmd_help(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    await update.message.reply_text(
        "🤖 *Bito.uz Ombor & Taminot Boti — To'liq Qo'llanma*\n\n"
        "1️⃣ *📸 Rasm yuborish (Faktura & Shtrix-kod)*\n"
        "   • *Faktura rasmi* — AI lotinchaga o'giradi, dona/kg va narxlarni o'qiydi. Omborda yo'q yangi mahsulotlar uchun bot birma-bir sotish narxi, shtrix-kod *(rasm yoki raqam)* va kategoriyani so'raydi.\n"
        "   • *Shtrix-kod / mahsulot rasmi* — kodni o'qib, umumiy ombordagi qoldiq, narx, PLU, kategoriya va taminotchisini chiqaradi.\n\n"
        "2️⃣ *🔍 Qidirish & Filtrlash* _(katta/kichik harf va o/o' farqi yo'q)_\n"
        "   • `/stock <nom>` yoki _«non nechta bor»_, _«kraks»_ — qoldiq, PLU, kelish/sotish narxi, kategoriya va taminotchi.\n"
        "   • `/plu [nom/kod]` yoki `/plu 300-400` — PLU va oraliq bo'yicha filtrlash _(masalan: «300 dan 400 gacha plular»)_\n"
        "   • _«eng oxirgi qoshilgan plular»_ / _«oxirgi 10 ta plu»_ — eng yangi PLU kodlar.\n"
        "   • `/categories` — kategoriya bo'yicha filtrlash.\n"
        "   • `/suppliers` — taminotchi bo'yicha filtrlash.\n\n"
        "3️⃣ *✏️ Tahrirlash & Kategoriyaga ko'chirish*\n"
        "   • Ro'yxat ostidagi `[✏️ 1]` tugmasi orqali nom, PLU, shtrix-kod va kategoriyani tahrirlang.\n"
        "   • _«chupa chups nomini Chupa XL ga ozgartir»_\n"
        "   • _«olma plu sini 450 ga ozgartir»_\n"
        "   • _«taminotchi retro ni Retro Market ga ozgartir»_\n"
        "   • _«andalus kolbasa ni kolbasa kategoriyasiga qosh»_ _(kategoriya yo'q bo'lsa o'zi yaratib o'tkazadi)_\n"
        "   • `/fixcase` yoki _«barcha mahsulotlarni bosh harfini katta qil»_, _«dudlangan maxsulotlardagi barchasini bosh harfi katta bolsin»_.\n\n"
        "4️⃣ *➕ Omborga qo'shish & Qo'lda kiritish*\n"
        "   • `/add` — bosqichma-bosqich qo'shish (yaqin taminotchilar, Bito avtomatik SKU va `0709 mbt` izohi bilan).\n"
        "   • Chatda: _«shunga 10 ta qosh»_ yoki _«retro chupa chups 15 dona keldi 2200 dan»_.\n\n"
        "5️⃣ *🏭 Yangi taminotchi va kategoriya yaratish*\n"
        "   • `/newsupplier <nom> [telefon]` yoki _«yangi taminotchi qosh Novvoy Toshkent»_\n"
        "   • `/newcategory <nom>` yoki _«yangi kategoriya qosh Ichimliklar»_\n\n"
        "6️⃣ *⚙️ Boshqa buyruqlar*\n"
        "   • `/menu` — tezkor tugmalar menyusi\n"
        "   • `/status` — ulanish, default tashkilot va ombor holati\n"
        "   • `/setup` — tashkilot, ombor va xodim IDlari",
        parse_mode="Markdown",
        reply_markup=ReplyKeyboardRemove(),
    )

async def cmd_status(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    msg = await update.message.reply_text("🔄 Tekshirilmoqda...")
    try:
        cats = await get_categories()
        orgs = await get_organizations()
        wh_map = await get_warehouses_map()
        org_name = next(((o.get("name") or "") for o in orgs if (o.get("_id") or o.get("id")) == ORG_ID), ORG_ID)
        wh_name = wh_map.get(WAREHOUSE_ID, WAREHOUSE_ID)
        lines = [
            "✅ *Bito.uz bilan ulanish ishlayapti!*\n",
            f"🏢 Default tashkilot: *{_esc(org_name)}*",
            f"🏭 Default ombor: *{_esc(wh_name)}*",
            f"📂 Kategoriyalar: {len(cats)} ta",
            "",
            "*Sozlamalar:*",
            f"`ORG_ID`: {'✅' if ORG_ID else '❌'}",
            f"`WAREHOUSE_ID`: {'✅' if WAREHOUSE_ID else '❌'}",
            f"`CURRENCY_ID`: {'✅' if CURRENCY_ID else '❌'}",
            f"`RESPONSIBLE_ID`: {'✅' if RESPONSIBLE_ID else '❌'}",
            f"`PRICE_ID`: {'✅' if PRICE_ID else '❌'}",
        ]
        await msg.edit_text("\n".join(lines), parse_mode="Markdown")
    except Exception as e:
        await msg.edit_text(f"❌ Ulanib bo'lmadi:\n{e}")

async def _send_categories_picker(target_msg, page: int = 0, edit: bool = False):
    cats = await get_categories()
    if not cats:
        txt = "📭 Kategoriyalar topilmadi."
        await (target_msg.edit_text(txt) if edit else target_msg.reply_text(txt))
        return
    per_page = 8
    total_pages = max(1, (len(cats) + per_page - 1) // per_page)
    page = max(0, min(page, total_pages - 1))
    slice_cats = cats[page * per_page : (page + 1) * per_page]

    kb = []
    for c in slice_cats:
        cid = c.get("_id") or c.get("id")
        cname = c.get("name", "")[:32]
        cnt = c.get("item_count", 0)
        kb.append([InlineKeyboardButton(f"📂 {cname} ({cnt})", callback_data=f"cat_pick:{cid}")])

    nav = []
    if page > 0:
        nav.append(InlineKeyboardButton("⬅️ Oldingi", callback_data=f"cat_page:{page-1}"))
    if page < total_pages - 1:
        nav.append(InlineKeyboardButton("Keyingi ➡️", callback_data=f"cat_page:{page+1}"))
    if nav:
        kb.append(nav)

    txt = f"📂 *Kategoriya bo'yicha filtrlash ({page+1}/{total_pages}):*\nTanlang:"
    if edit:
        await target_msg.edit_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def cmd_categories(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    msg = await update.message.reply_text("🔄 Kategoriyalar yuklanmoqda...")
    try:
        await _send_categories_picker(msg, page=0, edit=True)
    except Exception as e:
        await msg.edit_text(f"❌ Xato:\n{e}")

async def cmd_setup(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    msg = await update.message.reply_text("🔄 IDlar yuklanmoqda...")
    try:
        orgs = await get_organizations()
        whs  = await get_warehouses()
        curs = await get_currencies()
        emps = await get_employees()
        prs  = await get_price_lists()
        lines = ["📋 *Bito.uz IDlari:*\n"]
        lines.append("*🏢 Tashkilotlar (`BITO_ORG_ID`):*")
        for o in orgs[:5]: lines.append(f"  `{o.get('_id') or o.get('id')}` — {_esc(o.get('name',''))}")
        lines.append("\n*🏭 Omborlar (`BITO_WAREHOUSE_ID`):*")
        for w in whs[:5]: lines.append(f"  `{w.get('_id') or w.get('id')}` — {_esc(w.get('name',''))}")
        lines.append("\n*💰 Valyutalar (`BITO_CURRENCY_ID`):*")
        for c in curs[:5]: lines.append(f"  `{c.get('_id') or c.get('id')}` — {_esc(c.get('name',''))}")
        lines.append("\n*👤 Xodimlar (`BITO_RESPONSIBLE_ID`):*")
        for e in emps[:5]: lines.append("  `{}` — {}".format(e.get('_id') or e.get('id'), _esc(e.get('name') or 'Noma\'lum')))
        lines.append("\n*🏷 Narx ro'yxatlari (`BITO_PRICE_ID`):*")
        for p in prs[:5]: lines.append(f"  `{p.get('_id') or p.get('id')}` — {_esc(p.get('name',''))}")
        text = "\n".join(lines)
        await msg.edit_text(text[:4000], parse_mode="Markdown")
    except Exception as e:
        await msg.edit_text(f"❌ Xato:\n{e}")

async def _send_suppliers_picker(target_msg, page: int = 0, edit: bool = False):
    sups = await get_suppliers()
    if not sups:
        txt = "📭 Taminotchilar topilmadi."
        await (target_msg.edit_text(txt) if edit else target_msg.reply_text(txt))
        return
    per_page = 10
    total_pages = max(1, (len(sups) + per_page - 1) // per_page)
    page = max(0, min(page, total_pages - 1))
    slice_sups = sups[page * per_page : (page + 1) * per_page]

    kb = []
    for s in slice_sups:
        sid = s.get("_id") or s.get("id")
        sname = s.get("name", "")[:35]
        kb.append([InlineKeyboardButton(f"🏭 {sname}", callback_data=f"sup_pick:{sid}")])

    nav = []
    if page > 0:
        nav.append(InlineKeyboardButton("⬅️ Oldingi", callback_data=f"sup_page:{page-1}"))
    if page < total_pages - 1:
        nav.append(InlineKeyboardButton("Keyingi ➡️", callback_data=f"sup_page:{page+1}"))
    if nav:
        kb.append(nav)

    txt = f"🏭 *Taminotchi bo'yicha filtrlash ({page+1}/{total_pages}, jami {len(sups)} ta):*\nTanlang (yoki chatda nomini yozing):"
    if edit:
        await target_msg.edit_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _ask_create_supplier(message, ctx: ContextTypes.DEFAULT_TYPE, name: str, phone: str = ""):
    clean_name = _to_latin(name).strip()
    if len(clean_name) < 2:
        await message.reply_text("❌ Taminotchi nomi kamida 2 ta harf bo'lishi kerak.")
        return
    ctx.user_data["pending_chat_edit"] = {
        "kind":  "create_supplier",
        "name":  clean_name,
        "phone": phone.strip(),
    }
    kb = InlineKeyboardMarkup([
        [InlineKeyboardButton("✅ Ha, yaratish", callback_data="chat_edit_confirm")],
        [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
    ])
    phone_line = f"\n📞 Telefon: `{_esc(phone)}`" if phone else ""
    await message.reply_text(
        f"⚠️ *Yangi taminotchi yaratishni tasdiqlang:*\n\n"
        f"🏭 Nomi: *{_esc(clean_name)}*{phone_line}",
        parse_mode="Markdown",
        reply_markup=kb,
    )

async def _ask_create_category(message, ctx: ContextTypes.DEFAULT_TYPE, name: str):
    clean_name = _to_latin(name).strip()
    if len(clean_name) < 2:
        await message.reply_text("❌ Kategoriya nomi kamida 2 ta harf bo'lishi kerak.")
        return
    ctx.user_data["pending_chat_edit"] = {
        "kind": "create_category",
        "name": clean_name,
    }
    kb = InlineKeyboardMarkup([
        [InlineKeyboardButton("✅ Ha, yaratish", callback_data="chat_edit_confirm")],
        [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
    ])
    await message.reply_text(
        f"⚠️ *Yangi kategoriya yaratishni tasdiqlang:*\n\n"
        f"📂 Nomi: *{_esc(clean_name)}*",
        parse_mode="Markdown",
        reply_markup=kb,
    )

async def cmd_newsupplier(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Yangi taminotchi yaratish."""
    if not await _allowed(update): return
    raw = " ".join(ctx.args).strip() if ctx.args else ""
    if not raw:
        await update.message.reply_text(
            "🏭 Yangi taminotchi yaratish:\n"
            "`/newsupplier Novvoy Toshkent`\n"
            "yoki telefon bilan:\n"
            "`/newsupplier Novvoy Toshkent +998901234567`\n\n"
            "Yoki chatda shunchaki yozing: _«yangi taminotchi qosh Novvoy Toshkent»_",
            parse_mode="Markdown",
        )
        return
    m_phone = re.search(r"(\+?\d[\d\-\s]{7,}\d)$", raw)
    phone = ""
    name = raw
    if m_phone:
        phone = re.sub(r"\s+", "", m_phone.group(1))
        name = raw[:m_phone.start()].strip()
    await _ask_create_supplier(update.message, ctx, name, phone)

async def cmd_newcategory(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Yangi kategoriya yaratish."""
    if not await _allowed(update): return
    name = " ".join(ctx.args).strip() if ctx.args else ""
    if not name:
        await update.message.reply_text(
            "📂 Yangi kategoriya yaratish:\n"
            "`/newcategory Nonvoylik mahsulotlari`\n\n"
            "Yoki chatda shunchaki yozing: _«yangi kategoriya qosh Nonvoylik»_",
            parse_mode="Markdown",
        )
        return
    await _ask_create_category(update.message, ctx, name)

async def _ask_capitalize_products(
    message,
    ctx: ContextTypes.DEFAULT_TYPE,
    category_query: str = "",
    supplier_query: str = "",
):
    wait_m = await message.reply_text("🔎 Mahsulotlar tekshirilmoqda...")
    global _products_cache_ts
    _products_cache_ts = 0.0

    scope_label = "📦 *Barcha mahsulotlar* ichida"
    if category_query:
        cats = await get_categories()
        cat = match_category(category_query, cats)
        if not cat:
            await wait_m.edit_text(f"😕 *{_esc(category_query)}* kategoriyasi topilmadi.", parse_mode="Markdown")
            return
        cid = cat.get("_id") or cat.get("id")
        all_prods = await get_products_by_category(cid, limit=1000)
        scope_label = f"📂 *{_esc(cat.get('name', ''))}* kategoriyasida"
    elif supplier_query:
        sups = await get_suppliers()
        sup = _match_supplier_by_query(supplier_query, sups)
        if not sup:
            await wait_m.edit_text(f"😕 *{_esc(supplier_query)}* taminotchisi topilmadi.", parse_mode="Markdown")
            return
        sid = sup.get("_id") or sup.get("id")
        all_prods = await get_products_by_supplier(sid, limit=1000)
        scope_label = f"🏭 *{_esc(sup.get('name', ''))}* taminotchisida"
    else:
        all_prods = await get_all_products_cached()

    targets = []
    for p in all_prods:
        pid = p.get("_id") or p.get("id")
        raw_name = (p.get("name") or "").strip()
        if pid and raw_name and raw_name[0].isalpha() and raw_name[0].islower():
            new_name = raw_name[0].upper() + raw_name[1:]
            targets.append({"id": pid, "old": raw_name, "new": new_name})

    if not targets:
        await wait_m.edit_text(f"✅ {scope_label} barcha mahsulotlarning bosh harfi allaqachon katta harfda!", parse_mode="Markdown")
        return

    ctx.user_data["pending_chat_edit"] = {
        "kind":    "capitalize_products",
        "targets": targets,
    }
    preview = "\n".join(
        f"  {i}. {_esc(t['old'])} → *{_esc(t['new'])}*"
        for i, t in enumerate(targets[:8], 1)
    )
    more = f"\n  ... va yana {len(targets) - 8} ta" if len(targets) > 8 else ""
    kb = InlineKeyboardMarkup([
        [InlineKeyboardButton(f"✅ Barchasini yangilash ({len(targets)} ta)", callback_data="chat_edit_confirm")],
        [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
    ])
    await wait_m.edit_text(
        f"⚠️ {scope_label} bosh harfi kichik bo'lgan *{len(targets)} ta* mahsulot topildi:\n\n"
        f"{preview}{more}\n\n"
        f"Barchasining bosh harfini katta harfga o'zgartiraymi?",
        parse_mode="Markdown",
        reply_markup=kb,
    )

async def cmd_fixcase(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Bosh harfi kichik bo'lgan barcha mahsulotlarni katta harfga o'zgartirish."""
    if not await _allowed(update): return
    await _ask_capitalize_products(update.message, ctx)

async def cmd_suppliers(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    msg = await update.message.reply_text("🔄 Taminotchilar yuklanmoqda...")
    try:
        await _send_suppliers_picker(msg, page=0, edit=True)
    except Exception as e:
        await msg.edit_text(f"❌ Xato:\n{e}")

async def cmd_stock(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Umumiy ombor bo'yicha mahsulot qidirish."""
    if not await _allowed(update): return
    query = " ".join(ctx.args).strip() if ctx.args else ""
    if not query:
        await update.message.reply_text(
            "📦 Qaysi mahsulotni qidirmoqchisiz?\n"
            "Shunchaki nomini yozing (katta/kichik harf va o/o' farqi yo'q, masalan: `orik` yoki `non nechta bor`).",
            parse_mode="Markdown",
        )
        return
    await _reply_stock_check(update.message, ctx, query)

async def cmd_plu(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Mahsulotlarning PLU raqamlarini filtrlash va tahrirlash."""
    if not await _allowed(update): return
    query = " ".join(ctx.args).strip() if ctx.args else ""
    await _reply_plu_check(update.message, ctx, query)

async def cmd_price(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Mahsulotning kelish va sotish narxini ko'rish."""
    if not await _allowed(update): return
    query = " ".join(ctx.args).strip() if ctx.args else ""
    if not query:
        await update.message.reply_text(
            "💰 Qaysi mahsulot narxini ko'rmoqchisiz?\n"
            "Masalan: `baranki narxi` yoki `/price chupa chups`.",
            parse_mode="Markdown",
        )
        return
    await _reply_stock_check(update.message, ctx, query)

# ═══════════════════════════ RASM HANDLER ══════════════════════════

async def on_photo(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    uid = update.effective_user.id
    ctx.user_data.pop("waiting_supplier_choice", None)
    ctx.user_data.pop("waiting_discount", None)

    if not all([ORG_ID, WAREHOUSE_ID, CURRENCY_ID, RESPONSIBLE_ID]):
        await update.message.reply_text(
            "⚠️ Avval `/setup` buyrug'ini yozing va IDlarni `.env` ga kiriting.",
            parse_mode="Markdown",
        )
        return

    msg = await update.message.reply_text("📸 Rasm qabul qilindi! 🤖 AI o'qiyapti...")

    try:
        file  = await ctx.bot.get_file(update.message.photo[-1].file_id)
        image = bytes(await file.download_as_bytearray())
    except Exception as e:
        await msg.edit_text(f"❌ Rasmni yuklab bo'lmadi:\n{e}"); return

    # Agar fakturadagi yangi mahsulot uchun shtrix-kod rasmi kutilayotgan bo'lsa
    wiz = ctx.user_data.get("inv_wizard")
    if wiz and wiz.get("step") == "barcode" and uid in sessions:
        await msg.edit_text("🔖 Rasmdan shtrix-kod o'qilmoqda...")
        try:
            info = await asyncio.to_thread(ai_classify_photo, image)
            barcode = re.sub(r"\D", "", str(info.get("barcode") or ""))
        except Exception:
            barcode = ""
        if barcode:
            idx = wiz["idx"]
            sessions[uid]["products"][idx]["ai_barcode"] = barcode
            await msg.edit_text(f"✅ Shtrix-kod o'qildi: `{barcode}`", parse_mode="Markdown")
            await _wizard_ask_category(update.message, ctx, uid, idx, edit=False)
        else:
            await msg.edit_text(
                "😕 Rasmdan shtrix-kod raqami aniq o'qilmadi.\n"
                "Yaqinroq qilib qayta rasm yuboring, raqamini yozing yoki «Shtrix-kodsiz» tugmasini bosing."
            )
        return

    await msg.edit_text("🔍 Rasm turi aniqlanmoqda...")
    photo_info = {}
    try:
        photo_info = await asyncio.to_thread(ai_classify_photo, image)
    except Exception as e:
        logger.warning(f"ai_classify_photo xato, faktura sifatida davom etilmoqda: {e}")

    if photo_info.get("type") == "barcode":
        barcode = re.sub(r"\D", "", str(photo_info.get("barcode") or ""))
        hint = (photo_info.get("product_hint") or "").strip()
        if barcode:
            await _reply_stock_check(update.message, ctx, barcode, wait_msg=msg)
        elif hint:
            await _reply_stock_check(update.message, ctx, hint, wait_msg=msg)
        else:
            await msg.edit_text("😕 Rasmdan shtrix-kod raqami aniq o'qilmadi. Shtrix-kodni yaqinroq va yorug'roq qilib rasmga oling.")
        return

    await msg.edit_text("🔍 Faktura tahlil qilinmoqda (lotinchaga o'girish, dona/kg)...")
    try:
        result   = await asyncio.to_thread(ai_read_invoice, image)
        products = result.get("products", [])
    except json.JSONDecodeError:
        await msg.edit_text("😕 AI rasmni o'qiy olmadi. Rasmni aniqroq qilib qayta yuboring."); return
    except Exception as e:
        await msg.edit_text(f"❌ AI xatosi:\n{e}"); return

    if not products:
        await msg.edit_text("😕 Rasmdan mahsulot topilmadi."); return

    await msg.edit_text(f"🔎 {len(products)} ta mahsulot omborda qidirilmoqda...")

    units_list = await get_units()
    umap       = _unit_map(units_list)
    dona_id    = umap.get("dona") or umap.get("шт") or (
        (units_list[0].get("_id") or units_list[0].get("id")) if units_list else None)
    kg_id      = umap.get("kg") or umap.get("кг")
    litr_id    = umap.get("litr") or umap.get("л") or umap.get("l")

    categories = await get_categories()

    enriched = []
    for p in products:
        latin_name = _to_latin(p.get("name", ""))
        orig_name  = p.get("original_name", "")

        found = None
        if p.get("barcode"):
            found = await find_by_barcode(p["barcode"])
        if not found:
            found = await find_by_name(latin_name, orig_name)

        unit_key = p.get("unit", "dona").lower()
        if "kg" in unit_key or "кг" in unit_key or p.get("is_weight"):
            unit_id = kg_id or dona_id
            unit_label = "kg"
            is_weight = True
        elif "litr" in unit_key or unit_key in ("l", "л"):
            unit_id = litr_id or dona_id
            unit_label = "litr"
            is_weight = False
        else:
            unit_id = umap.get(unit_key) or dona_id
            unit_label = "dona"
            is_weight = False

        ai_cat  = _to_latin(p.get("category", ""))
        cat_obj = match_category(ai_cat, categories)

        qty    = float(p.get("quantity", 1) or 1)
        pprice = float(p.get("purchase_price", 0) or 0)
        sprice = float(p.get("selling_price", 0) or 0)

        enriched.append({
            "ai_name":           latin_name,
            "ai_barcode":        p.get("barcode", ""),
            "ai_plu":            p.get("plu", ""),
            "ai_qty":            qty,
            "ai_unit":           unit_label,
            "ai_purchase_price": pprice,
            "ai_selling_price":  sprice,
            "ai_total":          qty * pprice,
            "ai_is_weight":      is_weight,
            "ai_category":       ai_cat,
            "unit_id":           unit_id,
            "category_id":       cat_obj.get("_id") or cat_obj.get("id") if cat_obj else None,
            "category_name":     cat_obj.get("name", "") if cat_obj else "",
            "bito_id":           found.get("_id") or found.get("id") if found else None,
            "bito_name":         found.get("name") if found else None,
            "bito_stock":        _extract_stock(found) if found else 0.0,
            "bito_unit":         _extract_unit_name(found) if found else unit_label,
            "bito_supplier_ids": found.get("supplier_ids", []) if found else [],
            "is_new":            found is None,
        })

    total_sum = sum(p["ai_total"] for p in enriched)

    sessions[uid] = {
        "products":      enriched,
        "supplier_id":   "",
        "supplier_name": "",
        "discount":      0.0,
        "step":          "choose_supplier",
        "inv_number":    result.get("invoice_number", ""),
        "supplier_hint": result.get("supplier", ""),
        "total_sum":     total_sum,
    }

    await _ask_supplier(ctx, msg, uid, result.get("supplier", ""))

# ─── Taminotchi tanlash (raqamlab, barchasi) ──────────────────────

async def _send_numbered_suppliers(
    target_msg,
    ctx: ContextTypes.DEFAULT_TYPE,
    header_text: str,
    product_names: list[str],
    mode: str,
    hint: str = "",
    edit_first: bool = False,
    preferred_ids: Optional[list[str]] = None,
):
    """Faqat mahsulotga eng yaqin taminotchilarni raqamlab chiqarish (barchasi ixtiyoriy)."""
    all_sups = await get_suppliers()
    if not all_sups:
        err = "❌ Bito.uz da taminotchilar topilmadi."
        await (target_msg.edit_text(err) if edit_first else target_msg.reply_text(err))
        return

    top_sups, other_sups = await asyncio.to_thread(
        ai_rank_suppliers, product_names, all_sups, hint, preferred_ids
    )
    shown_sups = top_sups if top_sups else all_sups[:10]
    ctx.user_data["waiting_supplier_choice"] = {
        "mode": mode,
        "list": shown_sups,
        "all":  top_sups + other_sups,
    }

    sup_lines = ["🎯 *Yaqin taminotchilar:*"]
    for idx, s in enumerate(shown_sups, 1):
        sup_lines.append(f"*{idx}.* {_esc(s.get('name', ''))}")

    sup_lines.append(
        f"\n✍️ *Raqamini* (1–{len(shown_sups)}) yoki *boshqa taminotchi nomini* yozing:"
    )

    text = f"{header_text}\n\n" + "\n".join(sup_lines)
    if len(text) > 3900:
        text = text[:3850] + "..."

    cancel_cb = "chat_add_cancel" if mode == "chat_add" else "cancel"
    kb = InlineKeyboardMarkup([
        [InlineKeyboardButton("📋 Barcha taminotchilarni ko'rish", callback_data="show_all_suppliers")],
        [InlineKeyboardButton("❌ Bekor qilish", callback_data=cancel_cb)],
    ])

    if edit_first:
        await target_msg.edit_text(text, parse_mode="Markdown", reply_markup=kb)
    else:
        await target_msg.reply_text(text, parse_mode="Markdown", reply_markup=kb)

async def _ask_supplier(ctx: ContextTypes.DEFAULT_TYPE, msg, uid: int, hint: str = ""):
    sess = sessions[uid]
    prods = sess["products"]
    new_c = sum(1 for p in prods if p["is_new"])
    old_c = len(prods) - new_c

    lines = [
        f"✅ *{len(prods)} ta mahsulot tahlil qilindi*",
        f"  🆕 Yangi: {new_c} ta  |  ✅ Omborda mavjud: {old_c} ta",
        f"  💰 Umumiy narx: *{_fmt(sess['total_sum'])} so'm*\n",
    ]
    prod_names = []
    pref_sup_ids = []
    for i, p in enumerate(prods[:12], 1):
        pname = p["bito_name"] if not p["is_new"] else p["ai_name"]
        prod_names.append(pname)
        for sid in (p.get("bito_supplier_ids") or []):
            if sid not in pref_sup_ids:
                pref_sup_ids.append(sid)
        if not p["is_new"]:
            lines.append(
                f"{i}. ✅ *{_esc(p['bito_name'])}* "
                f"(Umumiy ombor: {p.get('bito_stock', 0):g} {p.get('bito_unit', 'dona')}) "
                f"→ +{p['ai_qty']:g} {p['ai_unit']}"
            )
        else:
            lines.append(
                f"{i}. 🆕 *{_esc(p['ai_name'])}* "
                f"({p['ai_qty']:g} {p['ai_unit']})"
            )
    if len(prods) > 12:
        lines.append(f"...va yana {len(prods) - 12} ta")

    await _send_numbered_suppliers(
        msg, ctx, "\n".join(lines), prod_names, mode="session", hint=hint,
        edit_first=True, preferred_ids=pref_sup_ids,
    )

# ─── Mahsulotlar ro'yxati + aksiya ────────────────────────────────

async def _show_products(target_msg, uid: int, is_edit: bool = True):
    sess = sessions[uid]
    products = sess["products"]

    lines = ["📋 *Mahsulotlar ro'yxati:*\n"]
    if sess.get("supplier_name") and sess["supplier_name"] != "none":
        lines.append(f"🏭 Taminotchi: *{_esc(sess['supplier_name'])}*\n")

    grand_total = 0
    for i, p in enumerate(products, 1):
        status = "🆕 YANGI" if p["is_new"] else "✅ Mavjud"
        name   = _esc(p["bito_name"] if not p["is_new"] else p["ai_name"])
        total  = p["ai_total"]
        grand_total += total

        stock_str = (
            f" _(Omborda: {p.get('bito_stock', 0):g} {p.get('bito_unit', 'dona')})_"
            if not p["is_new"] else ""
        )
        cat_str = f"\n   📂 {_esc(p['category_name'])}" if p.get("category_name") else ""
        plu_str = f"\n   🔢 PLU: {_esc(p['ai_plu'])}" if p.get("ai_plu") else ""
        bar_str = f"\n   🔖 {_esc(p['ai_barcode'])}" if p.get("ai_barcode") else ""

        lines.append(
            f"{i}. {status} — *{name}*{stock_str}\n"
            f"   📦 {p['ai_qty']:g} {p['ai_unit']}"
            f"{'  ⚖️' if p.get('ai_is_weight') else ''}\n"
            f"   💰 Kelgan: {_fmt(p['ai_purchase_price'])} so'm\n"
            f"   🏷 Sotish: {_fmt(p['ai_selling_price'])} so'm\n"
            f"   🧾 Jami: *{_fmt(total)} so'm*"
            f"{cat_str}{plu_str}{bar_str}\n"
        )

    discount = sess.get("discount", 0)
    lines.append("━━━━━━━━━━━━━━━━━━━")
    lines.append(f"💰 *Umumiy narx: {_fmt(grand_total)} so'm*")
    if discount > 0:
        lines.append(f"🎁 Aksiya/chegirma: -{_fmt(discount)} so'm")
        lines.append(f"✅ To'lov: *{_fmt(grand_total - discount)} so'm*")

    new_c = sum(1 for p in products if p["is_new"])
    if new_c:
        lines.append(f"\n⚠️ _{new_c} ta yangi mahsulot katalogga lotinchada qo'shiladi._")

    text = "\n".join(lines)
    if len(text) > 4000:
        text = text[:3900] + "..."

    keyboard = [
        [InlineKeyboardButton("🎁 Aksiya/chegirma qo'shish", callback_data="add_discount")],
        [InlineKeyboardButton("✅ Tasdiqlash — Bito.uz ga kiritish", callback_data="confirm")],
        [
            InlineKeyboardButton("⬅️ Orqaga", callback_data="back_to_supplier"),
            InlineKeyboardButton("❌ Bekor qilish", callback_data="cancel"),
        ],
    ]
    if is_edit:
        await target_msg.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(keyboard))
    else:
        await target_msg.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(keyboard))

# ─── Tugmalar ─────────────────────────────────────────────────────

async def on_button(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    q   = update.callback_query
    uid = q.from_user.id
    await q.answer()

    # Chatbot qo'shish tasdiqlash
    if q.data == "chat_add_cancel":
        ctx.user_data.pop("pending_chat_add", None)
        ctx.user_data.pop("waiting_supplier_choice", None)
        await q.edit_message_text("❌ Omborga qo'shish bekor qilindi.")
        return

    if q.data == "chat_add_confirm":
        pending = ctx.user_data.pop("pending_chat_add", None)
        if not pending or not pending.get("supplier_id"):
            await q.edit_message_text("❌ Tasdiqlash muddati tugagan. Qaytadan so'rang.")
            return
        sid = pending["supplier_id"]
        sname = pending.get("supplier_name", "")
        ctx.user_data["last_supplier"] = {"id": sid, "name": sname}
        await q.edit_message_text(f"⏳ *{_esc(sname)}* orqali omborga qo'shilmoqda...", parse_mode="Markdown")
        try:
            res = await create_purchase(
                items=[{
                    "product_id":    pending["product_id"],
                    "amount":        pending["quantity"],
                    "cost":          pending["cost"],
                    "selling_price": pending["sell"],
                }],
                supplier_id=sid,
                note="0709 mbt",
            )
            new_total = pending["old_stock"] + pending["quantity"]
            if ctx.user_data.get("last_product", {}).get("id") == pending["product_id"]:
                ctx.user_data["last_product"]["stock"] = new_total
            rid = res.get("_id") or res.get("id", "OK")
            await q.edit_message_text(
                f"✅ *Omborga muvaffaqiyatli qo'shildi!*\n\n"
                f"📦 Mahsulot: *{_esc(pending['name'])}*\n"
                f"🏭 Taminotchi: *{_esc(sname)}*\n"
                f"➕ Qo'shildi: +{pending['quantity']:g} {pending['unit']}\n"
                f"📊 Yangi qoldiq: *{new_total:g} {pending['unit']}*\n"
                f"🆔 Hujjat ID: `{rid}`",
                parse_mode="Markdown",
            )
        except Exception as e:
            await q.edit_message_text(f"❌ Xato yuz berdi:\n{e}")
        return

    if q.data == "menu_stock_hint":
        await q.message.reply_text("📦 Qidirmoqchi bo'lgan mahsulotingiz nomini (yoki shtrix-kodini) yozing:")
        return

    if q.data == "menu_plu":
        await _reply_plu_check(q.message, ctx, "")
        return

    if q.data == "menu_cats":
        await _send_categories_picker(q.message, page=0, edit=False)
        return

    if q.data == "menu_sups":
        await _send_suppliers_picker(q.message, page=0, edit=False)
        return

    if q.data == "menu_status":
        cats = await get_categories()
        await q.message.reply_text(
            f"✅ *Bito.uz ulanishi faol!* (Kategoriyalar: {len(cats)} ta)",
            parse_mode="Markdown",
        )
        return

    if q.data.startswith("cat_page:"):
        pg = int(q.data.split(":")[1])
        await _send_categories_picker(q.message, page=pg, edit=True)
        return

    if q.data.startswith("cat_pick:"):
        cid = q.data.split(":", 1)[1]
        await q.edit_message_text("🔎 Kategoriya mahsulotlari yuklanmoqda...")
        items = await get_products_by_category(cid, limit=200)
        cname = cid
        for c in await get_categories():
            if (c.get("_id") or c.get("id")) == cid:
                cname = c.get("name", cid)
                break
        ctx.user_data["browse_state"] = {
            "title": f"📂 *{_esc(cname)}*",
            "items": items,
            "page":  0,
        }
        await _render_product_browser(q.message, ctx, page=0, edit=True)
        return

    if q.data.startswith("sup_page:"):
        pg = int(q.data.split(":")[1])
        await _send_suppliers_picker(q.message, page=pg, edit=True)
        return

    if q.data.startswith("sup_pick:"):
        sid = q.data.split(":", 1)[1]
        await q.edit_message_text("🔎 Taminotchi mahsulotlari yuklanmoqda...")
        items = await get_products_by_supplier(sid, limit=200)
        sname = sid
        for s in await get_suppliers():
            if (s.get("_id") or s.get("id")) == sid:
                sname = s.get("name", sid)
                break
        ctx.user_data["browse_state"] = {
            "title": f"🏭 *{_esc(sname)}*",
            "items": items,
            "page":  0,
        }
        await _render_product_browser(q.message, ctx, page=0, edit=True)
        return

    if q.data.startswith("browse_page:"):
        pg = int(q.data.split(":")[1])
        await _render_product_browser(q.message, ctx, page=pg, edit=True)
        return

    if q.data == "browse_back":
        ctx.user_data.pop("waiting_product_edit", None)
        st = ctx.user_data.get("browse_state")
        if not st:
            await q.edit_message_text("❌ Ro'yxat topilmadi.")
            return
        await _render_product_browser(q.message, ctx, page=st.get("page", 0), edit=True)
        return

    if q.data.startswith("pedit_idx:"):
        idx = int(q.data.split(":")[1])
        st = ctx.user_data.get("browse_state") or {}
        items = st.get("items") or []
        if 0 <= idx < len(items):
            pid = items[idx].get("_id") or items[idx].get("id")
            await _show_product_edit_card(q.message, ctx, pid, edit=True)
        else:
            await q.edit_message_text("❌ Mahsulot topilmadi.")
        return

    if q.data == "pedit_cancel":
        ctx.user_data.pop("waiting_product_edit", None)
        pid = ctx.user_data.get("editing_product_id")
        if pid:
            await _show_product_edit_card(q.message, ctx, pid, edit=True)
        else:
            await q.edit_message_text("❌ Bekor qilindi.")
        return

    if q.data.startswith("pedit_act:"):
        act = q.data.split(":")[1]
        pid = ctx.user_data.get("editing_product_id")
        if not pid:
            await q.edit_message_text("❌ Mahsulot topilmadi.")
            return
        if act == "cat":
            cats = await get_categories()
            kb = []
            for c in cats[:16]:
                cid = c.get("_id") or c.get("id")
                kb.append([InlineKeyboardButton(f"📂 {c.get('name','')[:30]}", callback_data=f"pedit_setcat:{cid}")])
            kb.append([InlineKeyboardButton("❌ Bekor qilish", callback_data="pedit_cancel")])
            await q.edit_message_text("📂 *Yangi kategoriyani tanlang:*", parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
            return

        prompts = {
            "name":    "✏️ *Yangi mahsulot nomini yozing* (lotinchaga o'giriladi):",
            "plu":     "🔢 *Yangi PLU raqamini yozing:*",
            "barcode": "🔖 *Yangi shtrix-kodni yozing:*",
        }
        ctx.user_data["waiting_product_edit"] = {"pid": pid, "field": act}
        kb = InlineKeyboardMarkup([[InlineKeyboardButton("❌ Bekor qilish", callback_data="pedit_cancel")]])
        await q.edit_message_text(prompts.get(act, "Yangi qiymatni yozing:"), parse_mode="Markdown", reply_markup=kb)
        return

    if q.data.startswith("pedit_setcat:"):
        cid = q.data.split(":", 1)[1]
        pid = ctx.user_data.get("editing_product_id")
        if not pid:
            await q.edit_message_text("❌ Mahsulot topilmadi.")
            return
        await q.edit_message_text("⏳ Kategoriya yangilanmoqda...")
        try:
            await update_product(pid, new_category_id=cid)
            await _show_product_edit_card(q.message, ctx, pid, edit=True)
        except Exception as e:
            await q.edit_message_text(f"❌ Xato:\n{e}")
        return

    if q.data == "chat_edit_cancel":
        ctx.user_data.pop("pending_chat_edit", None)
        await q.edit_message_text("❌ O'zgartirish bekor qilindi.")
        return

    if q.data in ("chat_edit_confirm", "chat_edit_confirm_first"):
        pending = ctx.user_data.pop("pending_chat_edit", None)
        if not pending:
            await q.edit_message_text("❌ Tasdiqlash muddati tugagan. Qaytadan yozing.")
            return
        only_first = (q.data == "chat_edit_confirm_first")
        await q.edit_message_text("⏳ Bito.uz da yangilanmoqda...")
        try:
            kind = pending["kind"]
            if kind == "rename_product":
                await update_product(pending["id"], new_name=pending["new_name"])
                if ctx.user_data.get("last_product", {}).get("id") == pending["id"]:
                    ctx.user_data["last_product"]["name"] = _to_latin(pending["new_name"])
                await q.edit_message_text(
                    f"✅ *Mahsulot nomi o'zgartirildi!*\n\n"
                    f"📦 Eski: {_esc(pending['old_name'])}\n"
                    f"✏️ Yangi: *{_esc(_to_latin(pending['new_name']))}*",
                    parse_mode="Markdown",
                )
            elif kind == "update_plu":
                _, plu_saved = await update_product(pending["id"], new_plu=pending["new_plu"])
                if plu_saved:
                    if ctx.user_data.get("last_product", {}).get("id") == pending["id"]:
                        ctx.user_data["last_product"]["plu"] = pending["new_plu"]
                    await q.edit_message_text(
                        f"✅ *PLU kodi yangilandi!*\n\n"
                        f"📦 Mahsulot: *{_esc(pending['name'])}*\n"
                        f"🔢 Yangi PLU: `{pending['new_plu']}`",
                        parse_mode="Markdown",
                    )
                else:
                    await q.edit_message_text(
                        f"⚠️ Bito Integration API v2 mavjud mahsulotning PLU (`custom_fields`) maydonini yangilashga ruxsat bermadi.\n"
                        f"📦 *{_esc(pending['name'])}* uchun PLU `{pending['new_plu']}` ni Bito.uz saytidan kiriting (yangi mahsulot qo'shishda esa bot avtomatik saqlaydi).",
                        parse_mode="Markdown",
                    )
            elif kind == "rename_supplier":
                await update_supplier_name(pending["id"], pending["new_name"])
                await q.edit_message_text(
                    f"✅ *Taminotchi nomi o'zgartirildi!*\n\n"
                    f"🏭 Eski: {_esc(pending['old_name'])}\n"
                    f"✏️ Yangi: *{_esc(_to_latin(pending['new_name']))}*",
                    parse_mode="Markdown",
                )
            elif kind == "create_supplier":
                await create_supplier(pending["name"], pending.get("phone", ""))
                phone_line = f"\n📞 Telefon: `{_esc(pending['phone'])}`" if pending.get("phone") else ""
                await q.edit_message_text(
                    f"✅ *Yangi taminotchi yaratildi!*\n\n"
                    f"🏭 Nomi: *{_esc(_to_latin(pending['name']))}*{phone_line}",
                    parse_mode="Markdown",
                )
            elif kind == "create_category":
                await create_category(pending["name"])
                await q.edit_message_text(
                    f"✅ *Yangi kategoriya yaratildi!*\n\n"
                    f"📂 Nomi: *{_esc(_to_latin(pending['name']))}*",
                    parse_mode="Markdown",
                )
            elif kind == "capitalize_products":
                global _products_cache_ts
                targets = pending.get("targets", [])
                total = len(targets)
                sem = asyncio.Semaphore(5)
                ok_cnt, fail_cnt, done_cnt = 0, 0, 0

                async def _upd_one(t):
                    nonlocal ok_cnt, fail_cnt, done_cnt
                    async with sem:
                        try:
                            await update_product(t["id"], new_name=t["new"])
                            ok_cnt += 1
                        except Exception:
                            fail_cnt += 1
                        done_cnt += 1

                for i in range(0, total, 30):
                    batch = targets[i : i + 30]
                    await asyncio.gather(*(_upd_one(t) for t in batch))
                    try:
                        await q.edit_message_text(f"⏳ Yangilanmoqda: {done_cnt}/{total} ta...")
                    except Exception:
                        pass

                _products_cache_ts = 0.0
                fail_line = f"\n❌ Xato: {fail_cnt} ta" if fail_cnt else ""
                await q.edit_message_text(
                    f"✅ *{ok_cnt} ta mahsulotning bosh harfi katta harfga o'zgartirildi!*{fail_line}",
                    parse_mode="Markdown",
                )
            elif kind == "move_category":
                cat_id = pending.get("category_id", "")
                cat_name = pending.get("category_name", "")
                created_new = False
                if pending.get("create_category") or not cat_id:
                    new_cat = await create_category(cat_name)
                    cat_id = new_cat.get("_id") or new_cat.get("id") or ""
                    if not cat_id:
                        cats = await get_categories()
                        matched_cat = match_category(cat_name, cats)
                        if matched_cat:
                            cat_id = matched_cat.get("_id") or matched_cat.get("id") or ""
                    created_new = True
                if not cat_id:
                    await q.edit_message_text("❌ Kategoriya ID si olinmadi.")
                    return

                target_items = pending["items"][:1] if only_first else pending["items"]
                ok_names, fail_names = [], []
                for it in target_items:
                    try:
                        await update_product(it["id"], new_category_id=cat_id)
                        ok_names.append(it["name"])
                    except Exception:
                        fail_names.append(it["name"])
                _products_cache_ts = 0.0

                created_note = " _(yangi yaratildi)_" if created_new else ""
                if len(ok_names) == 1 and not fail_names:
                    await q.edit_message_text(
                        f"✅ *Mahsulot kategoriyaga o'tkazildi!*\n\n"
                        f"📦 Mahsulot: *{_esc(ok_names[0])}*\n"
                        f"📂 Kategoriya: *{_esc(cat_name)}*{created_note}",
                        parse_mode="Markdown",
                    )
                else:
                    fail_line = f"\n❌ Xato: {len(fail_names)} ta" if fail_names else ""
                    await q.edit_message_text(
                        f"✅ *{len(ok_names)} ta mahsulot kategoriyaga o'tkazildi!*\n\n"
                        f"📂 Kategoriya: *{_esc(cat_name)}*{created_note}{fail_line}",
                        parse_mode="Markdown",
                    )
        except Exception as e:
            await q.edit_message_text(f"❌ Xato yuz berdi:\n{e}")
        return

    if q.data == "chat_add_pick_sup":
        pending = ctx.user_data.get("pending_chat_add")
        if not pending:
            await q.edit_message_text("❌ Tasdiqlash muddati tugagan. Qaytadan so'rang.")
            return
        header = (
            f"📦 Mahsulot: *{_esc(pending['name'])}* (+{pending['quantity']:g} {pending['unit']})\n"
            f"🧾 Jami: *{_fmt(pending['quantity'] * pending['cost'])} so'm*"
        )
        await _send_numbered_suppliers(
            q.message, ctx, header, [pending["name"]], mode="chat_add", edit_first=True
        )
        return

    if q.data == "show_all_suppliers":
        sup_wait = ctx.user_data.get("waiting_supplier_choice")
        if not sup_wait:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        all_list = sup_wait.get("all") or sup_wait.get("list") or []
        sup_wait["list"] = all_list
        mode = sup_wait.get("mode", "session")
        lines = [f"📋 *Barcha taminotchilar ({len(all_list)} ta):*\n"]
        for idx, s in enumerate(all_list, 1):
            lines.append(f"{idx}. {_esc(s.get('name', ''))}")
        lines.append(f"\n✍️ *Raqamini* (1–{len(all_list)}) yozing:")

        chunks, cur = [], ""
        for ln in lines:
            if len(cur) + len(ln) + 1 > 3700:
                chunks.append(cur); cur = ln
            else:
                cur = f"{cur}\n{ln}" if cur else ln
        if cur: chunks.append(cur)

        cancel_cb = "chat_add_cancel" if mode == "chat_add" else "cancel"
        kb = InlineKeyboardMarkup([[InlineKeyboardButton("❌ Bekor qilish", callback_data=cancel_cb)]])
        for i, ch in enumerate(chunks):
            markup = kb if i == len(chunks) - 1 else None
            if i == 0:
                await q.edit_message_text(ch, parse_mode="Markdown", reply_markup=markup)
            else:
                await q.message.reply_text(ch, parse_mode="Markdown", reply_markup=markup)
        return

    if q.data == "cancel":
        ctx.user_data.pop("waiting_discount", None)
        ctx.user_data.pop("waiting_supplier_choice", None)
        ctx.user_data.pop("inv_wizard", None)
        sessions.pop(uid, None)
        await q.edit_message_text("❌ Bekor qilindi.")
        return

    if q.data == "back_to_supplier":
        sess = sessions.get(uid)
        if not sess:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        await _ask_supplier(ctx, q.message, uid, sess.get("supplier_hint", ""))
        return

    if q.data.startswith("sup:"):
        _, sid, sname = q.data.split(":", 2)
        sess = sessions.get(uid, {})
        sess["supplier_id"]   = sid if sid != "none" else ""
        sess["supplier_name"] = sname if sname != "none" else ""
        await _show_products(q.message, uid, is_edit=True)
        return

    if q.data == "add_discount":
        sess = sessions.get(uid)
        if not sess: return
        ctx.user_data["waiting_discount"] = True
        kb = [[
            InlineKeyboardButton("⬅️ Orqaga", callback_data="show_products"),
            InlineKeyboardButton("❌ Bekor qilish", callback_data="cancel"),
        ]]
        await q.edit_message_text(
            "🎁 *Aksiya/chegirma miqdorini yozing:*\n\n"
            "Masalan:\n"
            "• `50000` — 50 000 so'm chegirma\n"
            "• `10%` — foizda",
            parse_mode="Markdown",
            reply_markup=InlineKeyboardMarkup(kb),
        )
        return

    if q.data.startswith("inv_sell:"):
        wiz = ctx.user_data.get("inv_wizard")
        sess = sessions.get(uid)
        if not wiz or not sess:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        idx = wiz["idx"]
        val = q.data.split(":", 1)[1]
        if val != "keep":
            sess["products"][idx]["ai_selling_price"] = float(val)
        await _wizard_ask_barcode(q.message, ctx, uid, idx, edit=True)
        return

    if q.data.startswith("inv_bc:"):
        wiz = ctx.user_data.get("inv_wizard")
        sess = sessions.get(uid)
        if not wiz or not sess:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        idx = wiz["idx"]
        val = q.data.split(":", 1)[1]
        if val == "skip":
            sess["products"][idx]["ai_barcode"] = ""
        await _wizard_ask_category(q.message, ctx, uid, idx, edit=True)
        return

    if q.data.startswith("inv_cat:"):
        wiz = ctx.user_data.get("inv_wizard")
        sess = sessions.get(uid)
        if not wiz or not sess:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        idx = wiz["idx"]
        p = sess["products"][idx]
        val = q.data.split(":", 1)[1]
        if val == "none":
            p["category_id"] = None
            p["category_name"] = ""
        elif val != "keep":
            p["category_id"] = val
            cats = await get_categories()
            p["category_name"] = next((c.get("name", "") for c in cats if (c.get("_id") or c.get("id")) == val), "")
        await _wizard_finish_item(q.message, ctx, uid, idx, edit=True)
        return

    if q.data == "inv_skip_item":
        wiz = ctx.user_data.get("inv_wizard")
        sess = sessions.get(uid)
        if not wiz or not sess:
            await q.edit_message_text("❌ Sessiya topilmadi.")
            return
        idx = wiz["idx"]
        sess["products"][idx]["skip_create"] = True
        await _wizard_finish_item(q.message, ctx, uid, idx, edit=True)
        return

    if q.data == "confirm":
        sess = sessions.get(uid)
        if not sess:
            await q.edit_message_text("❌ Sessiya topilmadi. Rasmni qayta yuboring.")
            return

        next_idx = _next_unreviewed_new_idx(sess)
        if next_idx is not None:
            await _wizard_ask_sell(q.message, ctx, uid, next_idx, edit=True)
            return

        await _execute_invoice_confirm(q.message, ctx, uid, edit=True)
        return

async def _execute_invoice_confirm(target_msg, ctx: ContextTypes.DEFAULT_TYPE, uid: int, edit: bool = True):
        sess = sessions.get(uid)
        if not sess:
            txt = "❌ Sessiya topilmadi. Rasmni qayta yuboring."
            await (target_msg.edit_text(txt) if edit else target_msg.reply_text(txt))
            return

        status_msg = await (
            target_msg.edit_text("⏳ Bito.uz ga kiritilmoqda...")
            if edit else
            target_msg.reply_text("⏳ Bito.uz ga kiritilmoqda...")
        )
        products     = sess["products"]
        supplier_id  = sess.get("supplier_id", "")
        discount     = sess.get("discount", 0.0)
        supply_items = []
        new_ok, new_fail = [], []

        for p in products:
            if p["is_new"] and not p.get("skip_create"):
                try:
                    created = await create_product(
                        name           = p["ai_name"],
                        barcode        = p["ai_barcode"],
                        unit_id        = p["unit_id"],
                        purchase_price = p["ai_purchase_price"],
                        selling_price  = p["ai_selling_price"],
                        category_id    = p.get("category_id"),
                        plu            = p.get("ai_plu", ""),
                        is_weight      = p.get("ai_is_weight", False),
                    )
                    pid = created.get("_id") or created.get("id")
                    if pid:
                        p["bito_id"] = pid
                        new_ok.append(
                            f"{_to_latin(p['ai_name'])}"
                            + (f" [{p['category_name']}]" if p.get("category_name") else "")
                        )
                    else:
                        new_fail.append(p["ai_name"])
                except Exception as e:
                    logger.error(f"Mahsulot yaratish xatosi: {e}")
                    new_fail.append(f"{p['ai_name']} ({str(e)[:40]})")

        for p in products:
            if p.get("bito_id") and not p.get("skip_create"):
                supply_items.append({
                    "product_id":    p["bito_id"],
                    "amount":        p["ai_qty"],
                    "cost":          p["ai_purchase_price"],
                    "selling_price": p["ai_selling_price"],
                })

        supply_result = None
        supply_error  = None
        if supply_items:
            try:
                supply_result = await create_purchase(
                    items       = supply_items,
                    supplier_id = supplier_id,
                    discount    = discount,
                    note        = "0709 mbt",
                )
            except Exception as e:
                supply_error = str(e)

        total = sum(p["ai_total"] for p in products if not p.get("skip_create"))
        lines = ["🎉 *Natija:*\n"]
        if new_ok:
            lines.append(f"🆕 Yangi qo'shildi ({len(new_ok)} ta):")
            for n in new_ok:
                lines.append(f"  ✅ {_esc(n)}")
        if new_fail:
            lines.append(f"\n❌ Qo'shilmadi ({len(new_fail)} ta):")
            for n in new_fail:
                lines.append(f"  ❌ {_esc(n)}")
        old_c = sum(1 for p in products if not p["is_new"])
        if old_c:
            lines.append(f"\n📦 Mavjud mahsulotlar: {old_c} ta ✅")

        lines.append(f"\n💰 Umumiy narx: *{_fmt(total)} so'm*")
        if discount > 0:
            lines.append(f"🎁 Chegirma: -{_fmt(discount)} so'm")
            lines.append(f"✅ To'lov: *{_fmt(total - discount)} so'm*")

        if supply_result:
            sid_val = supply_result.get("_id") or supply_result.get("id", "N/A")
            lines.append("\n📄 *Taminot hujjati yaratildi!*")
            lines.append(f"🆔 ID: `{sid_val}`")
            lines.append("\n🔗 https://shukrona1.bito.uz/supply/purchases/list")
        elif supply_error:
            lines.append(f"\n⚠️ Taminot yaratilmadi:\n{supply_error[:200]}")

        ctx.user_data.pop("inv_wizard", None)
        sessions.pop(uid, None)
        await status_msg.edit_text("\n".join(lines), parse_mode="Markdown")

def _next_unreviewed_new_idx(sess: dict) -> Optional[int]:
    for idx, p in enumerate(sess.get("products", [])):
        if p.get("is_new") and not p.get("wizard_done"):
            return idx
    return None

def _new_items_progress(sess: dict, idx: int) -> tuple[int, int]:
    new_idxs = [i for i, p in enumerate(sess.get("products", [])) if p.get("is_new")]
    pos = new_idxs.index(idx) + 1 if idx in new_idxs else 1
    return pos, len(new_idxs)

async def _wizard_ask_sell(target_msg, ctx: ContextTypes.DEFAULT_TYPE, uid: int, idx: int, edit: bool = True):
    sess = sessions[uid]
    p = sess["products"][idx]
    pos, total_new = _new_items_progress(sess, idx)
    ctx.user_data["inv_wizard"] = {"idx": idx, "step": "sell"}

    cost = float(p.get("ai_purchase_price") or 0)
    cur_sell = float(p.get("ai_selling_price") or 0)
    kb = []
    if cur_sell > 0:
        kb.append([InlineKeyboardButton(f"✅ Hozirgini saqlash ({_fmt(cur_sell)} so'm)", callback_data="inv_sell:keep")])
    if cost > 0:
        row = []
        for pct in (15, 20, 25, 30):
            s_val = round(cost * (1 + pct / 100), -2)
            row.append(InlineKeyboardButton(f"+{pct}% ({_fmt(s_val)})", callback_data=f"inv_sell:{int(s_val)}"))
        kb.append(row[:2])
        kb.append(row[2:])
    kb.append([
        InlineKeyboardButton("⏭ Sotish narxisiz (0)", callback_data="inv_sell:0"),
        InlineKeyboardButton("🚫 O'tkazib yuborish", callback_data="inv_skip_item"),
    ])
    kb.append([InlineKeyboardButton("❌ Bekor qilish", callback_data="cancel")])

    txt = (
        f"🆕 *Yangi mahsulot ({pos}/{total_new}):* *{_esc(p['ai_name'])}*\n"
        f"📦 Miqdor: *{p['ai_qty']:g} {p['ai_unit']}* | 💰 Kelish: *{_fmt(cost)} so'm*\n"
        f"🏷 Hozirgi sotish narxi: *{_fmt(cur_sell)} so'm*\n\n"
        f"✍️ *Sotish narxini* yozing yoki tugmadan tanlang:"
    )
    if edit:
        await target_msg.edit_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _wizard_ask_barcode(target_msg, ctx: ContextTypes.DEFAULT_TYPE, uid: int, idx: int, edit: bool = True):
    sess = sessions[uid]
    p = sess["products"][idx]
    pos, total_new = _new_items_progress(sess, idx)
    ctx.user_data["inv_wizard"] = {"idx": idx, "step": "barcode"}

    cur_bc = (p.get("ai_barcode") or "").strip()
    kb = []
    if cur_bc:
        kb.append([InlineKeyboardButton(f"✅ Hozirgini saqlash ({cur_bc})", callback_data="inv_bc:keep")])
    kb.append([
        InlineKeyboardButton("⏭ Shtrix-kodsiz", callback_data="inv_bc:skip"),
        InlineKeyboardButton("🚫 Mahsulotni tashlab ketish", callback_data="inv_skip_item"),
    ])
    txt = (
        f"🆕 *Yangi mahsulot ({pos}/{total_new}):* *{_esc(p['ai_name'])}*\n"
        f"🏷 Sotish narxi: *{_fmt(p['ai_selling_price'])} so'm*\n\n"
        f"🔖 *Shtrix-kod rasmini yuboring*, raqamini yozing yoki tugmani bosing:"
    )
    if edit:
        await target_msg.edit_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _wizard_ask_category(target_msg, ctx: ContextTypes.DEFAULT_TYPE, uid: int, idx: int, edit: bool = True):
    sess = sessions[uid]
    p = sess["products"][idx]
    pos, total_new = _new_items_progress(sess, idx)
    ctx.user_data["inv_wizard"] = {"idx": idx, "step": "category"}

    cats = await get_categories()
    kb = []
    if p.get("category_id"):
        kb.append([InlineKeyboardButton(f"✅ Tavsiya: {p.get('category_name','')[:28]}", callback_data="inv_cat:keep")])
    for c in cats[:8]:
        cid = c.get("_id") or c.get("id")
        if cid == p.get("category_id"):
            continue
        kb.append([InlineKeyboardButton(f"📂 {c.get('name','')[:30]}", callback_data=f"inv_cat:{cid}")])
    kb.append([InlineKeyboardButton("⏭ Kategoriyasiz", callback_data="inv_cat:none")])
    txt = (
        f"🆕 *Yangi mahsulot ({pos}/{total_new}):* *{_esc(p['ai_name'])}*\n"
        f"📂 *Kategoriyani tanlang:*"
    )
    if edit:
        await target_msg.edit_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(txt, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _wizard_finish_item(target_msg, ctx: ContextTypes.DEFAULT_TYPE, uid: int, idx: int, edit: bool = True):
    sess = sessions[uid]
    sess["products"][idx]["wizard_done"] = True
    ctx.user_data.pop("inv_wizard", None)
    next_idx = _next_unreviewed_new_idx(sess)
    if next_idx is not None:
        await _wizard_ask_sell(target_msg, ctx, uid, next_idx, edit=edit)
        return
    await _execute_invoice_confirm(target_msg, ctx, uid, edit=edit)

# ═══════════════════════════ CHATBOT & MATN ════════════════════════

async def _render_product_browser(target_msg, ctx: ContextTypes.DEFAULT_TYPE, page: int = 0, edit: bool = True):
    """Filtrlangan mahsulot yoki PLU ro'yxatini tahrirlash tugmalari bilan ko'rsatish."""
    st = ctx.user_data.get("browse_state")
    if not st or not st.get("items"):
        txt = "📭 Mahsulot topilmadi."
        await (target_msg.edit_text(txt) if edit else target_msg.reply_text(txt))
        return

    items = st["items"]
    title = st.get("title", "📦 Mahsulotlar")
    per_page = 8
    total_pages = max(1, (len(items) + per_page - 1) // per_page)
    page = max(0, min(page, total_pages - 1))
    st["page"] = page
    start = page * per_page
    slice_items = items[start : start + per_page]

    wh_names = await get_warehouses_map()
    lines = [f"{title} *({len(items)} ta | {page+1}/{total_pages}-sahifa):*\n"]
    edit_btns = []
    for idx_in_page, it in enumerate(slice_items):
        global_idx = start + idx_in_page
        num = global_idx + 1
        name = it.get("name", "")
        stock = _extract_stock(it)
        unit = _extract_unit_name(it)
        plu = _extract_plu(it)
        plu_s = f" | PLU: `{plu}`" if plu else ""
        bd = _extract_stock_breakdown(it, wh_names)
        bd_s = f" _({bd})_" if bd and "," in bd else ""
        lines.append(f"*{num}.* *{_esc(name)}*\n   📊 {stock:g} {unit}{bd_s}{plu_s}")
        edit_btns.append(InlineKeyboardButton(f"✏️ {num}", callback_data=f"pedit_idx:{global_idx}"))

    lines.append("\n👇 _Tahrirlash uchun mahsulot raqamini bosing:_")
    kb = [edit_btns[i : i + 4] for i in range(0, len(edit_btns), 4)]

    nav = []
    if page > 0:
        nav.append(InlineKeyboardButton("⬅️ Oldingi", callback_data=f"browse_page:{page-1}"))
    if page < total_pages - 1:
        nav.append(InlineKeyboardButton("Keyingi ➡️", callback_data=f"browse_page:{page+1}"))
    if nav:
        kb.append(nav)

    text = "\n".join(lines)
    if len(text) > 3900:
        text = text[:3850] + "..."
    if edit:
        await target_msg.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _show_product_edit_card(target_msg, ctx: ContextTypes.DEFAULT_TYPE, product_id: str, edit: bool = True):
    """Bitta mahsulotning to'liq kartasi va tahrirlash tugmalari."""
    prod = (await _get(f"/product/get-by-id/{product_id}")).get("data") or {}
    if not prod:
        txt = "❌ Mahsulot topilmadi."
        await (target_msg.edit_text(txt) if edit else target_msg.reply_text(txt))
        return

    _update_cached_product(prod)
    browse_items = (ctx.user_data.get("browse_state") or {}).get("items") or []
    for bi, bp in enumerate(browse_items):
        if (bp.get("_id") or bp.get("id")) == product_id:
            browse_items[bi] = prod
            break
    name = prod.get("name", "")
    stock = _extract_stock(prod)
    unit = _extract_unit_name(prod)
    plu = _extract_plu(prod) or "yo'q"
    barcode = prod.get("barcode") or "yo'q"
    wh_names = await get_warehouses_map()
    bd = _extract_stock_breakdown(prod, wh_names)
    cost, sell = await get_product_prices(product_id)

    cat_name = "yo'q"
    if prod.get("category_id"):
        for c in await get_categories():
            if (c.get("_id") or c.get("id")) == prod.get("category_id"):
                cat_name = c.get("name", "")
                break

    ctx.user_data["last_product"] = {
        "id": product_id, "name": name, "stock": stock,
        "unit": unit, "cost": cost, "sell": sell, "plu": plu if plu != "yo'q" else "",
    }
    ctx.user_data["editing_product_id"] = product_id

    bd_line = f"   🏢 Omborlar: _{_esc(bd)}_\n" if bd else ""
    text = (
        f"✏️ *Mahsulotni tahrirlash:*\n\n"
        f"📦 Nomi: *{_esc(name)}*\n"
        f"📊 Umumiy ombor: *{stock:g} {unit}*\n"
        f"{bd_line}"
        f"🔢 PLU: `{plu}`\n"
        f"🔖 Shtrix-kod: `{barcode}`\n"
        f"📂 Kategoriya: _{_esc(cat_name)}_\n"
        f"💰 Kelish: *{_fmt(cost)} so'm* | 🏷 Sotish: *{_fmt(sell)} so'm*"
    )

    kb = [
        [
            InlineKeyboardButton("✏️ Nomini o'zgartirish", callback_data="pedit_act:name"),
            InlineKeyboardButton("🔢 PLU o'zgartirish", callback_data="pedit_act:plu"),
        ],
        [
            InlineKeyboardButton("🔖 Shtrix-kod", callback_data="pedit_act:barcode"),
            InlineKeyboardButton("📂 Kategoriya", callback_data="pedit_act:cat"),
        ],
    ]
    if ctx.user_data.get("browse_state"):
        kb.append([InlineKeyboardButton("⬅️ Ro'yxatga qaytish", callback_data="browse_back")])

    if edit:
        await target_msg.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target_msg.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _reply_stock_check(message, ctx: ContextTypes.DEFAULT_TYPE, query: str, wait_msg=None):
    """Umumiy ombor bo'yicha mahsulot qoldig'i va narxini tekshirish + tahrirlash tugmalari."""
    if wait_msg is None:
        wait_msg = await message.reply_text("🔎 Umumiy ombordan qidirilmoqda...")
    else:
        await wait_msg.edit_text(f"🔎 `{_esc(query)}` bo'yicha ombordan qidirilmoqda...", parse_mode="Markdown")

    items = []
    if query.isdigit():
        one = await find_by_barcode(query)
        if one:
            items = [one]
    if not items:
        items = await search_products(query, limit=12)

    if not items:
        await wait_msg.edit_text(
            f"😕 Umumiy omborda *{_esc(query)}* nomli mahsulot topilmadi.\n\n"
            "Yangi mahsulot qo'shish uchun /add ni bosing.",
            parse_mode="Markdown",
        )
        return

    ctx.user_data["browse_state"] = {
        "title": f"📦 *Qidiruv («{_esc(query)}»)*",
        "items": items,
        "page":  0,
    }

    wh_names, cats_list, sups_list = await asyncio.gather(
        get_warehouses_map(),
        get_categories(),
        get_suppliers(),
    )
    cat_map = {(c.get("_id") or c.get("id")): c.get("name", "") for c in cats_list}
    sup_map = {(s.get("_id") or s.get("id")): s.get("name", "") for s in sups_list}

    lines = [f"📦 *Umumiy ombor qoldig'i («{_esc(query)}»):*\n"]
    top_prod = None
    edit_btns = []
    for i, it in enumerate(items[:8], 1):
        pid   = it.get("_id") or it.get("id")
        name  = it.get("name", "")
        stock = _extract_stock(it)
        unit  = _extract_unit_name(it)
        plu   = _extract_plu(it)
        bd    = _extract_stock_breakdown(it, wh_names)
        cat_name = (it.get("category") or {}).get("name") or cat_map.get(it.get("category_id") or "", "") or "Kategoriyasiz"
        sup_names = [sup_map[sid] for sid in (it.get("supplier_ids") or []) if sid in sup_map]
        if len(sup_names) > 3:
            sup_str = ", ".join(sup_names[:3]) + f" (+{len(sup_names) - 3})"
        elif sup_names:
            sup_str = ", ".join(sup_names)
        else:
            sup_str = "Ko'rsatilmagan"

        cost, sell = await get_product_prices(pid)
        if i == 1:
            top_prod = {"id": pid, "name": name, "stock": stock, "unit": unit, "cost": cost, "sell": sell, "plu": plu}
        plu_val = f"*{plu}*" if plu else "_yo'q_"
        bd_str = f" _({bd})_" if bd and "," in bd else ""
        markup_str = ""
        if cost > 0 and sell > 0:
            diff = sell - cost
            pct = (diff / cost) * 100
            markup_str = f"   📈 Ustama: +{_fmt(diff)} so'm (+{pct:.1f}%)\n"
        lines.append(
            f"{i}. *{_esc(name)}*\n"
            f"   📊 Umumiy qoldiq: *{stock:g} {unit}*{bd_str}\n"
            f"   🔢 PLU: {plu_val}\n"
            f"   💰 Kelish narxi: *{_fmt(cost)} so'm*\n"
            f"   🏷 Sotish narxi: *{_fmt(sell)} so'm*\n"
            f"{markup_str}"
            f"   📂 Kategoriya: *{_esc(cat_name)}*\n"
            f"   🏭 Taminotchi: *{_esc(sup_str)}*\n"
        )
        edit_btns.append(InlineKeyboardButton(f"✏️ {i}", callback_data=f"pedit_idx:{i-1}"))

    if top_prod:
        ctx.user_data["last_product"] = top_prod
        lines.append("💡 _Qo'shish: «shunga 10 ta qosh» | Tahrirlash: raqamni bosing_")

    kb = [edit_btns[j : j + 4] for j in range(0, len(edit_btns), 4)]
    if len(items) > 8:
        kb.append([InlineKeyboardButton(f"📋 Barchasini ko'rish ({len(items)} ta)", callback_data="browse_page:0")])

    await wait_msg.edit_text("\n".join(lines), parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))

async def _reply_plu_check(
    message,
    ctx: ContextTypes.DEFAULT_TYPE,
    query: str = "",
    latest: bool = False,
    count: int = 20,
    plu_min: Optional[int] = None,
    plu_max: Optional[int] = None,
):
    """Mahsulot PLU raqamlarini filtrlash va tahrirlash tugmalari bilan chiqarish."""
    wait_msg = await message.reply_text("🔎 PLU raqamlari yuklanmoqda...")
    items = await find_plu_products(query, limit=(count if latest else 200), latest=latest, plu_min=plu_min, plu_max=plu_max)
    if not items:
        lbl = f"{plu_min}–{plu_max}" if (plu_min is not None or plu_max is not None) else (query or "Mahsulotlar")
        await wait_msg.edit_text(
            f"😕 *{_esc(lbl)}* bo'yicha PLU raqami topilmadi.",
            parse_mode="Markdown",
        )
        return

    first_it = items[0]
    fid = first_it.get("_id") or first_it.get("id")
    cost, sell = await get_product_prices(fid)
    ctx.user_data["last_product"] = {
        "id": fid, "name": first_it.get("name", ""), "stock": _extract_stock(first_it),
        "unit": _extract_unit_name(first_it), "cost": cost, "sell": sell, "plu": _extract_plu(first_it),
    }

    if latest:
        title = f"🆕 *Eng oxirgi qo'shilgan PLU kodlari ({len(items)} ta)*"
    elif plu_min is not None or plu_max is not None:
        title = f"🔢 *PLU oralig'i ({plu_min if plu_min is not None else 0}–{plu_max if plu_max is not None else '∞'})*"
    elif query:
        title = f"🔢 *PLU filtri («{_esc(query)}»)*"
    else:
        title = "🔢 *PLU raqamli mahsulotlar*"
    ctx.user_data["browse_state"] = {
        "title": title,
        "items": items,
        "page":  0,
    }
    await _render_product_browser(wait_msg, ctx, page=0, edit=True)

def _local_chat_fallback(text: str) -> Optional[dict]:
    """Agar AI vaqtincha band bo'lsa oddiy buyruqlarni mahalliy tahlil qilish."""
    low = text.lower().strip()
    if "bosh harf" in low or ("kichik" in low and "mahsulot" in low):
        return {"action": "capitalize_products"}
    if "plu" in low:
        if any(w in low for w in ("oxirgi", "yangi", "so'nggi", "songgi")):
            return {"action": "latest_plu", "count": 20}
        m_rng = re.search(r"(\d+)\s*(?:dan|-|–)\s*(\d+)", low)
        if m_rng:
            return {"action": "check_plu", "min_plu": int(m_rng.group(1)), "max_plu": int(m_rng.group(2))}
        q = re.sub(r"\b(plu|kodi|raqami|raqamlari|raqamlarini|nechchi|nima|qaysi|mahsulot|chiqar|ber|menga)\b", "", low).strip()
        return {"action": "check_plu", "query": q}
    m_add = re.search(r"(.+?)\s+(?:ga\s+)?(\d+(?:[.,]\d+)?)\s*(?:ta|dona|kg)?\s*qo'?sh", low)
    if m_add:
        prefix = m_add.group(1).strip()
        qty = float(m_add.group(2).replace(",", "."))
        q_prod = "" if prefix in ("shunga", "unga", "bunga", "shu") else prefix
        return {"action": "add_stock", "product_query": q_prod, "quantity": qty, "purchase_price": None, "selling_price": None}
    m_chk = re.search(r"(.+?)\s+(?:nechta|qancha|qoldi|bormi|narxi|narx|sotish|kelish|kelgan|tannarx|nechchi|necha)", low)
    if m_chk:
        q = re.sub(r"\b(sotish|kelish|kelgan|tannarx|va|narxi|narx)\b", "", m_chk.group(1)).strip()
        return {"action": "check_stock", "query": q or m_chk.group(1).strip()}
    return None

def _match_supplier_by_query(query: str, suppliers: list[dict]) -> Optional[dict]:
    """Matndagi taminotchi nomini Bito ro'yxatidan topish."""
    q = (query or "").strip().lower()
    if not q:
        return None
    for s in suppliers:
        if q in s.get("name", "").lower():
            return s
    q_words = [w for w in re.split(r"\W+", q) if len(w) >= 3]
    best, best_score = None, 0
    for s in suppliers:
        sname = s.get("name", "").lower()
        score = sum(1 for w in q_words if w in sname)
        if score > best_score:
            best_score, best = score, s
    return best if best_score > 0 else None

async def _handle_chatbot(update: Update, ctx: ContextTypes.DEFAULT_TYPE, text: str):
    """AI Chatbot: savol-javob, qoldiq/PLU tekshirish va tasdiqli qo'shish."""
    history = ctx.user_data.setdefault("chat_history", [])
    last_prod = ctx.user_data.get("last_product")

    try:
        intent = await asyncio.to_thread(ai_chat_intent, text, history, last_prod)
    except Exception as e:
        logger.warning(f"AI chat xato, fallback tekshirilmoqda: {e}")
        intent = _local_chat_fallback(text)
        if not intent:
            await update.message.reply_text("❌ AI vaqtincha band. Qaytadan urinib ko'ring yoki `/stock <nom>` / `/plu <nom>` yozing.", parse_mode="Markdown")
            return

    action = intent.get("action", "reply")
    history.append(f"User: {text}")

    if action == "rename_product":
        p_query = (intent.get("product_query") or "").strip()
        new_name = _to_latin((intent.get("new_name") or "").strip())
        if not new_name or len(new_name) < 3:
            await update.message.reply_text("❌ Yangi nom kamida 3 ta harf bo'lishi kerak.")
            return
        found = await find_by_name(p_query, _to_latin(p_query)) if p_query else (
            await find_by_name(last_prod["name"]) if last_prod else None
        )
        if not found:
            await update.message.reply_text(f"😕 *{_esc(p_query or 'Mahsulot')}* topilmadi.", parse_mode="Markdown")
            return
        pid = found.get("_id") or found.get("id")
        old_name = found.get("name", "")
        ctx.user_data["pending_chat_edit"] = {
            "kind":     "rename_product",
            "id":       pid,
            "old_name": old_name,
            "new_name": new_name,
        }
        kb = InlineKeyboardMarkup([
            [InlineKeyboardButton("✅ Ha, o'zgartirish", callback_data="chat_edit_confirm")],
            [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
        ])
        await update.message.reply_text(
            f"⚠️ *Mahsulot nomini o'zgartirishni tasdiqlang:*\n\n"
            f"📦 Eski nom: *{_esc(old_name)}*\n"
            f"✏️ Yangi nom: *{_esc(new_name)}*",
            parse_mode="Markdown",
            reply_markup=kb,
        )
        history.append(f"Bot: asked confirm rename product {old_name} -> {new_name}")
        return

    if action == "assign_free_plu":
        p_query = (intent.get("product_query") or "").strip()
        lo = int(intent.get("min_plu") or 1)
        hi = int(intent["max_plu"]) if intent.get("max_plu") is not None else (lo + 5000)
        if lo > hi:
            lo, hi = hi, lo

        found = await find_by_name(p_query, _to_latin(p_query)) if p_query else (
            await find_by_name(last_prod["name"]) if last_prod else None
        )
        if not found:
            await update.message.reply_text(f"😕 *{_esc(p_query or 'Mahsulot')}* topilmadi.", parse_mode="Markdown")
            return

        all_prods = await get_all_products_cached()
        used_plus = {int(_extract_plu(p)) for p in all_prods if _extract_plu(p).isdigit()}
        free_plu = next((n for n in range(lo, hi + 1) if n not in used_plus), None)
        if free_plu is None:
            await update.message.reply_text(f"😕 `{lo}–{hi}` oralig'ida bo'sh PLU qolmagan.", parse_mode="Markdown")
            return

        pid = found.get("_id") or found.get("id")
        pname = found.get("name", "")
        old_plu = _extract_plu(found) or "yo'q"
        ctx.user_data["pending_chat_edit"] = {
            "kind":    "update_plu",
            "id":      pid,
            "name":    pname,
            "new_plu": str(free_plu),
        }
        kb = InlineKeyboardMarkup([
            [InlineKeyboardButton(f"✅ Ha, PLU {free_plu} biriktirish", callback_data="chat_edit_confirm")],
            [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
        ])
        await update.message.reply_text(
            f"⚠️ *Bo'sh PLU biriktirishni tasdiqlang:*\n\n"
            f"📦 Mahsulot: *{_esc(pname)}*\n"
            f"🔢 Hozirgi PLU: `{old_plu}`\n"
            f"✨ Topilgan bo'sh PLU (`{lo}–{hi}`): *{free_plu}*",
            parse_mode="Markdown",
            reply_markup=kb,
        )
        history.append(f"Bot: found free PLU {free_plu} for {pname}")
        return

    if action == "update_plu":
        p_query = (intent.get("product_query") or "").strip()
        new_plu = str(intent.get("new_plu") or "").strip()
        if not new_plu:
            await update.message.reply_text("❌ Yangi PLU raqamini yozing.")
            return
        found = await find_by_name(p_query, _to_latin(p_query)) if p_query else (
            await find_by_name(last_prod["name"]) if last_prod else None
        )
        if not found:
            await update.message.reply_text(f"😕 *{_esc(p_query or 'Mahsulot')}* topilmadi.", parse_mode="Markdown")
            return
        pid = found.get("_id") or found.get("id")
        pname = found.get("name", "")
        old_plu = _extract_plu(found) or "yo'q"
        ctx.user_data["pending_chat_edit"] = {
            "kind":    "update_plu",
            "id":      pid,
            "name":    pname,
            "new_plu": new_plu,
        }
        kb = InlineKeyboardMarkup([
            [InlineKeyboardButton("✅ Ha, o'zgartirish", callback_data="chat_edit_confirm")],
            [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
        ])
        await update.message.reply_text(
            f"⚠️ *PLU raqamini o'zgartirishni tasdiqlang:*\n\n"
            f"📦 Mahsulot: *{_esc(pname)}*\n"
            f"🔢 Eski PLU: `{old_plu}`\n"
            f"✏️ Yangi PLU: `{new_plu}`",
            parse_mode="Markdown",
            reply_markup=kb,
        )
        history.append(f"Bot: asked confirm update PLU {pname} -> {new_plu}")
        return

    if action == "rename_supplier":
        s_query = (intent.get("supplier_query") or "").strip()
        new_name = _to_latin((intent.get("new_name") or "").strip())
        if not s_query or not new_name:
            await update.message.reply_text("❌ Eski va yangi taminotchi nomini yozing.")
            return
        all_sups = await get_suppliers()
        matched = _match_supplier_by_query(s_query, all_sups)
        if not matched:
            await update.message.reply_text(f"😕 *{_esc(s_query)}* taminotchisi topilmadi.", parse_mode="Markdown")
            return
        sid = matched.get("_id") or matched.get("id")
        old_name = matched.get("name", "")
        ctx.user_data["pending_chat_edit"] = {
            "kind":     "rename_supplier",
            "id":       sid,
            "old_name": old_name,
            "new_name": new_name,
        }
        kb = InlineKeyboardMarkup([
            [InlineKeyboardButton("✅ Ha, o'zgartirish", callback_data="chat_edit_confirm")],
            [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
        ])
        await update.message.reply_text(
            f"⚠️ *Taminotchi nomini o'zgartirishni tasdiqlang:*\n\n"
            f"🏭 Eski nom: *{_esc(old_name)}*\n"
            f"✏️ Yangi nom: *{_esc(new_name)}*",
            parse_mode="Markdown",
            reply_markup=kb,
        )
        history.append(f"Bot: asked confirm rename supplier {old_name} -> {new_name}")
        return

    if action == "filter_category":
        cq = (intent.get("query") or "").strip()
        if not cq:
            await _send_categories_picker(update.message, page=0, edit=False)
            return
        cats = await get_categories()
        cat = match_category(cq, cats)
        if not cat:
            await update.message.reply_text(f"😕 *{_esc(cq)}* kategoriyasi topilmadi.", parse_mode="Markdown")
            await _send_categories_picker(update.message, page=0, edit=False)
            return
        cid = cat.get("_id") or cat.get("id")
        wait_m = await update.message.reply_text(f"🔎 *{_esc(cat.get('name',''))}* yuklanmoqda...", parse_mode="Markdown")
        items = await get_products_by_category(cid, limit=200)
        ctx.user_data["browse_state"] = {
            "title": f"📂 *{_esc(cat.get('name',''))}*",
            "items": items,
            "page":  0,
        }
        await _render_product_browser(wait_m, ctx, page=0, edit=True)
        return

    if action == "filter_supplier":
        sq = (intent.get("query") or "").strip()
        if not sq:
            await _send_suppliers_picker(update.message, page=0, edit=False)
            return
        all_sups = await get_suppliers()
        matched = _match_supplier_by_query(sq, all_sups)
        if not matched:
            await update.message.reply_text(f"😕 *{_esc(sq)}* taminotchisi topilmadi.", parse_mode="Markdown")
            await _send_suppliers_picker(update.message, page=0, edit=False)
            return
        sid = matched.get("_id") or matched.get("id")
        sname = matched.get("name", "")
        wait_m = await update.message.reply_text(f"🔎 *{_esc(sname)}* mahsulotlari qidirilmoqda...", parse_mode="Markdown")
        items = await get_products_by_supplier(sid, limit=200)
        ctx.user_data["browse_state"] = {
            "title": f"🏭 *{_esc(sname)}*",
            "items": items,
            "page":  0,
        }
        await _render_product_browser(wait_m, ctx, page=0, edit=True)
        return

    if action == "create_supplier":
        sname = (intent.get("name") or "").strip()
        phone = (intent.get("phone") or "").strip()
        await _ask_create_supplier(update.message, ctx, sname, phone)
        history.append(f"Bot: asked confirm create supplier {sname}")
        return

    if action == "create_category":
        cname = (intent.get("name") or "").strip()
        await _ask_create_category(update.message, ctx, cname)
        history.append(f"Bot: asked confirm create category {cname}")
        return

    if action == "capitalize_products":
        cat_q = (intent.get("category_query") or "").strip()
        sup_q = (intent.get("supplier_query") or "").strip()
        await _ask_capitalize_products(update.message, ctx, category_query=cat_q, supplier_query=sup_q)
        history.append(f"Bot: asked confirm capitalize products (cat={cat_q}, sup={sup_q})")
        return

    if action == "latest_plu":
        try:
            cnt = max(5, min(50, int(intent.get("count") or 20)))
        except Exception:
            cnt = 20
        await _reply_plu_check(update.message, ctx, latest=True, count=cnt)
        history.append(f"Bot: showed latest {cnt} PLUs")
        return

    if action == "move_category":
        p_query = (intent.get("product_query") or "").strip()
        cat_query = (intent.get("category_name") or "").strip()
        if not cat_query:
            await update.message.reply_text("❌ Qaysi kategoriyaga ko'chirish kerakligini yozing.")
            return

        matches = []
        if p_query:
            matches = await search_products(p_query, limit=15)
        elif last_prod:
            found = await find_by_name(last_prod["name"])
            if found:
                matches = [found]

        if not matches:
            await update.message.reply_text(
                f"😕 *{_esc(p_query or 'Mahsulot')}* topilmadi.",
                parse_mode="Markdown",
            )
            return

        # Agar aniq nom mos kelsa, faqat o'shani olish
        if p_query and len(matches) > 1:
            pqn = _norm_search(p_query)
            exact = [m for m in matches if _norm_search(m.get("name", "")) == pqn]
            if exact:
                matches = [exact[0]]

        cats = await get_categories()
        cat = match_category(cat_query, cats)
        target_cat_name = cat.get("name", "") if cat else _to_latin(cat_query)
        target_cat_id = (cat.get("_id") or cat.get("id")) if cat else ""

        items_payload = [
            {"id": m.get("_id") or m.get("id"), "name": m.get("name", "")}
            for m in matches
            if (m.get("_id") or m.get("id"))
        ]
        ctx.user_data["pending_chat_edit"] = {
            "kind":            "move_category",
            "items":           items_payload,
            "category_id":     target_cat_id,
            "category_name":   target_cat_name,
            "create_category": cat is None,
        }

        cat_note = (
            f"📂 Kategoriya: *{_esc(target_cat_name)}*"
            if cat else
            f"📂 Yangi kategoriya yaratiladi: *{_esc(target_cat_name)}*"
        )
        if len(items_payload) == 1:
            kb = InlineKeyboardMarkup([
                [InlineKeyboardButton("✅ Ha, o'tkazish", callback_data="chat_edit_confirm")],
                [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
            ])
            await update.message.reply_text(
                f"⚠️ *Kategoriyaga o'tkazishni tasdiqlang:*\n\n"
                f"📦 Mahsulot: *{_esc(items_payload[0]['name'])}*\n"
                f"{cat_note}",
                parse_mode="Markdown",
                reply_markup=kb,
            )
        else:
            preview = "\n".join(f"  {i}. {_esc(it['name'])}" for i, it in enumerate(items_payload[:8], 1))
            more = f"\n  ... va yana {len(items_payload) - 8} ta" if len(items_payload) > 8 else ""
            kb = InlineKeyboardMarkup([
                [InlineKeyboardButton(f"✅ Barchasini o'tkazish ({len(items_payload)} ta)", callback_data="chat_edit_confirm")],
                [InlineKeyboardButton(f"1️⃣ Faqat 1-chisini ({items_payload[0]['name'][:22]})", callback_data="chat_edit_confirm_first")],
                [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_edit_cancel")],
            ])
            await update.message.reply_text(
                f"⚠️ *Kategoriyaga o'tkazishni tasdiqlang:*\n\n"
                f"📦 Topilgan mahsulotlar ({len(items_payload)} ta):\n{preview}{more}\n\n"
                f"{cat_note}",
                parse_mode="Markdown",
                reply_markup=kb,
            )
        history.append(f"Bot: asked confirm move {len(items_payload)} item(s) -> {target_cat_name}")
        return

    if action == "check_plu":
        query = (intent.get("query") or "").strip()
        min_plu = int(intent["min_plu"]) if intent.get("min_plu") is not None else None
        max_plu = int(intent["max_plu"]) if intent.get("max_plu") is not None else None
        await _reply_plu_check(update.message, ctx, query, plu_min=min_plu, plu_max=max_plu)
        history.append(f"Bot: checked PLU for {query or f'{min_plu}-{max_plu}'}")
        return

    if action == "check_stock":
        query = intent.get("query", "").strip() or text
        await _reply_stock_check(update.message, ctx, query)
        history.append(f"Bot: checked stock for {query}")
        return

    if action == "add_stock":
        p_query = (intent.get("product_query") or "").strip()
        qty = float(intent.get("quantity") or 0)
        if qty <= 0:
            await update.message.reply_text("❌ Nechta qo'shish kerakligini aniq yozing (masalan: `10`).", parse_mode="Markdown")
            return

        # Mahsulotni topish
        target = None
        if p_query:
            found = await find_by_name(p_query, _to_latin(p_query))
            if found:
                pid = found.get("_id") or found.get("id")
                cost, sell = await get_product_prices(pid)
                target = {
                    "id":    pid,
                    "name":  found.get("name", p_query),
                    "stock": _extract_stock(found),
                    "unit":  _extract_unit_name(found),
                    "cost":  cost,
                    "sell":  sell,
                }
                ctx.user_data["last_product"] = target
        elif last_prod:
            # Yangilangan qoldiqni olish
            found = await find_by_name(last_prod["name"])
            if found:
                pid = found.get("_id") or found.get("id")
                cost, sell = await get_product_prices(pid)
                target = {
                    "id":    pid,
                    "name":  found.get("name", last_prod["name"]),
                    "stock": _extract_stock(found),
                    "unit":  _extract_unit_name(found),
                    "cost":  cost,
                    "sell":  sell,
                }
            else:
                target = last_prod

        if not target:
            await update.message.reply_text(
                f"😕 *{_esc(p_query or 'Mahsulot')}* omborda topilmadi.\n"
                "Yangi mahsulot qo'shish uchun /add bosing.",
                parse_mode="Markdown",
            )
            return

        cost_val = float(intent.get("purchase_price") or target.get("cost") or 0)
        sell_val = float(intent.get("selling_price") or target.get("sell") or 0)
        new_stock = target["stock"] + qty

        sup_query = (intent.get("supplier_query") or "").strip()
        matched_sup = None
        if sup_query:
            all_sups = await get_suppliers()
            matched_sup = _match_supplier_by_query(sup_query, all_sups)

        pending_data = {
            "product_id": target["id"],
            "name":       target["name"],
            "unit":       target["unit"],
            "old_stock":  target["stock"],
            "quantity":   qty,
            "cost":       cost_val,
            "sell":       sell_val,
        }

        if matched_sup:
            sid = matched_sup.get("_id") or matched_sup.get("id")
            sname = matched_sup.get("name", "")
            pending_data["supplier_id"] = sid
            pending_data["supplier_name"] = sname
            ctx.user_data["pending_chat_add"] = pending_data

            kb = [
                [InlineKeyboardButton(f"✅ Ha, tasdiqlayman (+{qty:g} {target['unit']})", callback_data="chat_add_confirm")],
                [InlineKeyboardButton("🏭 Boshqa taminotchi tanlash", callback_data="chat_add_pick_sup")],
                [InlineKeyboardButton("❌ Bekor qilish", callback_data="chat_add_cancel")],
            ]
            await update.message.reply_text(
                f"⚠️ *Omborga qo'shishni tasdiqlang:*\n\n"
                f"📦 Mahsulot: *{_esc(target['name'])}*\n"
                f"🏭 Taminotchi: *{_esc(sname)}*\n"
                f"📊 Hozir omborda: {target['stock']:g} {target['unit']}\n"
                f"➕ Qo'shiladi: *+{qty:g} {target['unit']}*\n"
                f"📈 Yangi qoldiq: *{new_stock:g} {target['unit']}*\n"
                f"💰 Kelgan narx: {_fmt(cost_val)} so'm\n"
                f"🏷 Sotish narxi: {_fmt(sell_val)} so'm\n"
                f"🧾 Jami summa: *{_fmt(qty * cost_val)} so'm*",
                parse_mode="Markdown",
                reply_markup=InlineKeyboardMarkup(kb),
            )
            history.append(f"Bot: asked confirmation to add {qty} to {target['name']} from {sname}")
            return

        ctx.user_data["pending_chat_add"] = pending_data
        header = (
            f"⚠️ *Omborga qo'shishni tasdiqlang:*\n\n"
            f"📦 Mahsulot: *{_esc(target['name'])}*\n"
            f"📊 Hozir omborda: {target['stock']:g} {target['unit']}\n"
            f"➕ Qo'shiladi: *+{qty:g} {target['unit']}*\n"
            f"📈 Yangi qoldiq: *{new_stock:g} {target['unit']}*\n"
            f"💰 Kelgan narx: {_fmt(cost_val)} so'm\n"
            f"🏷 Sotish narxi: {_fmt(sell_val)} so'm\n"
            f"🧾 Jami summa: *{_fmt(qty * cost_val)} so'm*"
        )
        await _send_numbered_suppliers(
            update.message, ctx, header, [target["name"]], mode="chat_add", edit_first=False
        )
        history.append(f"Bot: asked supplier number to add {qty} to {target['name']}")
        return

    reply_txt = intent.get("text") or "Tushundim. Ombordan so'rash uchun masalan «non nechta bor» deb yozing."
    history.append(f"Bot: {reply_txt}")
    await update.message.reply_text(reply_txt)

async def on_text(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    uid = update.effective_user.id
    text = update.message.text.strip()

    # Mahsulot kartasidan tahrirlash kutilmoqdami?
    pedit = ctx.user_data.get("waiting_product_edit")
    if pedit:
        pid = pedit["pid"]
        field = pedit["field"]
        ctx.user_data.pop("waiting_product_edit", None)
        wait_m = await update.message.reply_text("⏳ Bito.uz da yangilanmoqda...")
        try:
            if field == "name":
                if len(_to_latin(text)) < 3:
                    await wait_m.edit_text("❌ Nom kamida 3 ta harf bo'lishi kerak.")
                    return
                await update_product(pid, new_name=text)
            elif field == "plu":
                _, plu_saved, _ = await update_product(pid, new_plu=text)
                if not plu_saved:
                    await wait_m.edit_text(
                        "⚠️ Bito Integration API v2 mavjud mahsulot PLU maydonini yangilashga ruxsat bermadi — PLU ni Bito.uz saytidan kiriting."
                    )
                    return
            elif field == "barcode":
                await update_product(pid, new_barcode=text)
            await _show_product_edit_card(wait_m, ctx, pid, edit=True)
        except Exception as e:
            await wait_m.edit_text(f"❌ Xato yuz berdi:\n{e}")
        return

    # Taminotchi raqami yoki nomi kiritilmoqdami?
    sup_wait = ctx.user_data.get("waiting_supplier_choice")
    if sup_wait:
        sup_list = sup_wait.get("list", [])
        all_pool = sup_wait.get("all") or sup_list
        mode = sup_wait.get("mode", "session")
        chosen = None

        if text.isdigit():
            idx = int(text)
            if 1 <= idx <= len(sup_list):
                chosen = sup_list[idx - 1]
            else:
                await update.message.reply_text(f"❌ 1 dan {len(sup_list)} gacha raqam kiriting:")
                return
        else:
            q_low = text.lower()
            matches = [s for s in all_pool if q_low in s.get("name", "").lower()]
            if len(matches) == 1:
                chosen = matches[0]
            elif len(matches) > 1:
                sup_wait["list"] = matches
                mlines = ["🔎 *Bir nechta mos taminotchi topildi, raqamini yozing:*\n"]
                for i, s in enumerate(matches[:20], 1):
                    mlines.append(f"{i}. {_esc(s.get('name', ''))}")
                cancel_cb = "chat_add_cancel" if mode == "chat_add" else "cancel"
                await update.message.reply_text(
                    "\n".join(mlines),
                    parse_mode="Markdown",
                    reply_markup=InlineKeyboardMarkup([[InlineKeyboardButton("❌ Bekor qilish", callback_data=cancel_cb)]]),
                )
                return
            else:
                await update.message.reply_text(
                    f"❌ «{_esc(text)}» bo'yicha taminotchi topilmadi. Ro'yxatdagi raqamni yozing (1–{len(sup_list)}):",
                    parse_mode="Markdown",
                )
                return

        sid = chosen.get("_id") or chosen.get("id")
        sname = chosen.get("name", "")
        ctx.user_data.pop("waiting_supplier_choice", None)
        ctx.user_data["last_supplier"] = {"id": sid, "name": sname}

        if mode == "chat_add":
            pending = ctx.user_data.pop("pending_chat_add", None)
            if not pending:
                await update.message.reply_text("❌ Tasdiqlash muddati tugagan. Qaytadan so'rang.")
                return
            wait_m = await update.message.reply_text(f"⏳ *{_esc(sname)}* orqali omborga qo'shilmoqda...", parse_mode="Markdown")
            try:
                res = await create_purchase(
                    items=[{
                        "product_id":    pending["product_id"],
                        "amount":        pending["quantity"],
                        "cost":          pending["cost"],
                        "selling_price": pending["sell"],
                    }],
                    supplier_id=sid,
                    note="0709 mbt",
                )
                new_total = pending["old_stock"] + pending["quantity"]
                if ctx.user_data.get("last_product", {}).get("id") == pending["product_id"]:
                    ctx.user_data["last_product"]["stock"] = new_total
                rid = res.get("_id") or res.get("id", "OK")
                await wait_m.edit_text(
                    f"✅ *Omborga muvaffaqiyatli qo'shildi!*\n\n"
                    f"📦 Mahsulot: *{_esc(pending['name'])}*\n"
                    f"🏭 Taminotchi: *{_esc(sname)}*\n"
                    f"➕ Qo'shildi: +{pending['quantity']:g} {pending['unit']}\n"
                    f"📊 Yangi qoldiq: *{new_total:g} {pending['unit']}*\n"
                    f"🆔 Hujjat ID: `{rid}`",
                    parse_mode="Markdown",
                )
            except Exception as e:
                await wait_m.edit_text(f"❌ Xato yuz berdi:\n{e}")
            return

        # mode == "session" (faktura yoki /add)
        sess = sessions.get(uid)
        if not sess:
            await update.message.reply_text("❌ Sessiya topilmadi.")
            return
        sess["supplier_id"] = sid
        sess["supplier_name"] = sname
        await _show_products(update.message, uid, is_edit=False)
        return

    # Fakturadagi yangi mahsulot uchun sotish narxi / shtrix-kod kutilyaptimi?
    if ctx.user_data.get("inv_wizard"):
        if uid not in sessions:
            ctx.user_data.pop("inv_wizard", None)
            return
        wiz = ctx.user_data["inv_wizard"]
        idx, step = wiz["idx"], wiz["step"]
        sess = sessions[uid]
        if step == "sell":
            try:
                val = float(text.replace(" ", "").replace(",", ""))
                if val < 0:
                    raise ValueError
                sess["products"][idx]["ai_selling_price"] = val
                await _wizard_ask_barcode(update.message, ctx, uid, idx, edit=False)
            except ValueError:
                await update.message.reply_text("❌ Noto'g'ri narx. Raqam yozing (masalan: `18000`):", parse_mode="Markdown")
            return
        if step == "barcode":
            sess["products"][idx]["ai_barcode"] = text.strip()
            await _wizard_ask_category(update.message, ctx, uid, idx, edit=False)
            return

    # Chegirma kiritish kutilyaptimi?
    if ctx.user_data.get("waiting_discount"):
        if uid not in sessions:
            ctx.user_data.pop("waiting_discount", None)
            return
        sess = sessions[uid]
        total = sess.get("total_sum", 0)
        try:
            if text.endswith("%"):
                discount = total * float(text[:-1]) / 100
            else:
                discount = float(text.replace(" ", "").replace(",", ""))
            sess["discount"] = discount
            ctx.user_data.pop("waiting_discount", None)
            keyboard = [[InlineKeyboardButton("📋 Ro'yxatni ko'rish", callback_data="show_products")]]
            await update.message.reply_text(
                f"✅ Chegirma qo'shildi: *{_fmt(discount)} so'm*\n"
                f"To'lov: *{_fmt(total - discount)} so'm*",
                parse_mode="Markdown",
                reply_markup=InlineKeyboardMarkup(keyboard),
            )
        except ValueError:
            await update.message.reply_text(
                "❌ Noto'g'ri format. Masalan: `50000` yoki `10%`",
                parse_mode="Markdown",
            )
        return

    # Aks holda — AI Chatbot
    await _handle_chatbot(update, ctx, text)

async def on_show_products_btn(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update): return
    q = update.callback_query
    uid = q.from_user.id
    await q.answer()
    ctx.user_data.pop("waiting_discount", None)
    if uid in sessions:
        await _show_products(q.message, uid, is_edit=True)

# ═══════════════════════ QO'LDA KIRITISH (/add) ════════════════════

(
    ADD_NAME,
    ADD_MATCH_CHOICE,
    ADD_UNIT,
    ADD_BARCODE,
    ADD_PLU,
    ADD_CATEGORY,
    ADD_QTY,
    ADD_PURCHASE_PRICE,
    ADD_SELLING_PRICE,
    ADD_MORE,
) = range(10)

def _nav_row(back_step: Optional[str] = None) -> list[InlineKeyboardButton]:
    row = []
    if back_step:
        row.append(InlineKeyboardButton("⬅️ Orqaga", callback_data=f"add_back:{back_step}"))
    row.append(InlineKeyboardButton("❌ Bekor qilish", callback_data="add_cancel_btn"))
    return row

async def _prompt_add_name(target, edit: bool = False):
    text = (
        "✍️ *Qo'lda taminot kiritish*\n\n"
        "1️⃣ *Mahsulot nomini* yoki *shtrix-kodini* yozing:\n"
        "_(Ruscha yozsangiz ham lotinchaga o'giriladi)_"
    )
    kb = InlineKeyboardMarkup([_nav_row(None)])
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=kb)
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=kb)
    return ADD_NAME

async def _prompt_add_barcode(target, unit_key: str, edit: bool = False):
    kb = [
        [InlineKeyboardButton("⏭ Yo'q / O'tkazish", callback_data="skip_barcode")],
        _nav_row("unit"),
    ]
    text = f"📐 O'lchov: *{unit_key}*\n\n🔖 *Shtrix-kodni* yozing (yoki skanerlang):"
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_BARCODE

async def _prompt_add_plu(target, edit: bool = False):
    kb = [
        [InlineKeyboardButton("⏭ O'tkazish", callback_data="skip_plu")],
        _nav_row("barcode"),
    ]
    text = "🔢 *PLU kodini* yozing (tarozi uchun):"
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_PLU

async def _prompt_add_qty(target, draft: dict, edit: bool = False):
    back_step = "category" if draft.get("is_new", True) else "name"
    kb = InlineKeyboardMarkup([_nav_row(back_step)])
    prefix = (
        f"✅ Tanlandi: *{_esc(draft['bito_name'])}* (Omborda: {draft.get('bito_stock', 0):g} {draft.get('bito_unit', 'dona')})\n\n"
        if not draft.get("is_new", True) and draft.get("bito_name") else ""
    )
    text = f"{prefix}🔢 *Miqdorini* yozing (masalan: `50` yoki `12.5`):"
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=kb)
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=kb)
    return ADD_QTY

async def _prompt_add_purchase_price(target, edit: bool = False):
    kb = InlineKeyboardMarkup([_nav_row("qty")])
    text = "💰 *Kelgan narxini* (tannarx, 1 dona/kg uchun so'mda) yozing:"
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=kb)
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=kb)
    return ADD_PURCHASE_PRICE

async def _prompt_add_selling_price(target, purchase_price: float, edit: bool = False):
    auto_sell = round(purchase_price * 1.25)
    kb = [
        [InlineKeyboardButton(f"🏷 +25% avtomatik ({_fmt(auto_sell)} so'm)", callback_data=f"sell:{auto_sell}")],
        _nav_row("purchase_price"),
    ]
    text = "🏷 *Sotish narxini* yozing (so'mda):"
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_SELLING_PRICE

async def add_start(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await _allowed(update):
        return ConversationHandler.END
    msg_target = update.callback_query.message if update.callback_query else update.message
    if update.callback_query:
        await update.callback_query.answer()

    if not all([ORG_ID, WAREHOUSE_ID, CURRENCY_ID, RESPONSIBLE_ID]):
        await msg_target.reply_text(
            "⚠️ Avval `/setup` buyrug'ini yozing va IDlarni `.env` ga kiriting.",
            parse_mode="Markdown",
        )
        return ConversationHandler.END

    uid = update.effective_user.id
    ctx.user_data.pop("waiting_supplier_choice", None)
    ctx.user_data.pop("waiting_discount", None)
    ctx.user_data.pop("waiting_product_edit", None)
    sessions[uid] = {
        "products":      [],
        "supplier_id":   "",
        "supplier_name": "",
        "discount":      0.0,
        "step":          "manual",
        "inv_number":    "Qo'lda",
        "supplier_hint": "",
        "total_sum":     0.0,
    }
    ctx.user_data["draft_item"] = {}
    return await _prompt_add_name(msg_target, edit=False)

async def add_name(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    raw_query = update.message.text.strip()
    if not raw_query:
        await update.message.reply_text("Iltimos, mahsulot nomini yozing:")
        return ADD_NAME

    latin_query = _to_latin(raw_query)
    msg = await update.message.reply_text("🔎 Bito.uz da qidirilmoqda...")
    found = None
    if raw_query.isdigit() and len(raw_query) >= 4:
        found = await find_by_barcode(raw_query)
    if not found:
        found = await find_by_name(latin_query, raw_query)

    ctx.user_data["draft_item"] = {
        "ai_name":    latin_query,
        "ai_barcode": raw_query if raw_query.isdigit() else "",
    }

    if found:
        ctx.user_data["found_product"] = found
        stock = _extract_stock(found)
        unit  = _extract_unit_name(found)
        kb = [
            [InlineKeyboardButton(f"✅ Ha: {found.get('name','')[:30]}", callback_data="add_use_found")],
            [InlineKeyboardButton("🆕 Yo'q, yangi mahsulot yaratish", callback_data="add_create_new")],
            _nav_row("name"),
        ]
        await msg.edit_text(
            f"✅ Bito.uz da topildi:\n📦 *{_esc(found.get('name',''))}*\n"
            f"📊 Omborda: *{stock:g} {unit}*\n"
            f"🔖 Shtrix: `{found.get('barcode') or 'yoq'}`\n\n"
            "Shu mahsulotni tanlaysizmi?",
            parse_mode="Markdown",
            reply_markup=InlineKeyboardMarkup(kb),
        )
        return ADD_MATCH_CHOICE

    await msg.edit_text(f"🆕 Yangi mahsulot (*{_esc(latin_query)}*) sifatida kiritamiz.", parse_mode="Markdown")
    return await _ask_add_unit(update.message, ctx)

async def add_match_choice(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    if q.data == "add_use_found":
        found = ctx.user_data.get("found_product", {})
        draft = ctx.user_data["draft_item"]
        draft["bito_id"]           = found.get("_id") or found.get("id")
        draft["bito_name"]         = found.get("name", draft["ai_name"])
        draft["bito_stock"]        = _extract_stock(found)
        draft["bito_unit"]         = _extract_unit_name(found)
        draft["bito_supplier_ids"] = found.get("supplier_ids", [])
        draft["ai_name"]           = draft["bito_name"]
        draft["ai_barcode"]        = found.get("barcode", "")
        draft["ai_unit"]           = draft["bito_unit"]
        draft["is_new"]            = False
        draft["unit_id"]           = (found.get("measure") or {}).get("_id") or found.get("measure_id")
        return await _prompt_add_qty(q.message, draft, edit=True)

    return await _ask_add_unit(q.message, ctx, edit=True)

async def _ask_add_unit(message, ctx: ContextTypes.DEFAULT_TYPE, edit=False):
    kb = [
        [
            InlineKeyboardButton("📦 Dona", callback_data="unit:dona"),
            InlineKeyboardButton("⚖️ Kg", callback_data="unit:kg"),
            InlineKeyboardButton("🧴 Litr", callback_data="unit:litr"),
        ],
        _nav_row("name"),
    ]
    text = "📐 *O'lchov birligini tanlang:*"
    if edit:
        await message.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await message.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_UNIT

async def add_unit(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    unit_key = q.data.split(":")[1]
    units_list = await get_units()
    umap = _unit_map(units_list)
    dona_id = umap.get("dona") or umap.get("шт") or ((units_list[0].get("_id") or units_list[0].get("id")) if units_list else None)

    draft = ctx.user_data["draft_item"]
    draft["ai_unit"]      = unit_key
    draft["ai_is_weight"] = (unit_key == "kg")
    draft["unit_id"]      = umap.get(unit_key) or (umap.get("кг") if unit_key == "kg" else dona_id)
    draft["is_new"]       = True

    return await _prompt_add_barcode(q.message, unit_key, edit=True)

async def add_barcode(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    draft = ctx.user_data["draft_item"]
    if update.callback_query:
        await update.callback_query.answer()
        draft["ai_barcode"] = ""
        target = update.callback_query.message
        edit = True
    else:
        draft["ai_barcode"] = update.message.text.strip()
        target = update.message
        edit = False

    if draft.get("ai_is_weight"):
        return await _prompt_add_plu(target, edit=edit)

    return await _ask_add_category(target, ctx, edit=edit)

async def add_plu(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    draft = ctx.user_data["draft_item"]
    if update.callback_query:
        await update.callback_query.answer()
        draft["ai_plu"] = ""
        return await _ask_add_category(update.callback_query.message, ctx, edit=True)
    draft["ai_plu"] = update.message.text.strip()
    return await _ask_add_category(update.message, ctx, edit=False)

async def _ask_add_category(message, ctx: ContextTypes.DEFAULT_TYPE, edit=False):
    cats = await get_categories()
    draft = ctx.user_data.get("draft_item", {})
    kb = []
    for c in cats[:10]:
        cid = c.get("_id") or c.get("id")
        cname = c.get("name", "")[:28]
        kb.append([InlineKeyboardButton(f"📂 {cname}", callback_data=f"cat:{cid}:{cname[:20]}")])
    kb.append([InlineKeyboardButton("⏭ Kategoriyasiz", callback_data="cat:none:none")])
    kb.append(_nav_row("plu" if draft.get("ai_is_weight") else "barcode"))
    text = "📂 *Kategoriyani tanlang:*"
    if edit:
        await message.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await message.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_CATEGORY

async def add_category(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    _, cid, cname = q.data.split(":", 2)
    draft = ctx.user_data["draft_item"]
    if cid != "none":
        draft["category_id"]   = cid
        draft["category_name"] = cname
    else:
        draft["category_id"]   = None
        draft["category_name"] = ""
    return await _prompt_add_qty(q.message, draft, edit=True)

async def add_qty(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    try:
        qty = float(update.message.text.strip().replace(",", ".").replace(" ", ""))
        if qty <= 0:
            raise ValueError
    except ValueError:
        await update.message.reply_text(
            "❌ Iltimos, musbat son kiriting (masalan: `10` yoki `2.5`):",
            parse_mode="Markdown",
            reply_markup=InlineKeyboardMarkup([_nav_row("category" if ctx.user_data.get("draft_item", {}).get("is_new", True) else "name")]),
        )
        return ADD_QTY

    ctx.user_data["draft_item"]["ai_qty"] = qty
    return await _prompt_add_purchase_price(update.message, edit=False)

async def add_purchase_price(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    try:
        price = float(update.message.text.strip().replace(",", "").replace(" ", ""))
        if price < 0:
            raise ValueError
    except ValueError:
        await update.message.reply_text(
            "❌ Noto'g'ri narx. Raqam yozing (masalan: `15000`):",
            parse_mode="Markdown",
            reply_markup=InlineKeyboardMarkup([_nav_row("qty")]),
        )
        return ADD_PURCHASE_PRICE

    ctx.user_data["draft_item"]["ai_purchase_price"] = price
    return await _prompt_add_selling_price(update.message, price, edit=False)

async def add_selling_price(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    draft = ctx.user_data["draft_item"]

    if update.callback_query:
        await update.callback_query.answer()
        sell_price = float(update.callback_query.data.split(":")[1])
        target = update.callback_query.message
        edit = True
    else:
        try:
            sell_price = float(update.message.text.strip().replace(",", "").replace(" ", ""))
            if sell_price < 0:
                raise ValueError
        except ValueError:
            await update.message.reply_text(
                "❌ Noto'g'ri narx. Raqam yozing:",
                reply_markup=InlineKeyboardMarkup([_nav_row("purchase_price")]),
            )
            return ADD_SELLING_PRICE
        target = update.message
        edit = False

    draft["ai_selling_price"] = sell_price
    draft["ai_total"] = draft["ai_qty"] * draft["ai_purchase_price"]
    draft.setdefault("ai_plu", "")
    draft.setdefault("ai_is_weight", False)
    draft.setdefault("category_id", None)
    draft.setdefault("category_name", "")

    sess = sessions.setdefault(uid, {
        "products": [], "supplier_id": "", "supplier_name": "",
        "discount": 0.0, "step": "manual", "inv_number": "Qo'lda",
        "supplier_hint": "", "total_sum": 0.0,
    })
    sess["products"].append(draft)
    sess["total_sum"] = sum(p["ai_total"] for p in sess["products"])
    ctx.user_data["draft_item"] = {}

    kb = [
        [InlineKeyboardButton("➕ Yana mahsulot qo'shish", callback_data="add_more_yes")],
        [InlineKeyboardButton("✅ Tugatish va Taminotchini tanlash", callback_data="add_more_done")],
        _nav_row("selling_price"),
    ]
    text = (
        f"✅ Qo'shildi: *{_esc(draft['ai_name'])}*\n"
        f"📦 {draft['ai_qty']:g} {draft['ai_unit']} × {_fmt(draft['ai_purchase_price'])} = *{_fmt(draft['ai_total'])} so'm*\n\n"
        f"📋 Jami ro'yxatda: *{len(sess['products'])} ta* mahsulot (*{_fmt(sess['total_sum'])} so'm*)"
    )
    if edit:
        await target.edit_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    else:
        await target.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(kb))
    return ADD_MORE

async def add_more(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    uid = q.from_user.id
    await q.answer()

    if q.data == "add_more_yes":
        ctx.user_data["draft_item"] = {}
        return await _prompt_add_name(q.message, edit=True)

    if q.data == "add_more_cancel":
        sessions.pop(uid, None)
        ctx.user_data.pop("draft_item", None)
        await q.edit_message_text("❌ Bekor qilindi.")
        return ConversationHandler.END

    if q.data == "add_more_done":
        await _ask_supplier(ctx, q.message, uid, "")
        return ConversationHandler.END

async def add_back(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    """Qo'lda kiritish bosqichlarida orqaga qaytish."""
    q = update.callback_query
    uid = q.from_user.id
    await q.answer()
    target_step = q.data.split(":", 1)[1]
    draft = ctx.user_data.get("draft_item", {})

    if target_step == "name":
        return await _prompt_add_name(q.message, edit=True)
    if target_step == "unit":
        return await _ask_add_unit(q.message, ctx, edit=True)
    if target_step == "barcode":
        return await _prompt_add_barcode(q.message, draft.get("ai_unit", "dona"), edit=True)
    if target_step == "plu":
        return await _prompt_add_plu(q.message, edit=True)
    if target_step == "category":
        return await _ask_add_category(q.message, ctx, edit=True)
    if target_step == "qty":
        return await _prompt_add_qty(q.message, draft, edit=True)
    if target_step == "purchase_price":
        return await _prompt_add_purchase_price(q.message, edit=True)
    if target_step == "selling_price":
        sess = sessions.get(uid)
        if sess and sess.get("products"):
            last_item = sess["products"].pop()
            sess["total_sum"] = sum(p["ai_total"] for p in sess["products"])
            ctx.user_data["draft_item"] = last_item
            draft = last_item
        return await _prompt_add_selling_price(q.message, float(draft.get("ai_purchase_price", 0)), edit=True)
    return ADD_NAME

async def add_cancel_btn(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    uid = q.from_user.id
    await q.answer()
    sessions.pop(uid, None)
    ctx.user_data.pop("draft_item", None)
    await q.edit_message_text("❌ Qo'lda kiritish bekor qilindi.")
    return ConversationHandler.END

async def add_cancel(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    sessions.pop(uid, None)
    ctx.user_data.pop("draft_item", None)
    await update.message.reply_text("❌ Qo'lda kiritish bekor qilindi.")
    return ConversationHandler.END

# ═══════════════════════════ MAIN & MENU ═══════════════════════════

async def post_init(app: Application):
    """Telegramning '/' menyusiga buyruqlarni qo'shish."""
    commands = [
        BotCommand("start",      "Bosh sahifa"),
        BotCommand("menu",       "Tezkor tugmalar menyusi"),
        BotCommand("add",        "Qo'lda mahsulot va taminot qo'shish"),
        BotCommand("stock",      "Umumiy ombor qoldig'i va narxi"),
        BotCommand("price",      "Kelish va sotish narxini ko'rish"),
        BotCommand("plu",        "PLU raqamlarini filtrlash va tahrirlash"),
        BotCommand("categories",  "Kategoriya bo'yicha filtrlash"),
        BotCommand("suppliers",   "Taminotchi bo'yicha filtrlash"),
        BotCommand("newsupplier", "Yangi taminotchi yaratish"),
        BotCommand("newcategory", "Yangi kategoriya yaratish"),
        BotCommand("fixcase",     "Mahsulotlar bosh harfini katta qilish"),
        BotCommand("status",      "Bito.uz ulanish holati"),
        BotCommand("setup",      "Tashkilot va ombor IDlari"),
        BotCommand("help",       "Yordam va misollar"),
    ]
    if ALLOWED_USERS:
        await app.bot.set_my_commands([])
        for uid in ALLOWED_USERS:
            try:
                await app.bot.set_my_commands(commands, scope=BotCommandScopeChat(chat_id=uid))
            except Exception as e:
                logger.warning(f"Menu scope {uid} xato: {e}")
    else:
        await app.bot.set_my_commands(commands)
    logger.info("📋 Telegram menyu buyruqlari o'rnatildi!")

def _start_health_server():
    """Render.com Web Service uchun FastAPI + React Web App serverini ishga tushirish."""
    port_str = os.getenv("PORT", "").strip()
    if not port_str:
        return
    import threading
    port = int(port_str)
    try:
        import uvicorn
        def _run_uvicorn():
            uvicorn.run("web_server:app", host="0.0.0.0", port=port, log_level="warning")
        threading.Thread(target=_run_uvicorn, daemon=True).start()
        logger.info(f"🌐 Shukrona Web App + API 0.0.0.0:{port} da ishga tushdi")
        return
    except Exception as e:
        logger.warning(f"Uvicorn ishga tushmadi, oddiy health serverga o'tilmoqda: {e}")

    from http.server import BaseHTTPRequestHandler, HTTPServer

    class _HealthHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"OK")
        def do_HEAD(self):
            self.send_response(200)
            self.end_headers()
        def log_message(self, format, *args):
            pass

    srv = HTTPServer(("0.0.0.0", port), _HealthHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    logger.info(f"🌐 Render health server 0.0.0.0:{port} da ishga tushdi")

def main():
    for key, name in [(TELEGRAM_TOKEN, "TELEGRAM_TOKEN"), (GEMINI_API_KEY, "GEMINI_API_KEY"), (BITO_API_KEY, "BITO_API_KEY")]:
        if not key:
            raise ValueError(f"❌ {name} .env da o'rnatilmagan!")

    _start_health_server()
    app = Application.builder().token(TELEGRAM_TOKEN).post_init(post_init).build()

    add_conv = ConversationHandler(
        entry_points=[
            CommandHandler("add", add_start),
            CallbackQueryHandler(add_start, pattern="^menu_add$"),
        ],
        states={
            ADD_NAME:           [MessageHandler(filters.TEXT & ~filters.COMMAND, add_name)],
            ADD_MATCH_CHOICE:   [CallbackQueryHandler(add_match_choice, pattern="^(add_use_found|add_create_new)$")],
            ADD_UNIT:           [CallbackQueryHandler(add_unit, pattern="^unit:")],
            ADD_BARCODE:        [
                CallbackQueryHandler(add_barcode, pattern="^skip_barcode$"),
                MessageHandler(filters.TEXT & ~filters.COMMAND, add_barcode),
            ],
            ADD_PLU:            [
                CallbackQueryHandler(add_plu, pattern="^skip_plu$"),
                MessageHandler(filters.TEXT & ~filters.COMMAND, add_plu),
            ],
            ADD_CATEGORY:       [CallbackQueryHandler(add_category, pattern="^cat:")],
            ADD_QTY:            [MessageHandler(filters.TEXT & ~filters.COMMAND, add_qty)],
            ADD_PURCHASE_PRICE: [MessageHandler(filters.TEXT & ~filters.COMMAND, add_purchase_price)],
            ADD_SELLING_PRICE:  [
                CallbackQueryHandler(add_selling_price, pattern="^sell:"),
                MessageHandler(filters.TEXT & ~filters.COMMAND, add_selling_price),
            ],
            ADD_MORE:           [CallbackQueryHandler(add_more, pattern="^add_more_")],
        },
        fallbacks=[
            CommandHandler("cancel", add_cancel),
            CallbackQueryHandler(add_back, pattern="^add_back:"),
            CallbackQueryHandler(add_cancel_btn, pattern="^add_cancel_btn$"),
        ],
    )

    app.add_handler(add_conv)
    app.add_handler(CommandHandler("start",       cmd_start))
    app.add_handler(CommandHandler("menu",        cmd_menu))
    app.add_handler(CommandHandler("myid",        cmd_myid))
    app.add_handler(CommandHandler("help",       cmd_help))
    app.add_handler(CommandHandler("status",     cmd_status))
    app.add_handler(CommandHandler("setup",      cmd_setup))
    app.add_handler(CommandHandler("suppliers",   cmd_suppliers))
    app.add_handler(CommandHandler("categories",  cmd_categories))
    app.add_handler(CommandHandler("newsupplier", cmd_newsupplier))
    app.add_handler(CommandHandler("newcategory", cmd_newcategory))
    app.add_handler(CommandHandler("fixcase",     cmd_fixcase))
    app.add_handler(CommandHandler("stock",      cmd_stock))
    app.add_handler(CommandHandler("price",      cmd_price))
    app.add_handler(CommandHandler("plu",        cmd_plu))
    app.add_handler(MessageHandler(filters.PHOTO, on_photo))
    app.add_handler(CallbackQueryHandler(on_show_products_btn, pattern="^show_products$"))
    app.add_handler(CallbackQueryHandler(on_button))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))

    logger.info("🤖 Bito.uz Taminot Boti v6 ishga tushdi!")
    app.run_polling(allowed_updates=Update.ALL_TYPES)

if __name__ == "__main__":
    main()
