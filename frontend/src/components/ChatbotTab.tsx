import { useRef, useState } from 'react';
import { AlertTriangle, Bot, Check, Loader2, Send, SkipForward, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { ChatAddDraft, ChatConfirm, ChatMessage, MetaData, Product, SalesReport } from '../api';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SearchSelect } from './ui/search-select';

interface Props {
  meta: MetaData;
}

export default function ChatbotTab({ meta }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'bot',
      text: "Salom. Ombordagi qoldiq, narx, PLU, qo'shish, o'chirish, nom yoki kategoriya o'zgartirish — xohlagan buyrug'ingizni yozing. Har bir o'zgartirishdan oldin ruxsat so'rayman.",
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [busyIdx, setBusyIdx] = useState<number | null>(null);
  const [lastProd, setLastProd] = useState<Product | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  function scrollToEnd() {
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  }

  async function sendMsg() {
    const txt = input.trim();
    if (!txt || sending) return;
    setInput('');

    const history = messages.slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.text}`);
    setMessages((prev) => [...prev, { role: 'user', text: txt }]);
    setSending(true);
    scrollToEnd();
    try {
      const res = await apiFetch<{
        reply: string;
        products?: Product[];
        last_product?: Product;
        confirm?: ChatConfirm;
        add_draft?: ChatAddDraft;
        report?: SalesReport;
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: txt, history, last_product: lastProd }),
      });
      if (res.last_product) setLastProd(res.last_product);
      setMessages((prev) => [
        ...prev,
        {
          role: 'bot',
          text: res.reply,
          products: res.products,
          confirm: res.confirm,
          add_draft: res.add_draft,
          report: res.report,
        },
      ]);
      scrollToEnd();
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: 'bot', text: e.message }]);
      scrollToEnd();
    } finally {
      setSending(false);
    }
  }

  async function handleConfirm(msgIdx: number, confirmId: string, approve: boolean) {
    setBusyIdx(msgIdx);
    try {
      const res = await apiFetch<{ reply: string }>('/api/chat/confirm', {
        method: 'POST',
        body: JSON.stringify({ confirm_id: confirmId, approve }),
      });
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIdx && m.confirm
            ? { ...m, confirm: { ...m.confirm, resolved: res.reply } }
            : m
        )
      );
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusyIdx(null);
    }
  }

  function updateDraft(msgIdx: number, patch: Partial<ChatAddDraft>) {
    setMessages((prev) =>
      prev.map((m, i) =>
        i === msgIdx && m.add_draft ? { ...m, add_draft: { ...m.add_draft, ...patch } } : m
      )
    );
  }

  function skipDraftField(msgIdx: number, field: keyof ChatAddDraft['missing']) {
    setMessages((prev) =>
      prev.map((m, i) =>
        i === msgIdx && m.add_draft
          ? {
              ...m,
              add_draft: {
                ...m.add_draft,
                missing: { ...m.add_draft.missing, [field]: false },
              },
            }
          : m
      )
    );
  }

  async function submitDraft(msgIdx: number, approve: boolean) {
    const draft = messages[msgIdx]?.add_draft;
    if (!draft) return;
    if (!approve) {
      updateDraft(msgIdx, { resolved: 'Bekor qilindi.' });
      return;
    }
    setBusyIdx(msgIdx);
    try {
      const res = await apiFetch<{ reply: string }>('/api/chat/confirm', {
        method: 'POST',
        body: JSON.stringify({ direct_add: draft }),
      });
      updateDraft(msgIdx, { resolved: res.reply });
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusyIdx(null);
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3 flex flex-col gap-2.5">
        {messages.map((m, idx) => {
          const isBusy = busyIdx === idx;
          return (
            <div
              key={idx}
              className={`max-w-[92%] sm:max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm ${
                m.role === 'user'
                  ? 'self-end bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-900'
                  : 'self-start bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1 text-[11px] font-medium opacity-60">
                {m.role === 'bot' && <Bot className="h-3.5 w-3.5" />}
                <span>{m.role === 'user' ? 'Siz' : 'Shukrona AI'}</span>
              </div>

              <div className="whitespace-pre-line leading-relaxed">{m.text}</div>

              {m.products && m.products.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-2">
                  {m.products.map((p) => (
                    <div key={p.id} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2.5 text-xs flex flex-col gap-1">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">{p.name}</div>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={p.stock > 0 ? 'success' : 'secondary'}>
                          Qoldiq: {p.stock} {p.unit}
                        </Badge>
                        {p.plu && <Badge variant="outline">PLU: {p.plu}</Badge>}
                        {p.barcode && <Badge variant="outline">{p.barcode}</Badge>}
                      </div>
                      <div className="text-zinc-600 dark:text-zinc-300">
                        Kelish: <b>{p.cost > 0 ? `${fmt(p.cost)} so'm` : '—'}</b> | Sotish:{' '}
                        <b>{p.sell > 0 ? `${fmt(p.sell)} so'm` : '—'}</b>
                      </div>
                      <div className="text-zinc-500 dark:text-zinc-400">
                        {p.category_name} • {p.supplier_names.join(', ') || "Taminotchi ko'rsatilmagan"}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {m.report && (
                <div className="mt-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 text-xs flex flex-col gap-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-zinc-400 dark:text-zinc-500 block">Jami savdo</span>
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{fmt(m.report.gross_sales)} so'm</span>
                    </div>
                    <div>
                      <span className="text-zinc-400 dark:text-zinc-500 block">Sof foyda</span>
                      <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{fmt(m.report.profit)} so'm</span>
                    </div>
                    <div>
                      <span className="text-zinc-400 dark:text-zinc-500 block">Cheklar soni</span>
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">{m.report.receipts} ta</span>
                    </div>
                    <div>
                      <span className="text-zinc-400 dark:text-zinc-500 block">O'rtacha chek</span>
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">{fmt(m.report.average_receipt)} so'm</span>
                    </div>
                  </div>
                  <div className="border-t border-zinc-200 dark:border-zinc-800 pt-2 flex flex-col gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">To'lov turlari bo'yicha</span>
                    {m.report.payment_methods.map((pm) => (
                      <div key={pm.name} className="flex items-center justify-between">
                        <span className="text-zinc-700 dark:text-zinc-300 font-medium">{pm.name}</span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{fmt(pm.gross_sales)} so'm</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Interactive partial/missing fields wizard for add_stock */}
              {m.add_draft && (
                <div className="mt-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 text-zinc-900 dark:text-zinc-100 flex flex-col gap-2.5">
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="success">{m.add_draft.name} (+{m.add_draft.qty} {m.add_draft.unit})</Badge>
                    {!m.add_draft.missing.supplier && (
                      <Badge variant="outline">Taminotchi: {m.add_draft.sup_name}</Badge>
                    )}
                    {!m.add_draft.missing.category && (
                      <Badge variant="outline">Kategoriya: {m.add_draft.cat_name}</Badge>
                    )}
                  </div>

                  {m.add_draft.resolved ? (
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{m.add_draft.resolved}</div>
                  ) : (
                    <>
                      {m.add_draft.missing.cost && (
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Kelish narxi (so'm)</span>
                            <button
                              type="button"
                              onClick={() => skipDraftField(idx, 'cost')}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                            </button>
                          </div>
                          <Input
                            type="number"
                            placeholder="Narxni kiriting..."
                            value={m.add_draft.cost || ''}
                            onChange={(e) => updateDraft(idx, { cost: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                          />
                        </div>
                      )}

                      {m.add_draft.missing.sell && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Sotish narxi (so'm)</span>
                            <button
                              type="button"
                              onClick={() => skipDraftField(idx, 'sell')}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                            </button>
                          </div>
                          <Input
                            type="number"
                            placeholder="Narxni kiriting..."
                            value={m.add_draft.sell || ''}
                            onChange={(e) => updateDraft(idx, { sell: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                          />
                          {m.add_draft.cost > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {[10, 15, 20, 25, 30].map((pct) => {
                                const v = Math.round((m.add_draft!.cost * (1 + pct / 100)) / 100) * 100;
                                return (
                                  <Button
                                    key={pct}
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    onClick={() => updateDraft(idx, { sell: v })}
                                  >
                                    +{pct}% ({fmt(v)})
                                  </Button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {m.add_draft.missing.supplier && (
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Taminotchi</span>
                            <button
                              type="button"
                              onClick={() => skipDraftField(idx, 'supplier')}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                            </button>
                          </div>
                          <SearchSelect
                            value={m.add_draft.sup_id}
                            onChange={(val) => {
                              const label = val === 'none' ? 'Taminotchisiz' : (meta.suppliers.find((s) => s.id === val)?.name || '');
                              updateDraft(idx, { sup_id: val, sup_name: label });
                            }}
                            emptyOption={{ value: 'none', label: 'Taminotchisiz' }}
                            options={meta.suppliers.map((s) => ({ value: s.id, label: s.name }))}
                            searchPlaceholder="Taminotchi qidirish..."
                          />
                        </div>
                      )}

                      {m.add_draft.missing.category && (
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Kategoriya</span>
                            <button
                              type="button"
                              onClick={() => skipDraftField(idx, 'category')}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                            </button>
                          </div>
                          <SearchSelect
                            value={m.add_draft.cat_id}
                            onChange={(val) => {
                              const label = val ? (meta.categories.find((c) => c.id === val)?.name || '') : 'Kategoriyasiz';
                              updateDraft(idx, { cat_id: val, cat_name: label });
                            }}
                            emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                            options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                            searchPlaceholder="Kategoriya qidirish..."
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button size="sm" disabled={isBusy} onClick={() => submitDraft(idx, true)}>
                          {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          <span>{isBusy ? 'Bajarilmoqda...' : 'Tasdiqlayman'}</span>
                        </Button>
                        <Button variant="destructive" size="sm" disabled={isBusy} onClick={() => submitDraft(idx, false)}>
                          <X className="h-3.5 w-3.5" /> Bekor qilish
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {m.confirm && (
                <div className="mt-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-zinc-900 dark:text-zinc-100">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>{m.confirm.title}</span>
                  </div>
                  <div className="whitespace-pre-line text-xs text-zinc-700 dark:text-zinc-300 my-1.5">{m.confirm.details}</div>
                  {m.confirm.resolved ? (
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{m.confirm.resolved}</div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleConfirm(idx, m.confirm!.id, true)}
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        <span>{isBusy ? 'Bajarilmoqda...' : 'Tasdiqlayman'}</span>
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleConfirm(idx, m.confirm!.id, false)}
                      >
                        <X className="h-3.5 w-3.5" /> Bekor qilish
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {sending && (
          <div className="self-start rounded-xl px-3.5 py-2.5 text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-900 dark:text-zinc-100" />
            <span className="animate-pulse">Buyruq bajarilmoqda...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="flex items-center gap-2">
        <Input
          placeholder="Buyruq yozing..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
          disabled={sending}
        />
        <Button size="icon" onClick={sendMsg} disabled={sending}>
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}
