export interface ChangelogEntry {
  id: string;
  version: string;
  commit: string;
  datetime: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-02-2210',
    version: 'v1.14',
    commit: 'latest',
    datetime: '2026-12-02 22:10',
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
    commit: 'latest',
    datetime: '2026-12-02 21:50',
    items: [
      'Bito.uz ga bittada yuklash barqarorlashtirildi: takroriy mahsulotlar birlashtiriladi, SKU to\'qnashuvlari avtomatik hal qilinadi va partiya xatosida qolgan tovarlar ham yuklanadi',
      'Kesh yangilanishi to\'liq tuzatildi: yangi qo\'shilgan yoki yangilangan mahsulotlar darhol Bito dan qayta o\'qilib Ombor va Qo\'shish qidiruvlarida darhol ko\'rinadi',
    ],
  },
  {
    id: '2026-12-02-1440',
    version: 'v1.12',
    commit: 'latest',
    datetime: '2026-12-02 14:40',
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
    commit: 'latest',
    datetime: '2026-12-02 08:35',
    items: [
      'Katta CRM tizimlardagi kabi qurilma xotirasida (IndexedDB) mahalliy katalog keshi yoqildi — ilova ochilganda barcha tovarlar yuklanib olinadi',
      'Ombor, Qo\'shish va Nakladnoy bo\'limlarida oddiy matn hamda shtrix-kod skaneri orqali qidiruv kutishsiz, darhol chiqadigan bo\'ldi',
    ],
  },
  {
    id: '2026-12-02-0825',
    version: 'v1.10',
    commit: 'latest',
    datetime: '2026-12-02 08:25',
    items: [
      'Yuqori panelga "Foydalanish qo\'llanmasi" (kitobcha ikonkasi) qo\'shildi — barcha bo\'limlar, qidiruv va AI Chat namuna buyruqlarini nusxalash imkoniyati bilan',
    ],
  },
  {
    id: '2026-12-02-0820',
    version: 'v1.9',
    commit: 'latest',
    datetime: '2026-12-02 08:20',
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
    commit: 'latest',
    datetime: '2026-12-01 03:20',
    items: [
      'Tepaga scroll qilganda tasodifiy sahifa yangilanib ketishi tuzatildi: pull-to-refresh faqat sahifa tepasida to\'xtab turganda va yetarlicha tortilganda ("Qo\'yib yuboring — yangilanadi") ishlaydi',
    ],
  },
  {
    id: '2026-12-01-0310',
    version: 'v1.7',
    commit: 'latest',
    datetime: '2026-12-01 03:10',
    items: [
      'Tungi rejim (Dark Mode) qo\'shildi — yuqori paneldagi quyosh/oy tugmasi orqali almashtiriladi va xotirada saqlanadi',
    ],
  },
  {
    id: '2026-12-01-0300',
    version: 'v1.6',
    commit: 'latest',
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
