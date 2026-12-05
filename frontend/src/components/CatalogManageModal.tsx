import { useMemo, useState } from 'react';
import { Factory, Folder, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { MetaData } from '../api';
import { syncCatalog } from '../catalog';
import { toast } from '../toast';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface Props {
  meta: MetaData;
  initialTab?: 'categories' | 'suppliers';
  onClose: () => void;
  onRefreshMeta: () => Promise<void> | void;
}

export default function CatalogManageModal({ meta, initialTab = 'categories', onClose, onRefreshMeta }: Props) {
  const [tab, setTab] = useState<'categories' | 'suppliers'>(initialTab);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');

  const cats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? meta.categories.filter((c) => c.name.toLowerCase().includes(q)) : meta.categories;
  }, [meta.categories, search]);

  const sups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? meta.suppliers.filter((s) => s.name.toLowerCase().includes(q) || (s.phone || '').includes(q))
      : meta.suppliers;
  }, [meta.suppliers, search]);

  async function refreshAll() {
    await onRefreshMeta();
    syncCatalog(true).catch(() => {});
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    setBusyId('create');
    try {
      if (tab === 'categories') {
        await apiFetch('/api/categories/create', {
          method: 'POST',
          body: JSON.stringify({ name: clean }),
        });
        toast.success('Kategoriya yaratildi', clean);
      } else {
        await apiFetch('/api/suppliers/create', {
          method: 'POST',
          body: JSON.stringify({ name: clean, phone: newPhone.trim() }),
        });
        toast.success("Ta'minotchi yaratildi", clean);
      }
      setNewName('');
      setNewPhone('');
      await refreshAll();
    } catch (err: any) {
      toast.error('Xato yuz berdi', err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function saveEdit() {
    if (!editId || !editName.trim()) return;
    setBusyId(editId);
    try {
      if (tab === 'categories') {
        await apiFetch('/api/categories/update', {
          method: 'POST',
          body: JSON.stringify({ id: editId, name: editName.trim() }),
        });
        toast.success('Kategoriya yangilandi', editName.trim());
      } else {
        await apiFetch('/api/suppliers/update', {
          method: 'POST',
          body: JSON.stringify({ id: editId, name: editName.trim(), phone: editPhone.trim() }),
        });
        toast.success("Ta'minotchi yangilandi", editName.trim());
      }
      setEditId(null);
      await refreshAll();
    } catch (err: any) {
      toast.error('Xato yuz berdi', err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    const noun = tab === 'categories' ? 'kategoriyani' : "ta'minotchini";
    if (!confirm(`"${name}" ${noun} Bito.uz dan o'chirmoqchimisiz?`)) return;
    setBusyId(id);
    try {
      const endpoint = tab === 'categories' ? '/api/categories/delete' : '/api/suppliers/delete';
      await apiFetch(endpoint, { method: 'POST', body: JSON.stringify({ id }) });
      toast.success("O'chirildi", name);
      if (editId === id) setEditId(null);
      await refreshAll();
    } catch (err: any) {
      toast.error("O'chirib bo'lmadi", err.message);
    } finally {
      setBusyId(null);
    }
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
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Kategoriyalar va ta'minotchilarni boshqarish</span>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant={tab === 'categories' ? 'default' : 'outline'}
            className="flex-1"
            onClick={() => { setTab('categories'); setEditId(null); setSearch(''); }}
          >
            <Folder className="h-3.5 w-3.5" />
            <span>Kategoriyalar ({meta.categories.length})</span>
          </Button>
          <Button
            size="sm"
            variant={tab === 'suppliers' ? 'default' : 'outline'}
            className="flex-1"
            onClick={() => { setTab('suppliers'); setEditId(null); setSearch(''); }}
          >
            <Factory className="h-3.5 w-3.5" />
            <span>Ta'minotchilar ({meta.suppliers.length})</span>
          </Button>
        </div>

        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2">
          <Input
            placeholder={tab === 'categories' ? 'Yangi kategoriya nomi...' : "Yangi ta'minotchi nomi..."}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="flex-1"
          />
          {tab === 'suppliers' && (
            <Input
              placeholder="Telefon (ixtiyoriy)"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              className="sm:w-36"
            />
          )}
          <Button type="submit" size="sm" disabled={busyId === 'create' || !newName.trim()} className="h-9">
            {busyId === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>Qo'shish</span>
          </Button>
        </form>

        <Input
          placeholder="Ro'yxatdan qidirish..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 pr-0.5">
          {(tab === 'categories' ? cats : sups).map((item) => {
            const isEditing = editId === item.id;
            const isBusy = busyId === item.id;
            const supPhone = tab === 'suppliers' ? (item as { phone?: string }).phone || '' : '';
            const catCount = tab === 'categories' ? (item as { item_count?: number }).item_count : undefined;
            return (
              <div
                key={item.id}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-2.5 text-xs flex flex-col gap-2"
              >
                {isEditing ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="flex-1 h-8" />
                      {tab === 'suppliers' && (
                        <Input
                          placeholder="Telefon"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="sm:w-36 h-8"
                        />
                      )}
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEditId(null)}>
                        Bekor
                      </Button>
                      <Button size="sm" className="h-7 text-xs" disabled={isBusy} onClick={saveEdit}>
                        {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Saqlash'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{item.name}</div>
                      {catCount !== undefined && (
                        <div className="text-[11px] text-zinc-500">{catCount} ta mahsulot</div>
                      )}
                      {supPhone && <div className="text-[11px] text-zinc-500">{supPhone}</div>}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => {
                          setEditId(item.id);
                          setEditName(item.name);
                          setEditPhone(supPhone);
                        }}
                        title="Tahrirlash"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleDelete(item.id, item.name)}
                        title="O'chirish"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 text-red-500" />}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
