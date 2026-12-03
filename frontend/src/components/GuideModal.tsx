import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Camera,
  Check,
  Copy,
  FileText,
  Package,
  PlusCircle,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';

type SectionId = 'all' | 'warehouse' | 'invoice' | 'add' | 'dashboard' | 'chat' | 'scanner' | 'general';

interface GuideItem {
  title: string;
  desc: string;
  examples?: string[];
}

interface GuideSection {
  id: Exclude<SectionId, 'all'>;
  label: string;
  icon: typeof Package;
  items: GuideItem[];
}

const SECTIONS: GuideSection[] = [
  {
    id: 'warehouse',
    label: 'Ombor',
    icon: Package,
    items: [
      {
        title: 'Tezkor qidiruv, mahalliy kesh va skaner',
        desc: "Ilova ochilganida barcha mahsulotlar qurilmangiz xotirasiga (Tezkor kesh) yuklanadi — shuning uchun matn yoki shtrix-kod bo'yicha qidirish kutishsiz, darhol (0ms) chiqadi. Kamera tugmasi bilan shtrix-kod skanerini ochasiz. Yangi qo'shilgan tovarlar ko'rinishi uchun \"Yangilash\" tugmasini bosishingiz mumkin.",
      },
      {
        title: 'Kategoriyalar, Taminotchilar va PLU filtrlari',
        desc: "Yuqori tugmalar orqali kategoriya yoki taminotchi bo'yicha 200 tagacha mahsulotni barcha narxlari bilan ko'rasiz. Kategoriyalar ichida \"Faqat PLU\" tugmasi tarozi kodi bor mahsulotlarni ajratadi. \"PLU\" bo'limida esa oraliq (masalan 300 dan 400 gacha) yoki \"Oxirgi PLU lar\" ko'rinadi.",
      },
      {
        title: 'Mahsulot, qoldiq va narxlarni tahrirlash',
        desc: "Har bir mahsulotning o'ng burchagidagi qalam tugmasini bosib Nomi, PLU, Shtrix-kodi, Kategoriyasi, Ombordagi qoldig'i (masalan 7 ta o'rniga 5 ta qilish — Bito ga avtomatik chiqim/kirim hujjati yuboriladi), Kelish va Sotish narxini o'zgartira olasiz.",
      },
      {
        title: 'Bosh harfni katta qilish',
        desc: "Kategoriya yoki taminotchi ichidagi kichik harf bilan boshlangan barcha nomlarni bir tugma bilan avtomatik katta harfga keltiradi (avval ro'yxat ko'rsatilib tasdiq so'raladi).",
      },
    ],
  },
  {
    id: 'invoice',
    label: 'Nakladnoy',
    icon: FileText,
    items: [
      {
        title: 'Rasm yuklash va AI tahlil',
        desc: "\"Rasm tanlash\" tugmasini bosib faktura yoki nakladnoy rasmini yuklang. AI mahsulotlarni lotinchaga o'girib, miqdor va narxlarni o'qiydi hamda ombordagi o'xshash tovarlarga moslaydi.",
      },
      {
        title: 'Ombordan yaqin mahsulotlarni topish va Kirimlar tarixi',
        desc: "AI nakladnoyni o'qigach, har bir qatorda ombordagi eng yaqin mahsulotlar 1-bosishda tanlanadigan tugma sifatida chiqadi. \"Kirimlar tarixi\" bo'limida esa Bito.uz ga yuklangan oxirgi 30 ta kirim va ularning ichidagi tovarlarni ko'rasiz.",
      },
      {
        title: 'Jami summa, chegirma va kiritish',
        desc: "Har bir qatorda Miqdor × Kelish narxi avtomatik ko'rsatiladi. Yuqoridan taminotchi va chegirma (so'm) kiriting, ortiqcha qatorni \"Olib tashlash\" bilan chiqarib tashlang va pastdagi \"Bito.uz ga kiritish\" ni bosing.",
      },
    ],
  },
  {
    id: 'add',
    label: "Qo'shish",
    icon: PlusCircle,
    items: [
      {
        title: "Yangi mahsulot qo'shish (faqat dona va kg)",
        desc: "Mahsulot nomi va O'lchov birligi (dona yoki kg — boshida bo'sh turadi, 1 bosishda tanlaysiz) majburiy. Shtrix-kod, PLU, kategoriya, miqdor, kelish va sotish narxini kiriting.",
      },
      {
        title: "Mavjud mahsulotga qo'shish",
        desc: "Nom yozishingiz bilan mos tovarlar chiqadi yoki kamera tugmasi bilan shtrix-kodni skanerlang — tovar darhol tanlanib, joriy kelish va sotish narxlari avtomatik to'ldiriladi.",
      },
      {
        title: "Jami summa, pachkadan donaga bo'lish, aqlli tavsiyalar va saqlash",
        desc: "Kiritilgan barcha maydonlar qurilmada avtomatik saqlanib turadi — sahifa yangilansa yoki boshqa bo'limga o'tsangiz ham ma'lumot yo'qolmaydi. Agar tovar pachkada/qutida kelsa (masalan 57 000 so'm, ichida 50 dona), \"Pachka / qutidan donaga hisoblash\" tugmasini ochib yozing — 1 dona kelish narxi (1 140 so'm) va jami dona miqdori avtomatik to'ldiriladi. Yangi yoki mavjud mahsulot nomiga qarab bot darhol mos Kategoriya va Taminotchini 1-bosishda tavsiya qiladi.",
      },
    ],
  },
  {
    id: 'dashboard',
    label: 'Tahlil',
    icon: BarChart3,
    items: [
      {
        title: "Savdo, foyda va to'lovlar paneli",
        desc: "Bugun, Kecha, 7 kun va Shu oy kesimida jami savdo, sof foyda, cheklar soni, o'rtacha chek hamda Naqd/Karta tushumlarini ko'rsatadi.",
      },
      {
        title: 'Xodimlar, Kategoriyalar va Top tovarlar',
        desc: "Qaysi xodim qancha savdo qilgani, kategoriyalar ulushi va foyda marjasi, eng ko'p sotilgan, eng foydali va talab yuqori bo'lib zaxirasi tugayotgan tovarlar ro'yxatini kuzatasiz.",
      },
      {
        title: 'Muammoli tovarlar nazorati',
        desc: "Manfiy qoldiq, talab bor lekin qoldiq 0, zarar/foydasiz narx, narxi 0 bo'lgan yoki 14+ kundan beri sotilmayotgan tovarlarni alohida filtrlab ko'rsatadi.",
      },
    ],
  },
  {
    id: 'chat',
    label: 'AI Chat',
    icon: Bot,
    items: [
      {
        title: 'Suhbatlar arxivi va Yangi chat',
        desc: "Har bir suhbat avtomatik saqlanib boradi. Yuqoridagi \"Arxiv\" tugmasi orqali oldingi suhbatlarga qaytishingiz yoki \"Yangi chat\" bilan toza suhbat boshlashingiz mumkin.",
      },
      {
        title: 'Bito.uz dan jonli hisobot va tahlil sorash',
        desc: "Endi AI Chat dan to'g'ridan-to'g'ri xodimlar savdosi, muayyan kategoriya (masalan mevadan qancha savdo bo'ldi), muayyan tovar (nechta Pepsi sotildi), eng foydali va muammoli tovarlarni so'rashingiz mumkin.",
        examples: [
          'bugun xodimlar qancha savdo qildi',
          'mevadan haftada qancha savdo boldi',
          'bugun nechta pepsi sotildi',
          'qaysi tovarlar eng kop foyda keltirdi',
          'muammoli tovarlarni korsat',
        ],
      },
      {
        title: 'Savdo hisoboti (Naqd va Kartalar)',
        desc: "Kunlik, kechagi, haftalik yoki oylik jami savdo, sof foyda, cheklar soni va to'lov turlari (Naqd, Uzcard, Humo, Visa) bo'yicha hisobot beradi.",
        examples: [
          'bugun qancha savdo boldi',
          'kecha naqd va karta savdosi qancha boldi',
          'haftalik savdo hisoboti',
        ],
      },
      {
        title: "Qoldiq va narx so'rash",
        desc: "Ombordagi istalgan mahsulotning qoldig'i, kelish/sotish narxi va PLU kodini bilish uchun yozing.",
        examples: ['ca bruni nechta bor', '318 plu qaysi mahsulot'],
      },
      {
        title: "Birdaniga ko'p mahsulot narxini tahrirlash",
        desc: "Bir xabarda bir nechta mahsulot nomini yozib narx o'zgartirishingiz mumkin. Bot har bir mahsulot uchun eski va yangi narxni ko'rsatib alohida \"Tasdiqlayman\" / \"Bekor qilish\" kartalarini chiqaradi (xohlasangiz \"Barchasini tasdiqlash\" bosing).",
        examples: [
          'ca bruni, ca dark, snickers narxini 8999 qil',
          'non kelish narxini 3500 sotish 4500 qil',
        ],
      },
      {
        title: "Birdaniga bir nechta mahsulot qo'shish",
        desc: "Bitta yoki bir nechta tovarni miqdor va narxi bilan yozing. Narx, taminotchi yoki kategoriya yozilmagan bo'lsa, kartaning o'zidan tanlaysiz yoki \"O'tkazib yuborish\" bosasiz.",
        examples: [
          'olma 10 kg kelish 12000 sotish 15000, banan 5 kg 18000 dan qosh',
          'cola 1.5l 12 dona qosh',
        ],
      },
      {
        title: "Bo'sh PLU tahlili va biriktirish",
        desc: "Bot barcha band PLU larni tekshirib bo'sh raqamlarni tavsiya qiladi va tasdiqlashingiz bilan biriktiradi.",
        examples: [
          'avakadoga bosh plu qoyib ber',
          'olma va nok ga 300 400 orasida bosh plu qoy',
        ],
      },
      {
        title: 'Ovozli buyruq va barcha amallar (tasdiq bilan)',
        desc: "Yozish satri yonidagi mikrofon tugmasini bosib ovozli xabar yuborishingiz mumkin — AI o'zbekcha nutqni tushunib buyruqni bajaradi. Chatga qo'shish, ayirish, qoldiqni tahrirlash (7 -> 5), yangi mahsulot yaratish va o'chirish amallariga ruxsat berilgan, lekin har bir o'zgartirish oldin sizdan alohida tasdiq so'raydi.",
        examples: [
          'pepsi qoldigini 5 ta qil',
          'olmadan 3 kg ayir',
          'yangi tovar qosh: Mars 50gr 20 dona kelish 6000 sotish 8000',
          'oxirgi kirimlar tarixi',
        ],
      },
    ],
  },
  {
    id: 'scanner',
    label: 'Skaner',
    icon: Camera,
    items: [
      {
        title: 'Doimiy kamera ruxsati va orqa kamera',
        desc: "Brauzerda birinchi marta \"Ruxsat berish (Allow)\" bosilgach, ruxsat saqlanadi va skaner oxirgi ishlatilgan orqa kamerani avtomatik ochadi.",
      },
      {
        title: "Tez skanerlash, chiroq va AI o'qish",
        desc: "Shtrix-kodni ekrandagi ramkaga tuting. Qorong'i joyda yuqori o'ngdagi chiroq tugmasini yoqing. Agar shtrix-kod xira yoki yirtilgan bo'lsa, pastdagi \"Yoki rasmdan AI bilan o'qish\" orqali suratga oling.",
      },
    ],
  },
  {
    id: 'general',
    label: 'Umumiy',
    icon: Sparkles,
    items: [
      {
        title: "Tungi va Yorug' rejim (Dark Mode)",
        desc: "Yuqori paneldagi oy/quyosh tugmasi orqali ko'zga qulay tungi yoki kunduzgi rejimga o'tasiz — tanlov xotirada saqlanadi.",
      },
      {
        title: 'Yangilanishlar bildirishnomasi',
        desc: "Qo'ng'iroqcha tugmasida yangi qo'shilgan funksiyalar ro'yxati turadi (Yangi / O'qilganlar / Barchasi). \"O'qilgan deb belgilash\" bosilganda aniq soat va daqiqasi saqlanadi.",
      },
      {
        title: 'Sahifani yangilash',
        desc: "Yuqoridagi aylanuvchi tugmani bosing yoki sahifaning eng tepasida to'xtab turganda pastga yetarlicha torting (\"Qo'yib yuboring — yangilanadi\" yozuvi chiqqanda qo'yib yuboring).",
      },
    ],
  },
];

