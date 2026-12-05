export interface ChangelogEntry {
  id: string;
  version: string;
  commit: string;
  datetime: string;
  items: string[];
}

export const BUILD_COMMIT = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'dev';

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-05-2310',
    version: 'v1.35',
    commit: BUILD_COMMIT,
    datetime: '2026-12-05 23:10',
    items: [
      'Mahsulot qo\'shishda yagona aqlli shakl: «Yangi mahsulot» va «Mavjudga qo\'shish» birlashtirildi, mavjud tovarning nomi va kategoriyasini ham tahrirlash, yaroqlilik muddati (expiration_date) kiritish va yangi qo\'shilganlarni ro\'yxat boshida ko\'rsatish qo\'shildi',
      'Bitoga yuklashda (Qo\'shish va Nakladnoy) to\'lov usullari (Naqd, Humo, Uzcard, Karta, QR uz yoki Nasiya) va kassa/summa biriktirish qo\'shildi',
      'Omborda «Kam qolganlar» filtri (0, <=3, <=5, <=10, Bito min. chegara), Kategoriya/Taminotchilarni tahrirlash va o\'chirish modali, hamda optimallashtirilgan tezkor qidiruv (x/h, q/k fonetika va prefiks) joriy etildi',
      'Yangi «Sanash» (Inventarizatsiya) bo\'limi qo\'shildi: mahsulotlarni sanab Bito bilan xavfsiz partiyali (write-off + kirim) tenglashtirish',
      'Tahlilda to\'lov usullari, xodimlar, kategoriyalar va top mahsulotlar bo\'yicha savdo ulushi (%) ko\'rsatiladigan qilindi; AI Chat o\'zbekcha jonli nutq va kam qolgan tovarlar so\'rovini yaxshiroq tushunadigan qilindi',
    ],
  },
  {
    id: '2026-12-04-1237',
    version: 'v1.34',
    commit: '1ee38d2',
    datetime: '2026-12-04 12:37',
    items: [
      'Katta partiya kirim (/api/invoice/submit) Bito proxy 50s timeout berganida asl batch kirim allaqachon saqlanganini tekshirmasdan barcha mahsulotlarni birma-bir qayta alohida kirim qilib yuboradigan jiddiy xato tuzatildi — endi idempotent tiklash (recoverCreatedPurchase) qo\'shildi va 1-talik zaxira sikli olib tashlandi',
      'Katta kirimlardan (>5 ta tovar) keyingi Tannarx/kesh sinxronlash fonga o\'tkazildi (Render 100s timeoutga urilmaydi, write-overlay 90s gacha himoya qiladi)',
      'AI Chatbotda «Barchasini tasdiqlash» bosilganda birma-bir alohida so\'rov yuborish o\'rniga hamma mahsulotni bitta paket (direct_add_batch) qilib Bito ga yuboradigan qilindi',
    ],
  },
  {
    id: '2026-12-04-1213',
    version: 'v1.33',
    commit: 'f48e8d3',
    datetime: '2026-12-04 12:13',
    items: [
      'Mavjud mahsulotga kirim qilishda kelish narxi o\'zgarsa (masalan 25 000 -> 26 000 so\'m), mahsulotning Bito dagi Tannarx (va sotish narxi o\'zgargan bo\'lsa Sotuv narxi) ham avtomatik yangilanadigan qilindi',
      'Shtrix-kodni AI bilan o\'qish tezlashtirildi: qurilmada tezkor mahalliy BarcodeDetector tekshiruvi, yuklashdan oldin rasmni 1024px/JPEG ga siqish, kameradan 1 bosishda «Kadrdan AI bilan tez o\'qish» tugmasi va backendda qisqa JSON javobli aiReadBarcode qo\'shildi',
    ],
  },
  {
    id: '2026-12-04-1208',
    version: 'v1.32',
    commit: '9251eb6',
    datetime: '2026-12-04 12:08',
    items: [
      'Kirim (/purchase/create) so\'rovida tannarx price_id yuborilganda Bito 400 qaytarishi tuzatildi (kirim narxlari massiviga faqat sotuv narxi yuboriladi)',
    ],
  },
  {
    id: '2026-12-04-1137',
    version: 'v1.31',
    commit: '968a181',
    datetime: '2026-12-04 11:37',
    items: [
      'Yangi mahsulot qo\'shilganda va kirim qilinganda miqdor hamda kelish narxi Bito kechikishi sababli 0 ga tushib yoki ko\'rinmay qolishi tuzatildi (write-overlay himoyasi, tannarx narxini kirim bilan birga yuborish va per-mahsulot narx tekshiruvi qo\'shildi)',
      'AI Chatbotda mahsulot qo\'shish va yangi mahsulot yaratish kartochkalarida miqdorni qo\'lda kiritish/tahrirlash, birlik (dona/kg) va kg bo\'lsa bo\'sh PLU tanlash qo\'shildi',
    ],
  },
  {
    id: '2026-12-03-2352',
    version: 'v1.30',
    commit: '400cc2c',
    datetime: '2026-12-03 23:52',
    items: [
      'Bo\'sh PLU tavsiyalari Bito API yashirgan eski PLU lar (25, 33, 105...) o\'rniga to\'g\'ridan-to\'g\'ri oxirgi ketma-ket raqamdan keyingi haqiqiy bo\'sh PLU larni (408, 409, 410, 411, 412...) ko\'rsatadigan qilib tuzatildi',
    ],
  },
  {
    id: '2026-12-03-2318',
    version: 'v1.29',
    commit: '1f920d0',
    datetime: '2026-12-03 23:18',
    items: [
      'PLU maydoni endi sukut (default) bo\'yicha va «dona» tanlanganda yashiriladi — faqat «kg» (tarozi) mahsulotda ko\'rinadi',
      'PLU kiritishda Bito.uz dagi faqat band bo\'lmagan 5 ta bo\'sh PLU raqami tavsiya qilib ko\'rsatiladi',
    ],
  },
  {
    id: '2026-12-03-2300',
    version: 'v1.28',
    commit: 'baf7ab5',
    datetime: '2026-12-03 23:00',
    items: [
      'Omborda va AI Chatda kategoriyalarning o\'zini ham bosh harfini katta harfga o\'tkazish qo\'shildi (yangi kategoriyalar ham avtomatik katta bosh harf bilan yaratiladi)',
    ],
  },
  {
    id: '2026-12-03-2256',
    version: 'v1.27',
    commit: '3e9b1b5',
    datetime: '2026-12-03 22:56',
    items: [
      'Kategoriya, ta\'minotchi va yaqin tovar tavsiya tugmachalari oval o\'rniga chiroyli to\'rtburchak shaklga keltirildi',
    ],
  },
  {
    id: '2026-12-03-2250',
    version: 'v1.26',
    commit: '4593e0c',
    datetime: '2026-12-03 22:50',
    items: [
      'Ilova nomi «Shukrona Premium», yuqori sarlavha ostidagi matn esa «Abduraxim» qilib yangilandi',
    ],
  },
  {
    id: '2026-12-03-2240',
    version: 'v1.25',
    commit: 'ff5dbba',
    datetime: '2026-12-03 22:40',
    items: [
      'Ombor qidiruv maydonidagi ortiqcha qidirish (lupacha) tugmasi olib tashlandi — yozish bilan avtomatik qidiradi',
    ],
  },
  {
    id: '2026-12-03-2238',
    version: 'v1.24',
    commit: '806c690',
    datetime: '2026-12-03 22:38',
    items: [
      'Qoldiqni tahrirlaganda Bito.uz ga write-off yuborilgach ilova ekranida ham yangi qoldiq soni darhol saqlanib qolishi tuzatildi (bir nechta omborlar o\'rtasida aqlli taqsimlash bilan)',
    ],
  },
  {
    id: '2026-12-03-2222',
    version: 'v1.23',
    commit: 'be44be3',
    datetime: '2026-12-03 22:22',
    items: [
      'AI Chatga Ovozli buyruq (mikrofon) qo\'shildi — o\'zbekcha nutqni eshitib matnga o\'giradi va buyruqni bajaradi',
      'Mahsulotni tahrirlashda (Ombor va Muammoli) hamda AI Chatda qoldiq miqdorini oshirish yoki kamaytirish (masalan 7 ta dan 5 ta qilish — Bito write-off/kirim orqali) qo\'shildi',
      'AI Chatga barcha amaliyotlar (qo\'shish, ayirish, yangi mahsulot yaratish, qoldiq/shtrix-kod/narx/PLU tahrirlash, o\'chirish) uchun ruxsat berildi va har biri alohida tasdiq bilan ishlaydi',
      'O\'lchov birliklari faqat "dona" va "kg" qilib soddalashtirildi (tezkor 1-bosish tugmalari)',
      'Nakladnoy bo\'limida Bito.uz dagi oxirgi 30 ta "Kirimlar tarixi" jurnali (ichidagi tovarlari bilan) hamda "Yaqin tovarlar" bo\'yicha yaxshilangan moslashtirish qo\'shildi',
      'Barcha bo\'limlar yanada toza, minimalistik dizaynga yangilandi',
    ],
  },
  {
    id: '2026-12-03-2202',
    version: 'v1.22',
    commit: '5104b9c',
    datetime: '2026-12-03 22:02',
    items: [
      'Mavjudga qo\'shishda mahsulot tanlangandan keyin yashil karta o\'z-o\'zidan yo\'qolib qolishi xatosi (fon kesh yangilanishi sababli qidiruv qayta ishga tushishi) to\'liq tuzatildi',
    ],
  },
  {
    id: '2026-12-02-2254',
    version: 'v1.21',
    commit: '8c41849',
    datetime: '2026-12-02 22:54',
    items: [
      'Pachka / qutidan donaga bo\'lish hisoblagichi qo\'shildi (Qo\'shish, Nakladnoy va Tahrirlash oynalarida): masalan 57 000 so\'m kelib ichida 50 ta bo\'lsa, 1 dona kelish narxi (1 140 so\'m) va jami dona miqdori avtomatik to\'ldiriladi',
      'AI Chat ham "pampers 57000 keldi ichida 50 ta dona" kabi buyruqlarda 1 dona kelish narxini avtomatik hisoblaydigan qilindi',
    ],
  },
  {
    id: '2026-12-02-2248',
    version: 'v1.20',
    commit: '9d6569f',
    datetime: '2026-12-02 22:48',
    items: [
      'Bito.uz da yoki AI Chat da yangi taminotchi, kategoriya va mahsulot qo\'shilganda kesh muddati qisqartirildi (60 soniya) va bo\'limlar almashganda hamda "Yangilash" tugmasi bilan darhol ko\'rinadigan qilindi',
      'Qo\'shish va Nakladnoy bo\'limlaridagi Taminotchi tanlash yoniga tezkor "Yangilash" tugmasi qo\'shildi',
    ],
  },
  {
    id: '2026-12-02-2242',
    version: 'v1.19',
    commit: 'e438f01',
    datetime: '2026-12-02 22:42',
    items: [
      'Tahlil -> Muammoli tovarlar ro\'yxatida har bir mahsulotga qalam (Tahrirlash) tugmasi qo\'shildi — shu yerdan turib Kelish va Sotish narxlarini darhol to\'g\'irlash mumkin',
      'Mahsulot narxi yoki nomi tahrirlanganda tahlil keshi avtomatik yangilanadigan qilindi',
    ],
  },
  {
    id: '2026-12-02-2226',
    version: 'v1.18',
    commit: '130748a',
    datetime: '2026-12-02 22:26',
    items: [
      'Bildirishnoma sarlavhasidan ortiqcha versiya yozuvi olib tashlandi — versiya va commit kodi Kirish (Login) oynasiga chiqarildi',
      'Tizimga kirish PIN kodi 0787 ga yangilandi',
    ],
  },
  {
    id: '2026-12-02-2222',
    version: 'v1.17',
    commit: 'a27cfe5',
    datetime: '2026-12-02 22:22',
    items: [
      'Bildirishnomalarga har bir yangilanishning haqiqiy Git commit ID si (masalan 8b402d2) va aniq versiyasi qo\'shildi — joriy versiya va commit kodi bildirishnoma sarlavhasida avtomatik chiqadi',
    ],
  },
  {
    id: '2026-12-02-2216',
    version: 'v1.16',
    commit: '8b402d2',
    datetime: '2026-12-02 22:16',
    items: [
      'Telefonda Muammoli tovarlar, Top tovarlar va AI Chat karta qatorlarining ustma-ust chiqib siqilishi tuzatildi',
      'Har bir muammo turi (Tugagan, Zarar/foydasiz, Narxi 0, Sotilmayotgan) alohida 30 tagacha tovarni to\'liq ko\'rsatadigan qilindi',
    ],
  },
  {
    id: '2026-12-02-2213',
    version: 'v1.15',
    commit: '4bb25fd',
    datetime: '2026-12-02 22:13',
    items: [
      'AI Chat da hisobot va tahlil javoblari endi takroriy raqamlangan matn siz, faqat toza sarlavha va chiroyli karta ko\'rinishida chiqadi',
    ],
  },
  {
    id: '2026-12-02-2200',
    version: 'v1.14',
    commit: 'f44a6ff',
    datetime: '2026-12-02 22:00',
    items: [
      'Yangi "Tahlil" (Analytics Dashboard) bo\'limi qo\'shildi: jami savdo, sof foyda, xodimlar, kategoriyalar, eng ko\'p sotilgan, eng foydali, talabgir (zaxirasi oz) va muammoli tovarlar (manfiy qoldiq, narx 0, zarar narx, sotilmayotganlar)',
      'AI Chat endi Bito.uz dan xodimlar, muayyan kategoriya (masalan "mevadan qancha savdo boldi"), muayyan mahsulot ("nechta pepsi sotildi"), foyda va muammoli tovarlar haqida jonli javob beradi',
      'AI Chat uchun "Arxiv" va "Yangi chat" qo\'shildi — barcha suhbatlar qurilmada saqlanadi va istalgan payt ochib davom ettirish mumkin',
      'Qo\'shish bo\'limida formalar (Yangi va Mavjud) Bitoga yuborilguncha avtomatik saqlanib turadi hamda mahsulot nomiga qarab Kategoriya va Taminotchi 1-bosishda tavsiya qilinadi',
      'Ombor, Qo\'shish va Nakladnoy qidiruv maydonlariga tezkor tozalash (X) tugmasi qo\'shildi',
    ],
  },
  {
    id: '2026-12-02-2150',
    version: 'v1.13',
    commit: 'baafff6',
    datetime: '2026-12-02 21:48',
    items: [
      'Bito.uz ga bittada yuklash barqarorlashtirildi: takroriy mahsulotlar birlashtiriladi, SKU to\'qnashuvlari avtomatik hal qilinadi va partiya xatosida qolgan tovarlar ham yuklanadi',
      'Kesh yangilanishi to\'liq tuzatildi: yangi qo\'shilgan yoki yangilangan mahsulotlar darhol Bito dan qayta o\'qilib Ombor va Qo\'shish qidiruvlarida darhol ko\'rinadi',
    ],
  },
  {
    id: '2026-12-02-1440',
    version: 'v1.12',
    commit: '35b4eaf',
    datetime: '2026-12-02 14:37',
    items: [
      'Mahsulot qo\'shishda chiqayotgan 400 xatolar (SKU to\'qnashuvi, takroriy shtrix-kod/PLU, bo\'sh birlik) bartaraf etildi va aniq xabar chiqaradigan qilindi',
      'Nakladnoydan qo\'shishda AI endi avtomatik PLU qo\'ymaydi — faqat o\'zingiz PLU kiritsangiz biriktiriladi, aks holda bo\'sh ketadi',
      'Qo\'shish bo\'limida "Yuklashga tayyor" ro\'yxatidagi mahsulotlarni tahrirlash (qalam tugmasi) qo\'shildi',
      'Taminotchi tanlanmasdan Bitoga yuklash bosilganda "Taminotchisiz qo\'shmoqchimisiz?" ogohlantirish oynasi chiqadigan bo\'ldi',
      'Barcha muvaffaqiyatli va xato holatlar uchun yuqorida tezkor Toast bildirishnomalari qo\'shildi',
    ],
  },
  {
    id: '2026-12-02-0835',
    version: 'v1.11',
    commit: '7c9b918',
    datetime: '2026-12-02 08:29',
    items: [
      'Katta CRM tizimlardagi kabi qurilma xotirasida (IndexedDB) mahalliy katalog keshi yoqildi — ilova ochilganda barcha tovarlar yuklanib olinadi',
      'Ombor, Qo\'shish va Nakladnoy bo\'limlarida oddiy matn hamda shtrix-kod skaneri orqali qidiruv kutishsiz, darhol chiqadigan bo\'ldi',
    ],
  },
  {
    id: '2026-12-02-0825',
    version: 'v1.10',
    commit: '8ec813e',
    datetime: '2026-12-02 08:19',
    items: [
      'Yuqori panelga "Foydalanish qo\'llanmasi" (kitobcha ikonkasi) qo\'shildi — barcha bo\'limlar, qidiruv va AI Chat namuna buyruqlarini nusxalash imkoniyati bilan',
    ],
  },
  {
    id: '2026-12-02-0820',
    version: 'v1.9',
    commit: 'b011c66',
    datetime: '2026-12-02 08:17',
    items: [
      'Qidiruv va shtrix-kod skaner qidiruvi tezlashtirildi (xotiradagi indeks, global narxlar keshi va chiroq tugmasi)',
      'Nakladnoyda har bir mahsulot kartasiga "Ombordan qidirish" va kamera skaneri orqali aniq tovarni topish qo\'shildi',
      'Ombor bo\'limida mahsulotni tahrirlash oynasida Kelish va Sotish narxlarini o\'zgartirish qo\'shildi',
      'Qo\'shish va Nakladnoy bo\'limlarida mahsulotning jami summasi (Miqdor × Kelish narxi) avtomatik chiqadigan bo\'ldi',
      'Chatbot birdaniga bir nechta mahsulot qo\'shish va narx/tahrirlashda har bir mahsulot uchun alohida tasdiq so\'raydigan bo\'ldi',
    ],
  },
  {
    id: '2026-12-01-0320',
    version: 'v1.8',
    commit: '2e79a5e',
    datetime: '2026-12-01 03:19',
    items: [
      'Tepaga scroll qilganda tasodifiy sahifa yangilanib ketishi tuzatildi: pull-to-refresh faqat sahifa tepasida to\'xtab turganda va yetarlicha tortilganda ("Qo\'yib yuboring — yangilanadi") ishlaydi',
    ],
  },
  {
    id: '2026-12-01-0310',
    version: 'v1.7',
    commit: '16025ed',
    datetime: '2026-12-01 03:10',
    items: [
      'Tungi rejim (Dark Mode) qo\'shildi — yuqori paneldagi quyosh/oy tugmasi orqali almashtiriladi va xotirada saqlanadi',
    ],
  },
  {
    id: '2026-12-01-0300',
    version: 'v1.6',
    commit: 'bc80231',
    datetime: '2026-12-01 03:00',
    items: [
      'Qo\'shish sahifasida mahsulotlar ro\'yxatga saqlanib, oxirida "Bitoga yuklash" tugmasi bilan bittada yuklanadigan bo\'ldi',
      'Yangi mahsulotda O\'lchov birligi bo\'sh va majburiy (required) qilindi',
      'Mavjudga qo\'shishda onChange qidiruv va shtrix-kod skaneri bilan tovarni darhol topish qo\'shildi',
      'Shtrix-kod skaneri tezlashtirildi (useBarCodeDetectorIfSupported, 25fps, EAN/UPC/Code128, doimiy kamera ID)',
      'Chatbotda 03700 muammosi tuzatildi va PLU tahlil qilib bo\'sh PLU tavsiya qilish yaxshilandi',
    ],
  },
  {
    id: '2026-11-30-0746',
    version: 'v1.5',
    commit: '4d393c4',
    datetime: '2026-11-30 07:46',
    items: [
      'Kategoriya va taminotchi filtrlarida 200 tagacha mahsulot PLU si bilan chiqadigan qilindi',
      'Kategoriyalar bo\'limiga "Faqat PLU" tugmasi qo\'shildi',
      'Bildirishnomalarda commit kodi, aniq vaqt va "O\'qilganlar" bo\'limi qo\'shildi',
    ],
  },
  {
    id: '2026-11-30-0743',
    version: 'v1.4',
    commit: '4d48942',
    datetime: '2026-11-30 07:43',
    items: [
      'Qo\'shish sahifasida Saqlash dan keyin kursor avtomatik yangi mahsulot nomiga o\'tadi',
      'Oxirgi qo\'shilgan mahsulotlar ro\'yxati Saqlash ostida ko\'rinib turadi',
    ],
  },
  {
    id: '2026-11-29-2328',
    version: 'v1.3',
    commit: 'f3dbe3f',
    datetime: '2026-11-29 23:28',
    items: [
      'Qo\'shish sahifasidagi Taminotchi ro\'yxati klaviatura ustiga (tepaga) ochiladigan qilindi',
      'AI Chat ga bugungi/kechagi/haftalik/oylik savdo hisoboti qo\'shildi (Naqd, Uzcard, Humo, Karta, QR uz)',
      'SearchSelect barcha bo\'limlarda 3 qatorli scroll va qidiruv bilan yangilandi',
      'AI Chat da spinner/jarayon animatsiyalari va yetishmayotgan maydonlarni so\'rash qo\'shildi',
    ],
  },
  {
    id: '2026-11-29-2239',
    version: 'v1.2',
    commit: '8e72668',
    datetime: '2026-11-29 22:39',
    items: [
      'PWA manifest, avtomatik yangilanish (Service Worker) va tepadan pastga tortib yangilash (Pull-to-Refresh)',
      'Sotish narxi (+10%..+30% ustama), Bito taminotchisi, PLU va SKU to\'liq chiqadigan qilindi',
      'Omborda yozish bilan (onChange) tezkor fuzzy qidiruv va kamera shtrix-kod skaneri',
    ],
  },
];
