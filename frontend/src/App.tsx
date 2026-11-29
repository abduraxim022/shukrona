import { useEffect, useState } from 'react';
import { Bot, FileText, Lock, LogOut, Package, PlusCircle, Store } from 'lucide-react';
import { apiFetch, setToken } from './api';
import type { MetaData } from './api';
import WarehouseTab from './components/WarehouseTab';
import InvoiceTab from './components/InvoiceTab';
import AddProductTab from './components/AddProductTab';
import ChatbotTab from './components/ChatbotTab';

type Tab = 'warehouse' | 'invoice' | 'add' | 'chat';

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [tab, setTab] = useState<Tab>('warehouse');
  const [meta, setMeta] = useState<MetaData | null>(null);

  async function checkAuth() {
    try {
      const res = await apiFetch<{ authenticated: boolean }>('/api/auth/check');
      setAuthed(res.authenticated);
      if (res.authenticated) loadMeta();
    } catch {
      setAuthed(false);
    }
  }

  async function loadMeta() {
    try {
      const m = await apiFetch<MetaData>('/api/meta');
      setMeta(m);
    } catch (e: any) {
      if (e.message === 'AUTH_REQUIRED') setAuthed(false);
    }
  }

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
    } catch (err: any) {
      setPinErr(err.message || 'PIN noto\'g\'ri');
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken('');
    setAuthed(false);
    setPin('');
  }

  if (authed === null) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="muted">⏳ Yuklanmoqda...</div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
        <form onSubmit={handleLogin} className="card col" style={{ width: '100%', maxWidth: 360, padding: 24, gap: 14 }}>
          <div className="row" style={{ justifyContent: 'center' }}>
            <div className="brand-badge"><Lock size={18} /></div>
            <div style={{ fontWeight: 700, fontSize: 18 }}>Shukrona Taminot</div>
          </div>
          <div className="muted" style={{ textAlign: 'center' }}>Kirish uchun PIN kodni kiriting</div>
          <input
            type="password"
            inputMode="numeric"
            placeholder="PIN kod..."
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            autoFocus
          />
          {pinErr && <div style={{ color: '#fca5a5', fontSize: 13 }}>{pinErr}</div>}
          <button type="submit" className="btn btn-primary">Kirish</button>
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge"><Store size={18} /></div>
          <div>
            <div>Shukrona Taminot</div>
            <div className="muted" style={{ fontSize: 11 }}>
              {meta?.warehouse_name || 'Shukrona Premium'}
            </div>
          </div>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={handleLogout} title="Chiqish">
          <LogOut size={15} />
        </button>
      </header>

      <main className="container">
        {!meta ? (
          <div className="card muted">⏳ Bito.uz ma'lumotlari yuklanmoqda...</div>
        ) : (
          <>
            {tab === 'warehouse' && <WarehouseTab meta={meta} onRefreshMeta={loadMeta} />}
            {tab === 'invoice' && <InvoiceTab meta={meta} />}
            {tab === 'add' && <AddProductTab meta={meta} />}
            {tab === 'chat' && <ChatbotTab />}
          </>
        )}
      </main>

      <nav className="bottom-nav">
        <button className={`nav-item ${tab === 'warehouse' ? 'active' : ''}`} onClick={() => setTab('warehouse')}>
          <Package size={20} />
          <span>Ombor</span>
        </button>
        <button className={`nav-item ${tab === 'invoice' ? 'active' : ''}`} onClick={() => setTab('invoice')}>
          <FileText size={20} />
          <span>Nakladnoy</span>
        </button>
        <button className={`nav-item ${tab === 'add' ? 'active' : ''}`} onClick={() => setTab('add')}>
          <PlusCircle size={20} />
          <span>Qo'shish</span>
        </button>
        <button className={`nav-item ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          <Bot size={20} />
          <span>AI Chat</span>
        </button>
      </nav>
    </div>
  );
}
