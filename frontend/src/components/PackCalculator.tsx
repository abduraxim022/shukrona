import { useEffect, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { fmt } from '../api';
import { Input } from './ui/input';

interface Props {
  initialPackPrice?: number;
  showPackCount?: boolean;
  onApplyCost: (unitCost: number) => void;
  onApplyQty?: (totalQty: number) => void;
  resetKey?: number | string;
}

export default function PackCalculator({
  initialPackPrice = 0,
  showPackCount = true,
  onApplyCost,
  onApplyQty,
  resetKey,
}: Props) {
  const [open, setOpen] = useState(false);
  const [packPrice, setPackPrice] = useState('');
  const [perPack, setPerPack] = useState('');
  const [packCount, setPackCount] = useState('1');
  const [syncQty, setSyncQty] = useState(Boolean(onApplyQty && showPackCount));

  useEffect(() => {
    setOpen(false);
    setPackPrice('');
    setPerPack('');
    setPackCount('1');
  }, [resetKey]);

  function applyValues(rawPrice: string, rawPerPack: string, rawPackCount: string, nextSyncQty: boolean) {
    const p = parseFloat(rawPrice) || 0;
    const cnt = parseFloat(rawPerPack) || 0;
    const boxes = parseFloat(rawPackCount) || 0;
    if (p > 0 && cnt > 0) {
      const unitCost = Math.round((p / cnt) * 100) / 100;
      onApplyCost(unitCost);
    }
    if (nextSyncQty && showPackCount && onApplyQty && boxes > 0 && cnt > 0) {
      onApplyQty(Math.round(boxes * cnt * 1000) / 1000);
    }
  }

  function handleOpen() {
    const seed = !packPrice && initialPackPrice > 0 ? String(initialPackPrice) : packPrice;
    if (seed !== packPrice) setPackPrice(seed);
    setOpen(true);
    applyValues(seed, perPack, packCount, syncQty);
  }

  if (!open) {
    return (
      <div className="flex items-center">
        <button
          type="button"
          onClick={handleOpen}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 rounded-md border border-dashed border-zinc-300 dark:border-zinc-700 px-2.5 py-1 cursor-pointer transition-colors"
        >
          <Calculator className="h-3.5 w-3.5" />
          <span>Pachka / qutidan donaga hisoblash</span>
        </button>
      </div>
    );
  }

  const pNum = parseFloat(packPrice) || 0;
  const cntNum = parseFloat(perPack) || 0;
  const boxesNum = parseFloat(packCount) || 0;
  const unitCost = pNum > 0 && cntNum > 0 ? Math.round((pNum / cntNum) * 100) / 100 : 0;
  const totalUnits = boxesNum > 0 && cntNum > 0 ? Math.round(boxesNum * cntNum * 1000) / 1000 : 0;

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 p-2.5 flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
          <Calculator className="h-3.5 w-3.5" />
          <span>Pachka / qutidan donaga</span>
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
          aria-label="Yopish"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className={`grid gap-2 ${showPackCount ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <div>
          <label className="text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5 block">Pachka narxi</label>
          <Input
            type="number"
            placeholder="57000"
            value={packPrice}
            onChange={(e) => {
              const v = e.target.value;
              setPackPrice(v);
              applyValues(v, perPack, packCount, syncQty);
            }}
          />
        </div>
        <div>
          <label className="text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5 block">Ichida (dona)</label>
          <Input
            type="number"
            placeholder="50"
            value={perPack}
            onChange={(e) => {
              const v = e.target.value;
              setPerPack(v);
              applyValues(packPrice, v, packCount, syncQty);
            }}
          />
        </div>
        {showPackCount && (
          <div>
            <label className="text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5 block">Pachka soni</label>
            <Input
              type="number"
              placeholder="1"
              value={packCount}
              onChange={(e) => {
                const v = e.target.value;
                setPackCount(v);
                applyValues(packPrice, perPack, v, syncQty);
              }}
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {unitCost > 0 ? (
          <span className="font-medium text-emerald-700 dark:text-emerald-400">
            1 dona = {unitCost.toLocaleString('uz-UZ')} so&apos;m
            {showPackCount && totalUnits > 0 ? ` • Jami: ${totalUnits} dona (${fmt(totalUnits * unitCost)} so'm)` : ''}
          </span>
        ) : (
          <span className="text-zinc-400 dark:text-zinc-500">
            Narx va ichidagi dona sonini kiriting — kelish narxi avtomatik chiqadi
          </span>
        )}

        {showPackCount && onApplyQty && (
          <label className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncQty}
              onChange={(e) => {
                const next = e.target.checked;
                setSyncQty(next);
                applyValues(packPrice, perPack, packCount, next);
              }}
              className="rounded border-zinc-300 dark:border-zinc-700"
            />
            <span>Miqdorni donaga o&apos;tkazish</span>
          </label>
        )}
      </div>
    </div>
  );
}
