export interface ChangelogEntry {
  id: string;
  version: string;
  datetime: string;
  items: string[];
}

export const LATEST_VERSION = '2026-11-30-0743';

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-11-30-0743',
    version: 'v1.4',
    datetime: '2026-11-30 07:43',
    items: [
      'Bildirishnomalarga aniq sana/vaqt va "O\'qilgan deb belgilash" holati qo\'shildi',
      'Qo\'shish sahifasida Saqlash dan keyin kursor avtomatik yangi mahsulot nomiga o\'tadi va oxirgi qo\'shilganlar ro\'yxati ko\'rinib turadi',
    ],
  },
  {
    id: '2026-11-29-2328',
    version: 'v1.3',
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
    datetime: '2026-11-29 22:39',
    items: [
      'PWA manifest, avtomatik yangilanish (Service Worker) va tepadan pastga tortib yangilash (Pull-to-Refresh)',
      'Sotish narxi (+10%..+30% ustama), Bito taminotchisi, PLU va SKU to\'liq chiqadigan qilindi',
      'Omborda yozish bilan (onChange) tezkor fuzzy qidiruv va kamera shtrix-kod skaneri',
    ],
  },
];
