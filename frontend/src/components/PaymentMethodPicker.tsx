import { Banknote, CreditCard } from 'lucide-react';
import { fmt } from '../api';
import type { MetaData } from '../api';
import { suggestionChipClass } from '../lib/utils';
import { Input } from './ui/input';

interface Props {
  meta: MetaData;
  paymentMethodId: string;
  onPaymentMethodChange: (id: string) => void;
  cashboxId: string;
  onCashboxChange: (id: string) => void;
  paidAmount: string;
  onPaidAmountChange: (val: string) => void;
  totalAmount: number;
}

export default function PaymentMethodPicker({
  meta,
  paymentMethodId,
  onPaymentMethodChange,
  cashboxId,
  onCashboxChange,
  paidAmount,
  onPaidAmountChange,
  totalAmount,
}: Props) {
  const methods = meta.payment_methods || [];
  const cashboxes = meta.cashboxes || [];
  const isPaying = Boolean(paymentMethodId && paymentMethodId !== 'none');

  if (!methods.length) return null;

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          <CreditCard className="h-3.5 w-3.5" />
          <span>To'lov turi (ixtiyoriy)</span>
        </span>
        {isPaying && totalAmount > 0 && (
          <button
            type="button"
            onClick={() => onPaidAmountChange(String(Math.round(totalAmount)))}
            className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            To'liq: {fmt(totalAmount)} so'm
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => {
            onPaymentMethodChange('none');
            onPaidAmountChange('');
          }}
          className={suggestionChipClass(!isPaying)}
        >
          Nasiya (to'lovsiz)
        </button>
        {methods.map((pm) => {
          const active = paymentMethodId === pm.id;
          return (
            <button
              key={pm.id}
              type="button"
              onClick={() => {
                onPaymentMethodChange(pm.id);
                if (!cashboxId && cashboxes[0]?.id) onCashboxChange(cashboxes[0].id);
                if (!paidAmount && totalAmount > 0) onPaidAmountChange(String(Math.round(totalAmount)));
              }}
              className={suggestionChipClass(active)}
            >
              {pm.type === 'cash' ? <Banknote className="h-3 w-3 inline mr-1" /> : <CreditCard className="h-3 w-3 inline mr-1" />}
              {pm.name}
            </button>
          );
        })}
      </div>

      {isPaying && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">To'lanadigan summa (so'm)</label>
            <Input
              type="number"
              inputMode="numeric"
              placeholder={totalAmount > 0 ? String(Math.round(totalAmount)) : 'Summa...'}
              value={paidAmount}
              onChange={(e) => onPaidAmountChange(e.target.value)}
            />
          </div>
          {cashboxes.length > 0 && (
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Kassa</label>
              <select
                value={cashboxId || cashboxes[0]?.id || ''}
                onChange={(e) => onCashboxChange(e.target.value)}
                className="w-full h-9 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                {cashboxes.map((cb) => (
                  <option key={cb.id} value={cb.id}>
                    {cb.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