interface Props {
  onClose: () => void;
}

export default function GuideModal({ onClose }: Props) {
  const [section, setSection] = useState<SectionId>('all');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState('');

  const q = search.trim().toLowerCase();
  const visibleSections = SECTIONS.filter((sec) => section === 'all' || sec.id === section)
    .map((sec) => {
      if (!q) return sec;
      const items = sec.items.filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.desc.toLowerCase().includes(q) ||
          (it.examples || []).some((ex) => ex.toLowerCase().includes(q))
      );
      return { ...sec, items };
    })
    .filter((sec) => sec.items.length > 0);

  function copyExample(txt: string) {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopied(txt);
    setTimeout(() => setCopied((cur) => (cur === txt ? '' : cur)), 1400);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[88dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <BookOpen className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <span>Foydalanish qo'llanmasi</span>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="relative shrink-0">
          <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            placeholder="Qo'llanmadan qidirish (masalan: PLU, narx, skaner)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
          <Button
            variant={section === 'all' ? 'default' : 'outline'}
            size="sm"
            className="rounded-full shrink-0"
            onClick={() => setSection('all')}
          >
            Barchasi
          </Button>
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <Button
                key={s.id}
                variant={section === s.id ? 'default' : 'outline'}
                size="sm"
                className="rounded-full shrink-0"
                onClick={() => setSection(s.id)}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{s.label}</span>
              </Button>
            );
          })}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-0.5">
          {!visibleSections.length && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 p-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
              "{search}" bo'yicha ma'lumot topilmadi.
            </div>
          )}
          {visibleSections.map((sec) => {
            const Icon = sec.icon;
            return (
              <div
                key={sec.id}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 flex flex-col gap-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 border-b border-zinc-200 dark:border-zinc-800 pb-2">
                  <Icon className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                  <span>{sec.label}</span>
                </div>
                <div className="flex flex-col gap-2.5">
                  {sec.items.map((it, idx) => (
                    <div key={idx} className="flex flex-col gap-1 text-xs">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">{it.title}</div>
                      <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">{it.desc}</p>
                      {it.examples && it.examples.length > 0 && (
                        <div className="flex flex-col gap-1 mt-1">
                          {it.examples.map((ex, eIdx) => (
                            <button
                              key={eIdx}
                              type="button"
                              onClick={() => copyExample(ex)}
                              className="flex items-center justify-between gap-2 text-left rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <span className="truncate">"{ex}"</span>
                              {copied === ex ? (
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <Copy className="h-3 w-3 text-zinc-400 shrink-0" />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
