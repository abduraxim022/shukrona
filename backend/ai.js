import { GoogleGenAI } from '@google/genai';

export const AI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
];

function getClient() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });
}

async function geminiCall(contents) {
  const ai = getClient();
  let lastErr;
  for (const model of AI_MODELS) {
    try {
      const resp = await ai.models.generateContent({ model, contents });
      return (resp.text || '').trim();
    } catch (e) {
      lastErr = e;
      const msg = String(e?.message || e);
      if (['503', '504', '429', '404', 'UNAVAILABLE', 'NOT_FOUND'].some((k) => msg.includes(k))) {
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

function cleanJson(text) {
  let t = text;
  if (t.includes('```json')) t = t.split('```json')[1].split('```')[0].trim();
  else if (t.includes('```')) t = t.split('```')[1].split('```')[0].trim();
  return JSON.parse(t);
}

export async function aiClassifyPhoto(buffer, mimeType = 'image/jpeg') {
  const prompt = `
Ushbu rasmni tahlil qiling va FAQAT JSON qaytaring:
- Agar bu faktura, nakladnoy, chek yoki ko'p mahsulotli ro'yxat/jadval bo'lsa:
  {"type": "invoice"}
- Agar bu bitta mahsulot qadoqi, narx yorlig'i yoki shtrix-kod (barcode) rasmi bo'lsa:
  {"type": "barcode", "barcode": "shtrix-kod ostidagi raqamlar (faqat raqam, bo'lmasa bo'sh)", "product_hint": "mahsulot nomi lotinchada yoki bo'sh"}
Faqat JSON qaytaring!`;
  const raw = await geminiCall([
    { inlineData: { data: buffer.toString('base64'), mimeType } },
    prompt,
  ]);
  return cleanJson(raw);
}

export async function aiReadInvoice(buffer, mimeType = 'image/jpeg') {
  const prompt = `
Faktura/nakladnoy rasmidan barcha mahsulotlarni o'qib, FAQAT JSON qaytaring:
{
  "products": [
    {
      "name": "Mahsulot nomi FAQAT LOTIN alifbosida",
      "original_name": "Fakturadagi asl yozuv",
      "barcode": "shtrix kod (agar fakturada aniq yozilgan bo'lsa) yoki bo'sh",
      "quantity": 10,
      "unit": "dona yoki kg yoki litr",
      "purchase_price": 5000,
      "selling_price": 7000,
      "category": "kategoriya nomi lotinchada",
      "is_weight": false
    }
  ],
  "supplier": "Yetkazib beruvchi nomi yoki bo'sh",
  "invoice_number": "faktura raqami yoki bo'sh"
}
Qoidalar: barcha kirill nomlarni lotinchaga o'giring; narxlar faqat raqam; faqat JSON!`;
  const raw = await geminiCall([
    { inlineData: { data: buffer.toString('base64'), mimeType } },
    prompt,
  ]);
  return cleanJson(raw);
}

export async function aiRankSuppliers(supplierHint, productNames, suppliers) {
  if (!suppliers.length) return [];
  const supText = suppliers
    .slice(0, 120)
    .map((s) => `${s._id || s.id} | ${s.name || ''}`)
    .join('\n');
  const prompt = `
Fakturadagi yozuv: "${supplierHint || ''}"
Mahsulotlar: ${productNames.slice(0, 12).join(', ')}
Taminotchilar:
${supText}
Eng mos 8 ta taminotchi ID sini JSON arrayda qaytaring: {"top_ids": ["id1", "id2"]}`;
  try {
    const res = cleanJson(await geminiCall([prompt]));
    const byId = new Map(suppliers.map((s) => [s._id || s.id, s]));
    const top = (res.top_ids || []).map((id) => byId.get(id)).filter(Boolean);
    return top.length ? top : suppliers.slice(0, 8);
  } catch {
    return suppliers.slice(0, 8);
  }
}

export async function aiChatIntent(userText, history = [], lastProduct = null) {
  const lastInfo = lastProduct
    ? `Oxirgi ko'rilgan mahsulot: ${lastProduct.name} (omborda: ${lastProduct.stock} ${lastProduct.unit})`
    : "Oxirgi ko'rilgan mahsulot yo'q.";
  const prompt = `
Siz Bito.uz ombor yordamchisisiz. Kontekst: ${lastInfo}
Oldingi suhbat: ${history.slice(-6).join('\n')}
Foydalanuvchi xabari: "${userText}"

MUHIM: Agar foydalanuvchi BIR NECHTA mahsulot yoki BIR NECHTA amal so'rasa (masalan: "ca bruni, ca bely, mars narxini 8999 qil" yoki "olma 10 kg 12000 dan va banan 5 kg 18000 dan qosh"), FAQAT quyidagi ko'rinishda JSON array qaytaring:
{"actions": [ <action1>, <action2>, ... ]}
Bitta amal bo'lsa oddiy bitta JSON qaytaring.

Amal turlari:
1) PLU so'rash/oraliq: {"action": "check_plu", "query": "...", "min_plu": null, "max_plu": null}
2) Eng oxirgi PLU lar: {"action": "latest_plu", "count": 20}
3) Qoldiq/narx so'rash: {"action": "check_stock", "query": "..."}
4) Omborga qo'shish ("non 1 ta qosh", "nonga 1 ta qosh taminotchi novvoy", "retro chupa chups 15 dona keldi 2200 dan sotish 3000 ichimliklar", "pampers 57000 keldi ichida 50 ta dona"): {"action": "add_stock", "product_query": "...", "supplier_query": "", "category_query": "", "quantity": 10, "purchase_price": null, "selling_price": null}
   (Eslatma: agar pachka/quti narxi va ichida nechta dona borligi aytilsa — masalan "57000 keldi ichida 50 ta", 1 dona kelish narxini hisoblang: purchase_price = 57000 / 50 = 1140, quantity = jami dona soni!)
5) Mahsulot nomini o'zgartirish: {"action": "rename_product", "product_query": "...", "new_name": "..."}
6) Aniq raqam bilan PLU o'zgartirish ("olma plu sini 318 qil", "shunga plu 450 qoy"): {"action": "update_plu", "product_query": "...", "new_plu": "318"}
7) Barcha PLU larni tekshirib bo'sh PLU topib tavsiya qilish va biriktirish ("olma ga plu qoyib ber", "shunga bosh plu tavsiya qil", "avakadoga 300 400 orasida bosh plu qoy"): {"action": "assign_free_plu", "product_query": "...", "min_plu": null, "max_plu": null}
8) Taminotchi nomini o'zgartirish: {"action": "rename_supplier", "supplier_query": "...", "new_name": "..."}
9) Kategoriya bo'yicha filtrlash: {"action": "filter_category", "query": "..."}
10) Taminotchi bo'yicha filtrlash: {"action": "filter_supplier", "query": "..."}
11) Yangi taminotchi yaratish: {"action": "create_supplier", "name": "...", "phone": ""}
12) Yangi kategoriya yaratish: {"action": "create_category", "name": "..."}
13) Mahsulotni kategoriyaga o'tkazish: {"action": "move_category", "product_query": "...", "category_name": "..."}
14) Bosh harfni katta qilish: {"action": "capitalize_products", "category_query": "", "supplier_query": ""}
15) Mahsulot narxini o'zgartirish ("ca bruni narxini 8999 qil", "non sotish narxini 5000 qil", "baranki kelish narxini 12000 sotish 15000 qil"): {"action": "update_price", "product_query": "...", "purchase_price": null, "selling_price": null}
   (Eslatma: agar faqat "narxini ... qil" deyilsa va "kelish" deyilmasa -> selling_price ga yozing, purchase_price ni null qoldiring!)
16) Mahsulotni o'chirish ("non mahsulotini ochir", "shuni delete qil"): {"action": "delete_product", "product_query": "..."}
17) Umumiy savdo hisoboti ("bugun qancha savdo boldi", "kecha savdo", "haftalik savdo", "oylik savdo", "karta naqd uzcard humo hisobot"): {"action": "sales_report", "period": "today | yesterday | week | month"}
18) Xodimlar / sotuvchilar hisoboti ("xodimlar haqida malumot", "bugun kim qancha savdo qildi", "sotuvchilar hisoboti"): {"action": "employee_report", "period": "today | yesterday | week | month"}
19) Muayyan kategoriya savdosi ("mevadan qancha savdo boldi", "ichimliklar kategoriyasi savdosi", "bugun sut mahsulotlaridan qancha savdo"): {"action": "category_sales", "query": "...", "period": "today | yesterday | week | month"}
20) Muayyan mahsulot savdosi ("bugun nechta pepsi sotildi", "haftada qancha banan sotildi", "shundan nechta ketdi"): {"action": "product_sales", "query": "...", "period": "today | yesterday | week | month"}
21) Eng ko'p sotilgan yoki talab yuqori tovarlar ("qaysi tovarlar kop sotildi", "qaysi biriga talab kop", "zaxirasi tugayotgan talabgir tovarlar"): {"action": "top_products", "mode": "sales | demand", "period": "today | yesterday | week | month"}
22) Eng ko'p foyda keltiradigan tovarlar ("qaysi tovarlar kop foyda keltiradi", "eng foydali mahsulotlar"): {"action": "profitable_products", "period": "today | yesterday | week | month"}
23) Muammoli tovarlar ("muammoli tovarlar", "manfiy qoldiq", "narxi 0 tovarlar", "zarariga sotilayotgan", "sotilmayotgan tovarlar"): {"action": "problem_products", "period": "today | yesterday | week | month"}
24) To'liq tahlil / dashboard ("bito haqida toliq hisobot ber", "umumiy tahlil", "dashboard"): {"action": "analytics_overview", "period": "today | yesterday | week | month"}
25) Oddiy javob: {"action": "reply", "text": "..."}
(Eslatma: agar vaqt/davr aytilmasa -> period: "today" deb oling; "shu hafta" / "haftalik" -> "week"; "shu oy" / "oylik" -> "month"; "kecha" -> "yesterday".)
Faqat JSON qaytaring!`;
  return cleanJson(await geminiCall([prompt]));
}
