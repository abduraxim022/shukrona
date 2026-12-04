import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Check,
  CheckCheck,
  History,
  Loader2,
  MessageSquarePlus,
  Mic,
  Send,
  SkipForward,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, fmt } from '../api';
import type {
  AnalyticsRow,
  ChatAddDraft,
  ChatConfirm,
  ChatMessage,
  DashboardData,
  MetaData,
  Product,
  SalesReport,
} from '../api';
import { mergeCatalogProducts, removeCatalogProduct, syncCatalog } from '../catalog';
import { isKgUnitObj } from '../lib/utils';
import { toast } from '../toast';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SearchSelect } from './ui/search-select';
import PluField from './PluField';

interface Props {
  meta: MetaData;
  onOpenDashboard?: () => void;
  onRefreshMeta?: () => void;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  lastProd: Product | null;
}

const ARCHIVE_KEY = 'shukrona_chat_archive_v1';
const ACTIVE_CHAT_KEY = 'shukrona_chat_active_id_v1';

const WELCOME_MSG: ChatMessage = {
  role: 'bot',
  text: "Salom. Ombor qoldig'i, narx/PLU tahrirlash, birdaniga mahsulot qo'shish hamda Bito savdo hisobotlari (xodimlar, kategoriyalar, eng foydali va muammoli tovarlar) bo'yicha istalgan savol yoki buyruq yozing.",
};

const QUICK_PROMPTS = [
  'Bugungi savdo hisoboti',
  'Oxirgi kirimlar tarixi',
  'Xodimlar haqida hisobot',
  'Eng kop foyda keltiradigan tovarlar',
  'Muammoli tovarlarni korsat',
];

function makeSessionId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function loadSessions(): ChatSession[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ARCHIVE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveSessions(list: ChatSession[]): void {
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // Ignore storage quota exceeded by trimming oldest sessions
    try {
      localStorage.setItem(ARCHIVE_KEY, JSON.stringify(list.slice(0, 15)));
    } catch {
      // Ignore
    }
  }
}

function formatArchiveTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ChatbotTab({ meta, onOpenDashboard, onRefreshMeta }: Props) {
  const [sessions, setSessions] = useState<ChatSession[]>(loadSessions);
  const [activeId, setActiveId] = useState<string>(() => {
    const storedId = localStorage.getItem(ACTIVE_CHAT_KEY) || '';
    const existing = loadSessions().find((s) => s.id === storedId);
    return existing ? existing.id : makeSessionId();
  });
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const storedId = localStorage.getItem(ACTIVE_CHAT_KEY) || '';
    const existing = loadSessions().find((s) => s.id === storedId);
    return existing?.messages?.length ? existing.messages : [WELCOME_MSG];
  });
  const [lastProd, setLastProd] = useState<Product | null>(() => {
    const storedId = localStorage.getItem(ACTIVE_CHAT_KEY) || '';
    const existing = loadSessions().find((s) => s.id === storedId);
    return existing?.lastProd || null;
  });

  const [showArchive, setShowArchive] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);
  const recCancelledRef = useRef(false);
  const recTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(ACTIVE_CHAT_KEY, activeId);
  }, [activeId]);

  useEffect(() => {
    const hasUserMsg = messages.some((m) => m.role === 'user');
    if (!hasUserMsg) return;
    const firstUser = messages.find((m) => m.role === 'user')?.text?.trim() || 'Suhbat';
    const title = firstUser.length > 46 ? firstUser.slice(0, 46) + '...' : firstUser;

    setSessions((prev) => {
      const rest = prev.filter((s) => s.id !== activeId);
      const next: ChatSession[] = [
        { id: activeId, title, updatedAt: Date.now(), messages: messages.slice(-60), lastProd },
        ...rest,
      ].slice(0, 40);
      saveSessions(next);
      return next;
    });
  }, [messages, lastProd, activeId]);

  function startNewChat() {
    setActiveId(makeSessionId());
    setMessages([WELCOME_MSG]);
    setLastProd(null);
    setShowArchive(false);
  }

  function openSession(s: ChatSession) {
    setActiveId(s.id);
    setMessages(s.messages.length ? s.messages : [WELCOME_MSG]);
    setLastProd(s.lastProd || null);
    setShowArchive(false);
    scrollToEnd();
  }

  function deleteSession(id: string) {
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    saveSessions(next);
    if (id === activeId) {
      if (next.length > 0) {
        openSession(next[0]);
      } else {
        startNewChat();
      }
    }
    toast.info("Suhbat o'chirildi");
  }

  function scrollToEnd() {
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  }

  async function sendMsg(overrideText?: string) {
    const txt = (overrideText ?? input).trim();
    if (!txt || sending) return;
    if (!overrideText) setInput('');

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
        confirms?: ChatConfirm[];
        add_draft?: ChatAddDraft;
        add_drafts?: ChatAddDraft[];
        report?: SalesReport;
        analytics_rows?: AnalyticsRow[];
        dashboard_preview?: DashboardData;
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: txt, history, last_product: lastProd }),
      });
      if (res.last_product) setLastProd(res.last_product);
      const confirms = res.confirms?.length ? res.confirms : (res.confirm ? [res.confirm] : undefined);
      const addDrafts = res.add_drafts?.length ? res.add_drafts : (res.add_draft ? [res.add_draft] : undefined);
      setMessages((prev) => [
        ...prev,
        {
          role: 'bot',
          text: res.reply,
          products: res.products,
          confirms,
          add_drafts: addDrafts,
          report: res.report,
          analytics_rows: res.analytics_rows,
          dashboard_preview: res.dashboard_preview,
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

  async function startVoice() {
    if (sending || recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error("Ovoz yozish qo'llab-quvvatlanmaydi");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      recChunksRef.current = [];
      recCancelledRef.current = false;
      recStreamRef.current = stream;
      recRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        recStreamRef.current = null;
        recRef.current = null;
        setRecording(false);
        setRecSec(0);

        if (recCancelledRef.current || !recChunksRef.current.length) return;
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(recChunksRef.current, { type });

        const history = messages.slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.text}`);
        const fd = new FormData();
        fd.append('audio', blob, `voice.${ext}`);
        fd.append('history', JSON.stringify(history));
        if (lastProd) fd.append('last_product', JSON.stringify(lastProd));

        setSending(true);
        scrollToEnd();
        try {
          const res = await apiFetch<{
            transcript?: string;
            reply: string;
            products?: Product[];
            last_product?: Product;
            confirm?: ChatConfirm;
            confirms?: ChatConfirm[];
            add_draft?: ChatAddDraft;
            add_drafts?: ChatAddDraft[];
            report?: SalesReport;
            analytics_rows?: AnalyticsRow[];
            dashboard_preview?: DashboardData;
          }>('/api/chat/voice', { method: 'POST', body: fd });
          if (res.last_product) setLastProd(res.last_product);
          const confirms = res.confirms?.length ? res.confirms : (res.confirm ? [res.confirm] : undefined);
          const addDrafts = res.add_drafts?.length ? res.add_drafts : (res.add_draft ? [res.add_draft] : undefined);
          setMessages((prev) => [
            ...prev,
            { role: 'user', text: res.transcript || '(Ovozli xabar)' },
            {
              role: 'bot',
              text: res.reply,
              products: res.products,
              confirms,
              add_drafts: addDrafts,
              report: res.report,
              analytics_rows: res.analytics_rows,
              dashboard_preview: res.dashboard_preview,
            },
          ]);
          scrollToEnd();
        } catch (e: any) {
          toast.error('Ovozli buyruqda xato', e.message);
        } finally {
          setSending(false);
        }
      };

      recorder.start();
      setRecording(true);
      setRecSec(0);
      recTimerRef.current = window.setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch {
      toast.error('Mikrofon ruxsati berilmadi');
    }
  }

  function stopVoice(cancel = false) {
    recCancelledRef.current = cancel;
    if (recRef.current && recRef.current.state !== 'inactive') {
      recRef.current.stop();
    } else {
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
      setRecording(false);
      setRecSec(0);
    }
  }

  async function handleConfirm(msgIdx: number, confirmId: string, approve: boolean) {
    setBusyKey(confirmId);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        reply: string;
        updated_products?: Product[];
        deleted_id?: string;
        meta_updated?: boolean;
        catalog_version?: string;
      }>('/api/chat/confirm', {
        method: 'POST',
        body: JSON.stringify({ confirm_id: confirmId, approve }),
      });
      setMessages((prev) =>
        prev.map((m, i) => {
          if (i !== msgIdx) return m;
          const list = m.confirms || (m.confirm ? [m.confirm] : []);
          return {
            ...m,
            confirms: list.map((c) => (c.id === confirmId ? { ...c, resolved: res.reply } : c)),
          };
        })
      );
      if (approve) {
        if (res.ok === false) toast.error('Tasdiqlanmadi', res.reply);
        else toast.success('Bajarildi', res.reply);
        if (res.updated_products?.length) mergeCatalogProducts(res.updated_products, res.catalog_version);
        if (res.deleted_id) removeCatalogProduct(res.deleted_id, res.catalog_version);
        if (res.meta_updated) onRefreshMeta?.();
        syncCatalog(false);
      } else {
        toast.info('Bekor qilindi');
      }
    } catch (e: any) {
      toast.error('Xato yuz berdi', e.message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmAll(msgIdx: number, list: ChatConfirm[]) {
    const pending = list.filter((c) => !c.resolved);
    for (const c of pending) {
      await handleConfirm(msgIdx, c.id, true);
    }
  }

  function updateDraft(msgIdx: number, draftIdx: number, patch: Partial<ChatAddDraft>) {
    setMessages((prev) =>
      prev.map((m, i) => {
        if (i !== msgIdx) return m;
        const list = m.add_drafts || (m.add_draft ? [m.add_draft] : []);
        return {
          ...m,
          add_drafts: list.map((d, j) => (j === draftIdx ? { ...d, ...patch } : d)),
        };
      })
    );
  }

  function skipDraftField(msgIdx: number, draftIdx: number, field: keyof ChatAddDraft['missing']) {
    setMessages((prev) =>
      prev.map((m, i) => {
        if (i !== msgIdx) return m;
        const list = m.add_drafts || (m.add_draft ? [m.add_draft] : []);
        return {
          ...m,
          add_drafts: list.map((d, j) =>
            j === draftIdx ? { ...d, missing: { ...d.missing, [field]: false } } : d
          ),
        };
      })
    );
  }

  async function submitDraft(msgIdx: number, draftIdx: number, approve: boolean): Promise<boolean> {
    const m = messages[msgIdx];
    const list = m?.add_drafts || (m?.add_draft ? [m.add_draft] : []);
    const draft = list[draftIdx];
    if (!draft) return false;
    if (!approve) {
      updateDraft(msgIdx, draftIdx, { resolved: 'Bekor qilindi.' });
      return true;
    }
    if (draft.is_new && !draft.name.trim()) {
      toast.error('Nom kiritilmadi', 'Yangi mahsulot nomini kiriting.');
      return false;
    }
    if (!draft.is_new && (!Number.isFinite(Number(draft.qty)) || Number(draft.qty) <= 0)) {
      toast.error('Miqdor kiritilmadi', `"${draft.name}" uchun miqdorni 0 dan katta kiriting.`);
      return false;
    }
    const key = `draft-${msgIdx}-${draftIdx}`;
    setBusyKey(key);
    try {
      const res = await apiFetch<{
        reply: string;
        updated_products?: Product[];
        catalog_version?: string;
      }>('/api/chat/confirm', {
        method: 'POST',
        body: JSON.stringify({ direct_add: draft }),
      });
      updateDraft(msgIdx, draftIdx, { resolved: res.reply });
      toast.success("Qo'shildi", res.reply);
      if (res.updated_products?.length) mergeCatalogProducts(res.updated_products, res.catalog_version);
      syncCatalog(false);
      return true;
    } catch (e: any) {
      toast.error('Xato yuz berdi', e.message);
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function submitAllDrafts(msgIdx: number, list: ChatAddDraft[]) {
    const pending = list
      .map((d, dIdx) => ({ d, dIdx }))
      .filter(({ d }) => !d.resolved);
    if (!pending.length) return;
    for (const { d } of pending) {
      if (d.is_new && !d.name.trim()) {
        toast.error('Nom kiritilmadi', 'Barcha yangi mahsulot nomlarini kiriting.');
        return;
      }
      if (!d.is_new && (!Number.isFinite(Number(d.qty)) || Number(d.qty) <= 0)) {
        toast.error('Miqdor kiritilmadi', `"${d.name}" uchun miqdorni 0 dan katta kiriting.`);
        return;
      }
    }
    setBusyKey(`draft-all-${msgIdx}`);
    try {
      const res = await apiFetch<{
        reply: string;
        results?: { idx: number; reply: string }[];
        updated_products?: Product[];
        catalog_version?: string;
      }>('/api/chat/confirm', {
        method: 'POST',
        body: JSON.stringify({
          direct_add_batch: pending.map(({ d, dIdx }) => ({ idx: dIdx, ...d })),
        }),
      });
      const replyMap = new Map((res.results || []).map((r) => [r.idx, r.reply]));
      setMessages((prev) =>
        prev.map((m, i) => {
          if (i !== msgIdx) return m;
          const dList = m.add_drafts || (m.add_draft ? [m.add_draft] : []);
          return {
            ...m,
            add_drafts: dList.map((d, j) => (replyMap.has(j) ? { ...d, resolved: replyMap.get(j) } : d)),
          };
        })
      );
      toast.success('Barchasi bittada saqlandi', res.reply);
      if (res.updated_products?.length) mergeCatalogProducts(res.updated_products, res.catalog_version);
      syncCatalog(false);
    } catch (e: any) {
      toast.error('Xato yuz berdi', e.message);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setShowArchive(true)}>
            <History className="h-3.5 w-3.5" />
            <span>Arxiv ({sessions.length})</span>
          </Button>
          <Button variant="outline" size="sm" onClick={startNewChat}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>Yangi chat</span>
          </Button>
        </div>
        {onOpenDashboard && (
          <Button variant="ghost" size="sm" onClick={onOpenDashboard}>
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Tahlil</span>
          </Button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3 flex flex-col gap-2.5">
        {messages.map((m, idx) => {
          const draftList = m.add_drafts || (m.add_draft ? [m.add_draft] : []);
          const confirmList = m.confirms || (m.confirm ? [m.confirm] : []);
          const unresolvedConfirms = confirmList.filter((c) => !c.resolved);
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

              {m.analytics_rows && m.analytics_rows.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 divide-y divide-zinc-200/70 dark:divide-zinc-800 text-xs">
                  {m.analytics_rows.map((row, rIdx) => (
                    <div key={rIdx} className="px-2.5 py-2 flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100 leading-snug break-words">
                          {rIdx + 1}. {row.name}
                        </span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right">
                          {row.value}
                        </span>
                      </div>
                      {row.sub && (
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug break-words">{row.sub}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {m.dashboard_preview && onOpenDashboard && (
                <div className="mt-2.5">
                  <Button variant="outline" size="sm" onClick={onOpenDashboard}>
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>To'liq Tahlil panelini ochish</span>
                  </Button>
                </div>
              )}

              {/* Interactive partial/missing fields wizards for add_stock & create_product (supports 1 or multiple) */}
              {draftList.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-2.5">
                  {draftList.filter((d) => !d.resolved).length >= 2 && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={busyKey !== null}
                        onClick={() => submitAllDrafts(idx, draftList)}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>Barchasini tasdiqlash ({draftList.filter((d) => !d.resolved).length})</span>
                      </Button>
                    </div>
                  )}
                  {draftList.map((draft, dIdx) => {
                    const isDraftBusy = busyKey === `draft-${idx}-${dIdx}`;
                    const isNewDraft = Boolean(draft.is_new);
                    const allowedUnits = meta.units.filter((u) => {
                      const n = u.name.toLowerCase();
                      const s = u.short_name.toLowerCase();
                      return n === 'dona' || s === 'dona' || n === 'kg' || s === 'kg';
                    });
                    const unitOptions = allowedUnits.length ? allowedUnits : meta.units.slice(0, 2);
                    const selectedUnitObj = unitOptions.find(
                      (u) => u.id === draft.unit_id || (u.short_name || u.name).toLowerCase() === (draft.unit || '').toLowerCase()
                    );
                    const isKgDraft = selectedUnitObj
                      ? isKgUnitObj(selectedUnitObj)
                      : String(draft.unit || '').toLowerCase().includes('kg');

                    return (
                      <div key={dIdx} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 text-zinc-900 dark:text-zinc-100 flex flex-col gap-2.5">
                        <div className="flex flex-wrap gap-1">
                          {isNewDraft && <Badge variant="default">Yangi mahsulot</Badge>}
                          <Badge variant="success">
                            {draft.name} ({draft.qty > 0 ? `+${draft.qty}` : '0'} {draft.unit})
                          </Badge>
                          {!draft.missing.supplier && (
                            <Badge variant="outline">Taminotchi: {draft.sup_name}</Badge>
                          )}
                          {!draft.missing.category && (
                            <Badge variant="outline">Kategoriya: {draft.cat_name}</Badge>
                          )}
                        </div>

                        {draft.resolved ? (
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{draft.resolved}</div>
                        ) : (
                          <>
                            {isNewDraft && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Mahsulot nomi</span>
                                  <Input
                                    value={draft.name}
                                    placeholder="Mahsulot nomi..."
                                    onChange={(e) => updateDraft(idx, dIdx, { name: e.target.value })}
                                  />
                                </div>
                                {unitOptions.length > 0 && (
                                  <div>
                                    <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Birlik</span>
                                    <div className="flex gap-1.5">
                                      {unitOptions.map((u) => {
                                        const label = u.short_name || u.name;
                                        const active = selectedUnitObj ? selectedUnitObj.id === u.id : label.toLowerCase() === draft.unit.toLowerCase();
                                        return (
                                          <Button
                                            key={u.id}
                                            type="button"
                                            size="sm"
                                            variant={active ? 'default' : 'outline'}
                                            className="flex-1 h-9"
                                            onClick={() => updateDraft(idx, dIdx, {
                                              unit_id: u.id,
                                              unit: label,
                                              plu: isKgUnitObj(u) ? (draft.plu || '') : '',
                                            })}
                                          >
                                            {label}
                                          </Button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {isNewDraft && isKgDraft && (
                              <PluField
                                value={draft.plu || ''}
                                extraUsed={draftList.filter((_, j) => j !== dIdx).map((d) => d.plu || '').filter(Boolean)}
                                onChange={(val) => updateDraft(idx, dIdx, { plu: val })}
                              />
                            )}

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                                  {isNewDraft ? `Boshlang'ich miqdor (${draft.unit})` : `Miqdor (${draft.unit})`}
                                </span>
                                {!isNewDraft && draft.qty <= 0 && (
                                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Majburiy</span>
                                )}
                              </div>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                placeholder={isNewDraft ? '0 (ixtiyoriy)' : 'Miqdorni kiriting...'}
                                value={draft.qty > 0 ? draft.qty : ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  updateDraft(idx, dIdx, { qty: raw === '' ? 0 : Math.max(0, parseFloat(raw) || 0) });
                                }}
                              />
                            </div>

                            {!draft.missing.cost && draft.cost > 0 && (
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                                <span>Kelish narxi:</span>
                                <span className="font-medium text-zinc-900 dark:text-zinc-100">{fmt(draft.cost)} so'm</span>
                              </div>
                            )}
                            {draft.missing.cost && (
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Kelish narxi (so'm)</span>
                                  <button
                                    type="button"
                                    onClick={() => skipDraftField(idx, dIdx, 'cost')}
                                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                                  >
                                    <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                                  </button>
                                </div>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  placeholder="Narxni kiriting..."
                                  value={draft.cost || ''}
                                  onChange={(e) => updateDraft(idx, dIdx, { cost: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                                />
                              </div>
                            )}

                            {draft.qty > 0 && draft.cost > 0 && (
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                                <span>Jami ({draft.qty} × {fmt(draft.cost)}):</span>
                                <b className="text-zinc-900 dark:text-zinc-100">{fmt(draft.qty * draft.cost)} so'm</b>
                              </div>
                            )}

                            {!draft.missing.sell && draft.sell > 0 && (
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                                <span>Sotish narxi:</span>
                                <span className="font-medium text-zinc-900 dark:text-zinc-100">{fmt(draft.sell)} so'm</span>
                              </div>
                            )}
                            {draft.missing.sell && (
                              <div className="flex flex-col gap-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Sotish narxi (so'm)</span>
                                  <button
                                    type="button"
                                    onClick={() => skipDraftField(idx, dIdx, 'sell')}
                                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                                  >
                                    <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                                  </button>
                                </div>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  placeholder="Narxni kiriting..."
                                  value={draft.sell || ''}
                                  onChange={(e) => updateDraft(idx, dIdx, { sell: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) })}
                                />
                                {draft.cost > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {[10, 15, 20, 25, 30].map((pct) => {
                                      const v = Math.round((draft.cost * (1 + pct / 100)) / 100) * 100;
                                      return (
                                        <Button
                                          key={pct}
                                          variant="outline"
                                          size="sm"
                                          className="h-7 px-2 text-xs"
                                          onClick={() => updateDraft(idx, dIdx, { sell: v })}
                                        >
                                          +{pct}% ({fmt(v)})
                                        </Button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}

                            {draft.missing.supplier && (
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Taminotchi</span>
                                  <button
                                    type="button"
                                    onClick={() => skipDraftField(idx, dIdx, 'supplier')}
                                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                                  >
                                    <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                                  </button>
                                </div>
                                <SearchSelect
                                  value={draft.sup_id}
                                  onChange={(val) => {
                                    const label = val === 'none' ? 'Taminotchisiz' : (meta.suppliers.find((s) => s.id === val)?.name || '');
                                    updateDraft(idx, dIdx, { sup_id: val, sup_name: label });
                                  }}
                                  emptyOption={{ value: 'none', label: 'Taminotchisiz' }}
                                  options={meta.suppliers.map((s) => ({ value: s.id, label: s.name }))}
                                  searchPlaceholder="Taminotchi qidirish..."
                                />
                              </div>
                            )}

                            {draft.missing.category && (
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Kategoriya</span>
                                  <button
                                    type="button"
                                    onClick={() => skipDraftField(idx, dIdx, 'category')}
                                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                                  >
                                    <SkipForward className="h-3 w-3" /> O'tkazib yuborish
                                  </button>
                                </div>
                                <SearchSelect
                                  value={draft.cat_id}
                                  onChange={(val) => {
                                    const label = val ? (meta.categories.find((c) => c.id === val)?.name || '') : 'Kategoriyasiz';
                                    updateDraft(idx, dIdx, { cat_id: val, cat_name: label });
                                  }}
                                  emptyOption={{ value: '', label: 'Kategoriyasiz' }}
                                  options={meta.categories.map((c) => ({ value: c.id, label: c.name }))}
                                  searchPlaceholder="Kategoriya qidirish..."
                                />
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button size="sm" disabled={isDraftBusy} onClick={() => submitDraft(idx, dIdx, true)}>
                                {isDraftBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                <span>{isDraftBusy ? 'Bajarilmoqda...' : 'Tasdiqlayman'}</span>
                              </Button>
                              <Button variant="destructive" size="sm" disabled={isDraftBusy} onClick={() => submitDraft(idx, dIdx, false)}>
                                <X className="h-3.5 w-3.5" /> Bekor qilish
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Individual per-product confirmation cards (1 or multiple) */}
              {confirmList.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-2">
                  {unresolvedConfirms.length >= 2 && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={busyKey !== null}
                        onClick={() => handleConfirmAll(idx, confirmList)}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>Barchasini tasdiqlash ({unresolvedConfirms.length})</span>
                      </Button>
                    </div>
                  )}
                  {confirmList.map((cf) => {
                    const isCfBusy = busyKey === cf.id;
                    return (
                      <div key={cf.id} className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-zinc-900 dark:text-zinc-100">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{cf.title}</span>
                        </div>
                        <div className="whitespace-pre-line text-xs text-zinc-700 dark:text-zinc-300 my-1.5">{cf.details}</div>
                        {cf.resolved ? (
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{cf.resolved}</div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              disabled={isCfBusy}
                              onClick={() => handleConfirm(idx, cf.id, true)}
                            >
                              {isCfBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                              <span>{isCfBusy ? 'Bajarilmoqda...' : 'Tasdiqlayman'}</span>
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={isCfBusy}
                              onClick={() => handleConfirm(idx, cf.id, false)}
                            >
                              <X className="h-3.5 w-3.5" /> Bekor qilish
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {messages.length <= 1 && !sending && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => sendMsg(qp)}
                className="rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
              >
                {qp}
              </button>
            ))}
          </div>
        )}

        {sending && (
          <div className="self-start rounded-xl px-3.5 py-2.5 text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-900 dark:text-zinc-100" />
            <span className="animate-pulse">Buyruq bajarilmoqda...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {recording ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3 py-2">
          <div className="flex items-center gap-2 text-xs font-medium text-red-700 dark:text-red-300">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
            <span>
              Gapiring... {Math.floor(recSec / 60)}:{String(recSec % 60).padStart(2, '0')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => stopVoice(true)}>
              <X className="h-3.5 w-3.5" />
              <span>Bekor</span>
            </Button>
            <Button size="sm" onClick={() => stopVoice(false)}>
              <Square className="h-3.5 w-3.5" />
              <span>Yuborish</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Input
            placeholder="Buyruq, ovoz yoki savol..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
            disabled={sending}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={startVoice}
            disabled={sending}
            title="Ovozli buyruq"
          >
            <Mic className="h-4 w-4" />
          </Button>
          <Button size="icon" onClick={() => sendMsg()} disabled={sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      )}

      {showArchive && (
        <div
          className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowArchive(false)}
        >
          <div
            role="dialog"
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[82dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <History className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                <span>Suhbatlar arxivi ({sessions.length})</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowArchive(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            {sessions.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Hali saqlangan suhbatlar yo'q.
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
                {sessions.map((s) => {
                  const isCurrent = s.id === activeId;
                  const lastMsg = s.messages[s.messages.length - 1]?.text || '';
                  return (
                    <div
                      key={s.id}
                      className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 text-xs transition-colors ${
                        isCurrent
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/50 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSession(s)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{s.title}</div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{lastMsg}</div>
                        <div className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1">
                          {formatArchiveTime(s.updatedAt)} • {s.messages.length} ta xabar
                        </div>
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => deleteSession(s.id)}
                        title="O'chirish"
                        className="shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
