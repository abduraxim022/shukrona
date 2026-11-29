import { useRef, useState } from 'react';
import { Bot, Check, Send, X } from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type { ChatConfirm, ChatMessage, Product } from '../api';

export default function ChatbotTab() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'bot',
      text: 'Salom! Men Shukrona Taminot AI yordamchisiman. Ombordagi qoldiq, narx, PLU, qo\'shish, nom/kategoriya o\'zgartirish — xohlagan buyrug\'ingizni yozing. Har bir o\'zgartirishdan oldin sizdan tasdiq so\'rayman.',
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
      setMessages((prev) => [...prev, { role: 'bot', text: '❌ ' + e.message }]);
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
    'eng oxirgi qoshilgan plular',
    '300 dan 400 gacha plularni chiqar',
    'dudlangan maxsulotlardagi barchasini bosh harfi katta bolsin',
  ];

  return (
    <div className="col" style={{ height: 'calc(100dvh - 140px)', minHeight: 360 }}>
      <div className="row" style={{ overflowX: 'auto', paddingBottom: 2 }}>
        {quickPrompts.map((qp) => (
          <button key={qp} className="pill" onClick={() => sendMsg(qp)}>
            {qp}
          </button>
        ))}
      </div>

      <div
        className="card col"
        style={{ flex: 1, overflowY: 'auto', gap: 10, padding: 12, background: '#f1f5f9' }}
      >
        {messages.map((m, idx) => (
          <div
            key={idx}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '88%',
              background: m.role === 'user' ? '#10b981' : '#ffffff',
              color: m.role === 'user' ? '#ffffff' : 'var(--text)',
              border: m.role === 'user' ? 'none' : '1px solid var(--border)',
              borderRadius: 14,
              padding: '10px 13px',
            }}
          >
            <div className="row" style={{ gap: 5, marginBottom: 3 }}>
              {m.role === 'bot' && <Bot size={14} color="#10b981" />}
              <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>
                {m.role === 'user' ? 'Siz' : 'Shukrona AI'}
              </span>
            </div>

            <div style={{ whiteSpace: 'pre-line', fontSize: 14 }}>{m.text}</div>

            {m.products && m.products.length > 0 && (
              <div className="col" style={{ marginTop: 8, gap: 6 }}>
                {m.products.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      background: '#f8fafc',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: 8,
                      fontSize: 13,
                      color: 'var(--text)',
                    }}
                  >
                    <b>{p.name}</b> — 📊 <b>{p.stock} {p.unit}</b>
                    {p.plu ? ` | PLU: ${p.plu}` : ''}
                    {p.cost > 0 || p.sell > 0 ? ` | 💰 ${fmt(p.cost)} / 🏷 ${fmt(p.sell)}` : ''}
                    <div className="muted" style={{ fontSize: 11 }}>
                      📂 {p.category_name} • 🏭 {p.supplier_names.join(', ') || '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {m.confirm && (
              <div
                style={{
                  marginTop: 8,
                  padding: 10,
                  borderRadius: 10,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#0f172a',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: '#b45309' }}>⚠️ {m.confirm.title}</div>
                <div style={{ whiteSpace: 'pre-line', fontSize: 13, margin: '6px 0' }}>{m.confirm.details}</div>
                {m.confirm.resolved ? (
                  <div style={{ fontWeight: 600, fontSize: 13, color: '#047857' }}>{m.confirm.resolved}</div>
                ) : (
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => handleConfirm(idx, m.confirm!.id, true)}
                    >
                      <Check size={14} /> Ha, tasdiqlayman
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => handleConfirm(idx, m.confirm!.id, false)}
                    >
                      <X size={14} /> Bekor qilish
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="row">
        <input
          placeholder="Xabar yozing (masalan: omborda nechta non bor)..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
        />
        <button className="btn btn-primary" onClick={() => sendMsg()} disabled={sending}>
          <Send size={18} />
        </button>
      </div>
    </div>
  );
}
