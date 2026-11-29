import { useRef, useState } from 'react';
import { AlertTriangle, Bot, Check, Send, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { ChatConfirm, ChatMessage, Product } from '../api';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

export default function ChatbotTab() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'bot',
      text: "Salom. Ombordagi qoldiq, narx, PLU, qo'shish, o'chirish, nom yoki kategoriya o'zgartirish — xohlagan buyrug'ingizni yozing. Har bir o'zgartirishdan oldin ruxsat so'rayman.",
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [lastProd, setLastProd] = useState<Product | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  async function sendMsg(textOverride?: string) {
    const txt = (textOverride ?? input).trim();
    if (!txt || sending) return;
    if (!textOverride) setInput('');

    const history = messages.slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.text}`);
    setMessages((prev) => [...prev, { role: 'user', text: txt }]);
    setSending(true);
    try {
      const res = await apiFetch<{
        reply: string;
        products?: Product[];
        last_product?: Product;
        confirm?: ChatConfirm;
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: txt, history, last_product: lastProd }),
      });
      if (res.last_product) setLastProd(res.last_product);
      setMessages((prev) => [
        ...prev,
        { role: 'bot', text: res.reply, products: res.products, confirm: res.confirm },
      ]);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: 'bot', text: e.message }]);
    } finally {
      setSending(false);
    }
  }

  async function handleConfirm(msgIdx: number, confirmId: string, approve: boolean) {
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
    }
  }

  const quickPrompts = [
    'omborda nechta non bor',
    'eng oxirgi qoshilgan plular',
    '300 dan 400 gacha plular',
  ];

  return (
    <div className="flex flex-col gap-2.5 h-[calc(100dvh-146px)] min-h-[360px]">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {quickPrompts.map((qp) => (
          <Button
            key={qp}
            variant="outline"
            size="sm"
            className="rounded-full shrink-0 text-xs"
            onClick={() => sendMsg(qp)}
          >
            {qp}
          </Button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 flex flex-col gap-2.5">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm ${
              m.role === 'user'
                ? 'self-end bg-zinc-900 text-zinc-50'
                : 'self-start bg-white border border-zinc-200 text-zinc-900'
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
                  <div key={p.id} className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-xs flex flex-col gap-1">
                    <div className="font-semibold text-zinc-900">{p.name}</div>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={p.stock > 0 ? 'success' : 'secondary'}>
                        Qoldiq: {p.stock} {p.unit}
                      </Badge>
                      {p.plu && <Badge variant="outline">PLU: {p.plu}</Badge>}
                      {p.barcode && <Badge variant="outline">{p.barcode}</Badge>}
                    </div>
                    <div className="text-zinc-600">
                      Kelish: <b>{p.cost > 0 ? `${fmt(p.cost)} so'm` : '—'}</b> | Sotish:{' '}
                      <b>{p.sell > 0 ? `${fmt(p.sell)} so'm` : '—'}</b>
                    </div>
                    <div className="text-zinc-500">
                      {p.category_name} • {p.supplier_names.join(', ') || "Taminotchi ko'rsatilmagan"}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {m.confirm && (
              <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-zinc-900">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{m.confirm.title}</span>
                </div>
                <div className="whitespace-pre-line text-xs text-zinc-700 my-1.5">{m.confirm.details}</div>
                {m.confirm.resolved ? (
                  <div className="text-xs font-semibold text-emerald-700">{m.confirm.resolved}</div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => handleConfirm(idx, m.confirm!.id, true)}>
                      <Check className="h-3.5 w-3.5" /> Tasdiqlayman
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => handleConfirm(idx, m.confirm!.id, false)}>
                      <X className="h-3.5 w-3.5" /> Bekor qilish
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="flex items-center gap-2">
        <Input
          placeholder="Buyruq yozing..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
        />
        <Button size="icon" onClick={() => sendMsg()} disabled={sending}>
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
