export interface ChangelogEntry {
  version: string;
  date: string;
  items: string[];
}

export const LATEST_VERSION = 'f3dbe3f';

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '2026-11-29 (So\'nggi)',
    date: 'Bugun',
    items: [
      'Qo\'shish sahifasidagi Taminotchi ro\'yxati klaviatura ustiga (tepaga) ochiladigan qilindi',
      'AI Chat ga bugungi/kechagi/haftalik/oylik savdo hisoboti qo\'shildi (Naqd, Uzcard, Humo, Karta, QR uz)',
      'SearchSelect barcha bo\'limlarda 3 qatorli scroll va qidiruv bilan yangilandi',
      'AI Chat da spinner/jarayon animatsiyalari va yetishmayotgan maydonlarni so\'rash qo\'shildi',
      'PWA manifest, avtomatik yangilanish (Service Worker) va tepadan pastga tortib yangilash (Pull-to-Refresh)',
      'Sotish narxi (+10%..+30% ustama), Bito taminotchisi, PLU va SKU to\'liq chiqadigan qilindi',
      'Omborda yozish bilan (onChange) tezkor fuzzy qidiruv va kamera shtrix-kod skaneri',
    ],
  },
];
