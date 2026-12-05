import { useEffect, useRef, useState } from 'react';
import { BarChart3, Bell, BookOpen, Bot, Check, CheckCheck, ClipboardCheck, FileText, Lock, LogOut, Moon, Package, PlusCircle, RefreshCw, Store, Sun, X } from 'lucide-react';
import { apiFetch, setToken } from './api';
import type { MetaData } from './api';
import { clearCatalog, initCatalog, syncCatalog } from './catalog';
import { BUILD_COMMIT, CHANGELOG } from './changelog';
import { Toaster, toast } from './toast';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { Input } from './components/ui/input';
import WarehouseTab from './components/WarehouseTab';
import InvoiceTab from './components/InvoiceTab';
import AddProductTab from './components/AddProductTab';
import InventoryTab from './components/InventoryTab';
import DashboardTab from './components/DashboardTab';
import ChatbotTab from './components/ChatbotTab';
import GuideModal from './components/GuideModal';

type Tab = 'warehouse' | 'invoice' | 'add' | 'inventory' | 'dashboard' | 'chat';

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [tab, setTab] = useState<Tab>('warehouse');
  const [meta, setMeta] = useState<MetaData | null>(null);
  const [pullDist, setPullDist] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showUpdates, setShowUpdates] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('shukrona_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [notifTab, setNotifTab] = useState<'unread' | 'read' | 'all'>('unread');
  const [readMap, setReadMap] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('shukrona_read_notifs') || '{}');
    } catch {
      return {};
    }
  });
  const unreadCount = CHANGELOG.filter((c) => !readMap[c.id]).length;
  const PTR_DEADZONE = 24;
  const PTR_TRIGGER = 85;
  const touchStartY = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const pullDistRef = useRef(0);
  const lastScrolledAtRef = useRef(0);
  const lastMetaAtRef = useRef(0);
  const mainRef = useRef<HTMLElement>(null);

  function markAllRead() {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const next = { ...readMap };
    for (const c of CHANGELOG) {
      if (!next[c.id]) next[c.id] = hhmm;
    }
    setReadMap(next);
    localStorage.setItem('shukrona_read_notifs', JSON.stringify(next));
  }

  async function checkAuth() {
    initCatalog().catch(() => {});
    try {
      const res = await apiFetch<{ authenticated: boolean }>('/api/auth/check');
      setAuthed(res.authenticated);
      if (res.authenticated) {
        loadMeta(true);
        syncCatalog(false);
      }
    } catch {
      setAuthed(false);
    }
  }

  async function loadMeta(force = false) {
    try {
      const m = await apiFetch<MetaData>(`/api/meta${force ? '?force=1' : ''}`);
      lastMetaAtRef.current = Date.now();
      setMeta(m);
    } catch (e: any) {
      if (e.message === 'AUTH_REQUIRED') setAuthed(false);
    }
  }

  useEffect(() => {
    if (!authed) return;
    if (Date.now() - lastMetaAtRef.current > 20_000) {
      loadMeta(true);
    }
    syncCatalog(false);
  }, [tab, authed]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('shukrona_theme', dark ? 'dark' : 'light');
    } catch {}
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', dark ? '#09090b' : '#ffffff');
  }, [dark]);

  useEffect(() => {
    checkAuth();
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setPinErr('');
    try {
      const res = await apiFetch<{ ok: boolean; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ pin }),
      });
      setToken(res.token);
      setAuthed(true);
      loadMeta();
      initCatalog().then(() => syncCatalog(false));
      toast.success('Tizimga kirildi');
    } catch (err: any) {
      const msg = err.message || "PIN kod noto'g'ri";
      setPinErr(msg);
      toast.error('Kirishda xato', msg);
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearCatalog();
    setToken('');
    setAuthed(false);
    setPin('');
  }

  if (authed === null) {
    return (
      <div className="min-h-dvh grid place-items-center text-sm text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
        Yuklanmoqda...
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-dvh grid place-items-center p-4 bg-zinc-50 dark:bg-zinc-950 relative">
        <Toaster />
        <Button
          variant="ghost"
          size="sm"
          className="fixed top-4 right-4"
          onClick={() => setDark((d) => !d)}
          title={dark ? "Yorug' rejim" : "Tungi rejim"}
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        <Card className="w-full max-w-sm">
          <CardContent className="p-6">
            <form onSubmit={handleLogin} className="flex flex-col gap-4">
              <div className="flex flex-col items-center gap-2 text-center">
                <div className="h-10 w-10 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 grid place-items-center">
                  <Lock className="h-5 w-5" />
                </div>
                <h1 className="text-lg font-semibold tracking-tight">Shukrona Premium</h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Kirish uchun PIN kodni kiriting</p>
              </div>
              <Input
                type="password"
                inputMode="numeric"
                placeholder="PIN kod"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                autoFocus
              />
              {pinErr && <p className="text-xs text-red-600 dark:text-red-400">{pinErr}</p>}
              <Button type="submit" className="w-full">Kirish</Button>
              <p className="text-[11px] text-center text-zinc-400 dark:text-zinc-500">
                {CHANGELOG[0]?.version} ({BUILD_COMMIT})
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const navItems: { id: Tab; label: string; icon: typeof Package }[] = [
    { id: 'warehouse', label: 'Ombor', icon: Package },
    { id: 'invoice', label: 'Nakladnoy', icon: FileText },
    { id: 'add', label: "Qo'shish", icon: PlusCircle },
    { id: 'inventory', label: 'Sanash', icon: ClipboardCheck },
    { id: 'dashboard', label: 'Tahlil', icon: BarChart3 },
    { id: 'chat', label: 'AI Chat', icon: Bot },
  ];

  function cancelPull() {
    touchStartY.current = null;
    touchStartX.current = null;
    pullDistRef.current = 0;
    setPullDist(0);
  }

  function canPullFromTarget(target: EventTarget | null) {
    if (showUpdates || showGuide || refreshing || tab === 'chat') return false;
    const main = mainRef.current;
    if (!main) return false;
    // Strictly require resting at top (reject scrolled state or negative iOS bounce)
    if (main.scrollTop < 0 || main.scrollTop > 1) return false;
    if ((window.scrollY || document.documentElement.scrollTop || 0) > 1) return false;
    // Ignore touch immediately following scroll-to-top momentum
    if (Date.now() - lastScrolledAtRef.current < 650) return false;

    let el = target as HTMLElement | null;
    while (el && el !== main) {
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
      if ((el.classList.contains('fixed') && el.classList.contains('inset-0')) || el.getAttribute('role') === 'dialog') {
        return false;
      }
      const st = window.getComputedStyle(el);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
        return false;
      }
      el = el.parentElement;
    }
    return true;
  }

  function onMainScroll() {
    const top = mainRef.current?.scrollTop ?? 0;
    if (top > 2 || (top < 0 && touchStartY.current === null)) {
      lastScrolledAtRef.current = Date.now();
    }
    if (top > 2 && touchStartY.current !== null) {
      cancelPull();
    }
  }

  function onTouchStart(e: React.TouchEvent) {
    if (e.touches.length !== 1 || !canPullFromTarget(e.target)) {
      cancelPull();
      return;
    }
    touchStartY.current = e.touches[0].clientY;
    touchStartX.current = e.touches[0].clientX;
    pullDistRef.current = 0;
  }

  function onTouchMove(e: React.TouchEvent) {
    if (touchStartY.current === null || touchStartX.current === null || e.touches.length !== 1) {
      if (pullDistRef.current > 0) cancelPull();
      return;
    }
    const main = mainRef.current;
    const topScroll = main?.scrollTop ?? 0;
    if (!main || topScroll > 2 || (window.scrollY || document.documentElement.scrollTop || 0) > 2) {
      cancelPull();
      return;
    }
    const dy = e.touches[0].clientY - touchStartY.current;
    const dx = e.touches[0].clientX - touchStartX.current;
    if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 0.9) {
      cancelPull();
      return;
    }
    if (dy <= PTR_DEADZONE) {
      if (pullDistRef.current !== 0) {
        pullDistRef.current = 0;
        setPullDist(0);
      }
      return;
    }
    const dist = Math.min(125, (dy - PTR_DEADZONE) * 0.5);
    pullDistRef.current = dist;
    setPullDist(dist);
  }

  function onTouchEnd() {
    const ready = pullDistRef.current >= PTR_TRIGGER;
    cancelPull();
    if (ready && !refreshing) {
      setRefreshing(true);
      window.location.reload();
    }
  }

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[#fafafa] dark:bg-zinc-950">
      <Toaster />
      {(pullDist > 8 || refreshing) && (
        <div
          className="fixed top-14 inset-x-0 z-50 flex justify-center pointer-events-none"
          style={{ transform: `translateY(${Math.min(72, pullDist * 0.65)}px)` }}
        >
          <div
            className={`rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm flex items-center gap-1.5 transition-colors ${
              refreshing || pullDist >= PTR_TRIGGER
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-300'
                : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>
              {refreshing
                ? 'Yangilanmoqda...'
                : pullDist >= PTR_TRIGGER
                ? "Qo'yib yuboring — yangilanadi"
                : 'Yangilash uchun torting'}
            </span>
          </div>
        </div>
      )}

      <header className="shrink-0 z-30 border-b border-zinc-200/70 dark:border-zinc-800/70 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 grid place-items-center shrink-0">
              <Store className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight truncate">Shukrona Premium</div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                Abduraxim
              </div>
            </div>
          </div>
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setDark((d) => !d)}
              title={dark ? "Yorug' rejim" : "Tungi rejim"}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setShowGuide(true)}
              title="Foydalanish qo'llanmasi"
            >
              <BookOpen className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="relative h-8 w-8 p-0"
              onClick={() => setShowUpdates(true)}
              title="Yangilanishlar"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-500" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => {
                setRefreshing(true);
                window.location.reload();
              }}
              title="Yangilash"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={handleLogout} title="Chiqish">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main
        ref={mainRef}
        onScroll={onMainScroll}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={cancelPull}
        className={`max-w-5xl w-full mx-auto px-3 sm:px-4 py-3 sm:py-4 flex-1 min-h-0 flex flex-col overscroll-y-contain ${
          tab === 'chat' ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {!meta ? (
          <Card>
            <CardContent className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
              Bito.uz ma'lumotlari yuklanmoqda...
            </CardContent>
          </Card>
        ) : (
          <>
            {tab === 'warehouse' && <WarehouseTab meta={meta} onRefreshMeta={() => loadMeta(true)} />}
            {tab === 'invoice' && <InvoiceTab meta={meta} onRefreshMeta={() => loadMeta(true)} />}
            {tab === 'add' && <AddProductTab meta={meta} onRefreshMeta={() => loadMeta(true)} />}
            {tab === 'inventory' && <InventoryTab meta={meta} />}
            {tab === 'dashboard' && <DashboardTab meta={meta} onRefreshMeta={() => loadMeta(true)} />}
            {tab === 'chat' && <ChatbotTab meta={meta} onOpenDashboard={() => setTab('dashboard')} onRefreshMeta={() => loadMeta(true)} />}
          </>
        )}
      </main>

      <nav className="shrink-0 z-40 border-t border-zinc-200/70 dark:border-zinc-800/70 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-5xl mx-auto grid grid-cols-6 h-14">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] sm:text-[11px] leading-tight transition-colors cursor-pointer px-0.5 ${
                  active
                    ? 'text-zinc-950 dark:text-zinc-50 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-300 font-medium'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-5 rounded-full bg-zinc-900 dark:bg-zinc-100" />
                )}
                <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.2]' : 'stroke-[1.7]'}`} />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {showUpdates && (
        <div
          className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowUpdates(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3 max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Bell className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                <span>Yangilanishlar</span>
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <Button variant="outline" size="sm" onClick={markAllRead}>
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>O'qilgan deb belgilash</span>
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setShowUpdates(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant={notifTab === 'unread' ? 'default' : 'outline'}
                size="sm"
                className="rounded-full"
                onClick={() => setNotifTab('unread')}
              >
                Yangi ({unreadCount})
              </Button>
              <Button
                variant={notifTab === 'read' ? 'default' : 'outline'}
                size="sm"
                className="rounded-full"
                onClick={() => setNotifTab('read')}
              >
                O'qilganlar ({CHANGELOG.length - unreadCount})
              </Button>
              <Button
                variant={notifTab === 'all' ? 'default' : 'outline'}
                size="sm"
                className="rounded-full"
                onClick={() => setNotifTab('all')}
              >
                Barchasi ({CHANGELOG.length})
              </Button>
            </div>

            <div className="flex flex-col gap-3">
              {(() => {
                const list = CHANGELOG.filter((c) => {
                  if (notifTab === 'unread') return !readMap[c.id];
                  if (notifTab === 'read') return Boolean(readMap[c.id]);
                  return true;
                });
                if (!list.length) {
                  return (
                    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 p-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      {notifTab === 'unread' ? "Yangi bildirishnomalar yo'q." : "O'qilgan bildirishnomalar yo'q."}
                    </div>
                  );
                }
                return list.map((ch) => {
                  const readAt = readMap[ch.id];
                  return (
                    <div
                      key={ch.id}
                      className={`rounded-xl border p-3 flex flex-col gap-2 ${
                        readAt
                          ? 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-800/60'
                          : 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {ch.version} ({ch.commit})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-zinc-500 dark:text-zinc-400">{ch.datetime}</span>
                          {readAt ? (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3 w-3" /> O'qilgan ({readAt})
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Yangi</span>
                          )}
                        </div>
                      </div>
                      <ul className="flex flex-col gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 list-disc pl-4">
                        {ch.items.map((it, idx) => (
                          <li key={idx}>{it}</li>
                        ))}
                      </ul>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
      {showGuide && <GuideModal onClose={() => setShowGuide(false)} />}
    </div>
  );
}
