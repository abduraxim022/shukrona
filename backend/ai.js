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

async function geminiCall(contents, config = undefined) {
  const ai = getClient();
  let lastErr;
  for (const model of AI_MODELS) {
    try {
      const resp = await ai.models.generateContent(config ? { model, contents, config } : { model, contents });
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

export async function aiReadBarcode(buffer, mimeType = 'image/jpeg') {
  const prompt = 'Read ONLY the barcode digits (EAN-13, EAN-8, UPC, Code128) visible in this photo. Return JSON: {"barcode":"digits_only_or_empty"}';
  const raw = await geminiCall(
    [{ inlineData: { data: buffer.toString('base64'), mimeType } }, prompt],
    { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 128 }
  );
  return cleanJson(raw);
}

export async function aiClassifyPhoto(buffer, mimeType = 'image/jpeg') {
  return aiReadBarcode(buffer, mimeType);
}

export async function aiReadInvoice(buffer, mimeType = 'image/jpeg') {
  const prompt = `
Faktura/nakladnoy rasmidan barcha mahsulotlarni o'qib, FAQAT JSON qaytaring:
{
  "products": [
    {
      "name": "Mahsulot nomi FAQAT LOTIN alifbosida (toza, brend + turi + hajm/og'irlik aniq)",
      "original_name": "Fakturadagi asl yozuv",
      "barcode": "shtrix kod (agar fakturada aniq yozilgan bo'lsa) yoki bo'sh",
      "quantity": 10,
      "unit": "dona yoki kg (boshqa birlik yozmang: l/ml/upakovka bo'lsa dona deb oling)",
      "purchase_price": 5000,
      "selling_price": 7000,
      "category": "kategoriya nomi lotinchada",
      "is_weight": false
    }
  ],
  "supplier": "Yetkazib beruvchi nomi yoki bo'sh",
  "invoice_number": "faktura raqami yoki bo'sh"
}
Qoidalar: barcha kirill nomlarni lotinchaga o'giring; pachka/blok bo'lsa umumiy dona va 1 dona narxini aniq hisoblang; narxlar faqat raqam; unit faqat "dona" yoki "kg"; faqat JSON!`;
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

function chatPromptRules(history = [], lastProduct = null, metaCtx = null) {
  const lastInfo = lastProduct
    ? `Oxirgi ko'rilgan mahsulot: ${lastProduct.name} (omborda: ${lastProduct.stock} ${lastProduct.unit})`
    : "Oxirgi ko'rilgan mahsulot yo'q.";
  const catsLine = metaCtx?.categories?.length
    ? `Mavjud kategoriyalar: ${metaCtx.categories.slice(0, 40).join(', ')}`
    : '';
  const supsLine = metaCtx?.suppliers?.length
    ? `Mavjud ta'minotchilar: ${metaCtx.suppliers.slice(0, 40).join(', ')}`
    : '';
  return `
Siz Bito.uz ombor yordamchisisiz. Kontekst: ${lastInfo}
${catsLine}
${supsLine}
Oldingi suhbat: ${history.slice(-6).join('\n')}

O'ZBEK TILI VA OG'ZAKI NUTQ QOIDALARI:
- Ovozli/og'zaki xabarlardagi o'zbekcha son va o'lchovlarni aniq raqamga o'giring: "yarim kilo/kg" = 0.5, "chorak" = 0.25, "bir yarim" = 1.5, "ikkita/uchta/o'nta/yigirmata" = 2/3/10/20, "ming" = 1000, "25k" = 25000, "18 mingdan" = 18000, "million" = 1000000.
- Paket/blok hisobi: "karobka/blok/yashik/pachka/upakovka" aytilsa — masalan "3 blok oldim har birida 12 tadan, bloki 96 mingdan" -> quantity = 36, purchase_price = 8000; yoki "57000 keldi ichida 50 ta" -> quantity = 50, purchase_price = 1140.
- Do'kon atamalari: "kelish/keldi/tannarx/optom" -> purchase_price; "sotish/sotuv/roznitsa/narxi" -> selling_price; "ostatka/qoldiq" -> stock; "postavshik/taminotchi/firma" -> supplier_query; "srok/yaroqlilik muddati" -> expiration_date (YYYY-MM-DD); "kam qolgan/tugagan/oz qolgan" -> low_stock.
- Ovozli transkripsiyadagi sheva yoki fonetik xatolarni to'g'rilab tushuning (masalan: "nan"->"non", "sud"->"sut", "shirinliklar"->"Shirinliklar", "oshir"/"o'chir"->"delete", "qosh"->"qo'sh").

MUHIM: Sizga ombordagi BARCHA amaliyotlarga ruxsat berilgan (qo'shish, ayirish/kamaytirish, qoldiqni aniq songa tuzatish, yangi mahsulot yaratish, narx/nom/PLU/shtrix-kod/kategoriya o'zgartirish, o'chirish, kam qolganlarni ko'rish, hisobot olish), va barcha o'zgartirishlar uchun tizim foydalanuvchidan tasdiq so'raydi.
Agar foydalanuvchi BIR NECHTA mahsulot yoki BIR NECHTA amal so'rasa (masalan: "ca bruni, ca bely, mars narxini 8999 qil" yoki "olma 10 kg 12000 dan va banan 5 kg 18000 dan qosh"), FAQAT quyidagi ko'rinishda JSON array qaytaring:
{"actions": [ <action1>, <action2>, ... ]}
Bitta amal bo'lsa oddiy bitta JSON qaytaring.

Amal turlari:
1) PLU so'rash/oraliq: {"action": "check_plu", "query": "...", "min_plu": null, "max_plu": null}
2) Eng oxirgi PLU lar: {"action": "latest_plu", "count": 20}
3) Qoldiq/narx so'rash: {"action": "check_stock", "query": "..."}
3b) Kam qolgan / tugagan mahsulotlar ("kam qolgan tovarlar", "tugagan mahsulotlar", "qoldig'i 3 tadan kam"): {"action": "low_stock", "threshold": 5}
4) Omborga qo'shish ("non 1 ta qosh", "nonga 1 ta qosh taminotchi novvoy", "retro chupa chups 15 dona keldi 2200 dan sotish 3000 ichimliklar", "pampers 57000 keldi ichida 50 ta dona", "non qosh"): {"action": "add_stock", "product_query": "...", "supplier_query": "", "category_query": "", "quantity": 0, "purchase_price": null, "selling_price": null, "expiration_date": ""}
   (Eslatma: agar miqdor aytilmasa -> quantity: 0 qoldiring.)
5) Qoldiqni tahrirlash / kamaytirish / ayirish ("omborda 7 bor 5 ta qil", "pepsi qoldigini 5 ga tushir", "olmadan 3 kg ayir/chiqim qil"): {"action": "adjust_stock", "product_query": "...", "target_stock": 5, "delta": null}
   (Eslatma: agar aniq yangi son aytilsa masalan "5 ta qil" -> target_stock: 5, delta: null; agar ayirish/kamaytirish miqdori aytilsa masalan "3 kg ayir/olib tashla" -> target_stock: null, delta: -3!)
6) Yangi mahsulot yaratish ("yangi tovar qosh: Mars 50gr 20 dona kelish 6000 sotish 8000", "yangi mahsulot Olma"): {"action": "create_product", "name": "...", "unit": "dona | kg", "quantity": 0, "purchase_price": 0, "selling_price": 0, "barcode": "", "plu": "", "category_query": "", "supplier_query": "", "expiration_date": ""}
7) Mahsulot nomini o'zgartirish: {"action": "rename_product", "product_query": "...", "new_name": "..."}
8) Aniq raqam bilan PLU o'zgartirish ("olma plu sini 318 qil", "shunga plu 450 qoy"): {"action": "update_plu", "product_query": "...", "new_plu": "318"}
9) Shtrix-kodni o'zgartirish ("shuning shtrix kodini 47800... qil"): {"action": "update_barcode", "product_query": "...", "new_barcode": "..."}
10) Barcha PLU larni tekshirib bo'sh PLU topib tavsiya qilish va biriktirish ("olma ga plu qoyib ber", "shunga bosh plu tavsiya qil", "avakadoga 300 400 orasida bosh plu qoy"): {"action": "assign_free_plu", "product_query": "...", "min_plu": null, "max_plu": null}
11) Taminotchi nomini o'zgartirish: {"action": "rename_supplier", "supplier_query": "...", "new_name": "..."}
11b) Kategoriya nomini o'zgartirish: {"action": "rename_category", "category_query": "...", "new_name": "..."}
12) Kategoriya bo'yicha filtrlash: {"action": "filter_category", "query": "..."}
13) Taminotchi bo'yicha filtrlash: {"action": "filter_supplier", "query": "..."}
14) Yangi taminotchi yaratish: {"action": "create_supplier", "name": "...", "phone": ""}
15) Yangi kategoriya yaratish: {"action": "create_category", "name": "..."}
16) Mahsulotni kategoriyaga o'tkazish: {"action": "move_category", "product_query": "...", "category_name": "..."}
17) Mahsulotlarning bosh harfini katta qilish: {"action": "capitalize_products", "category_query": "", "supplier_query": ""}
17b) Kategoriyalarning o'zini bosh harfini katta qilish ("kategoriyalarni bosh harfini katta qil"): {"action": "capitalize_categories", "category_query": ""}
18) Mahsulot narxini o'zgartirish ("ca bruni narxini 8999 qil", "non sotish narxini 5000 qil", "baranki kelish narxini 12000 sotish 15000 qil"): {"action": "update_price", "product_query": "...", "purchase_price": null, "selling_price": null}
    (Eslatma: agar faqat "narxini ... qil" deyilsa va "kelish" deyilmasa -> selling_price ga yozing, purchase_price ni null qoldiring!)
19) Mahsulotni o'chirish ("non mahsulotini ochir", "shuni delete qil"): {"action": "delete_product", "product_query": "..."}
20) Umumiy savdo hisoboti ("bugun qancha savdo boldi", "kecha savdo", "haftalik savdo", "oylik savdo", "karta naqd uzcard humo hisobot"): {"action": "sales_report", "period": "today | yesterday | week | month"}
21) Xodimlar / sotuvchilar hisoboti: {"action": "employee_report", "period": "today | yesterday | week | month"}
22) Muayyan kategoriya savdosi ("mevadan qancha savdo boldi"): {"action": "category_sales", "query": "...", "period": "today | yesterday | week | month"}
23) Muayyan mahsulot savdosi ("bugun nechta pepsi sotildi"): {"action": "product_sales", "query": "...", "period": "today | yesterday | week | month"}
24) Eng ko'p sotilgan yoki talab yuqori tovarlar: {"action": "top_products", "mode": "sales | demand", "period": "today | yesterday | week | month"}
25) Eng ko'p foyda keltiradigan tovarlar: {"action": "profitable_products", "period": "today | yesterday | week | month"}
26) Muammoli tovarlar: {"action": "problem_products", "period": "today | yesterday | week | month"}
27) To'liq tahlil / dashboard: {"action": "analytics_overview", "period": "today | yesterday | week | month"}
28) Kirimlar / nakladnoylar tarixi ("oxirgi kirimlar", "nakladnoy tarixi"): {"action": "purchase_history", "count": 10}
29) Oddiy javob: {"action": "reply", "text": "..."}
(Eslatma: o'lchov birligi faqat "dona" yoki "kg" bo'lsin; agar vaqt aytilmasa -> period: "today".)`;
}

export async function aiChatIntent(userText, history = [], lastProduct = null, metaCtx = null) {
  const prompt = `${chatPromptRules(history, lastProduct, metaCtx)}
Foydalanuvchi xabari: "${userText}"
Faqat JSON qaytaring!`;
  return cleanJson(await geminiCall([prompt], { responseMimeType: 'application/json', temperature: 0 }));
}

export async function aiVoiceChatIntent(buffer, mimeType = 'audio/webm', history = [], lastProduct = null, metaCtx = null) {
  const prompt = `Ushbu ovozli xabarni diqqat bilan tinglang (o'zbek yoki rus tilida bo'lishi mumkin). Avval foydalanuvchi nima deganini lotin yozuvida aniq matnga o'giring ("transcript"), so'ng quyidagi qoidalar bo'yicha amal JSON ini tuzing:
${chatPromptRules(history, lastProduct, metaCtx)}

Javobni FAQAT shu JSON formatida qaytaring:
{
  "transcript": "foydalanuvchi aytgan gapning lotincha aniq matni",
  "intent": <yuqoridagi action JSON yoki {"actions": [...]}>
}`;
  return cleanJson(await geminiCall(
    [{ inlineData: { data: buffer.toString('base64'), mimeType } }, prompt],
    { responseMimeType: 'application/json', temperature: 0 }
  ));
}
