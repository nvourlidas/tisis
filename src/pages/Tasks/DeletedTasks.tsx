import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Trash2, Search } from 'lucide-react';
import { useAuth } from '../../auth';
import { fetchDeletedTasks, restoreTask, purgeDeletedTasks, TASK_CATEGORIES, type Task } from './taskUtils';

function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Tasks whose Google Calendar event was deleted. They are hidden everywhere else in the
// app; here they can be restored (a new Google event is created) or deleted permanently.
export default function DeletedTasks() {
  const { profile } = useAuth();
  const tenantId = profile?.tenant_id ?? '';

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!tenantId) return;
    setLoading(true);
    fetchDeletedTasks(tenantId)
      .then(setTasks)
      .catch((e: any) => setError(e?.message ?? 'Αποτυχία φόρτωσης.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [tenantId]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return tasks;
    return tasks.filter(t =>
      [t.title, t.case_code, t.client_name, t.description].some(v => v?.toLocaleLowerCase().includes(q)));
  }, [tasks, query]);

  const allVisibleSelected = visible.length > 0 && visible.every(t => selected.has(t.id));

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleAll = () => setSelected(prev => {
    const next = new Set(prev);
    if (allVisibleSelected) visible.forEach(t => next.delete(t.id));
    else visible.forEach(t => next.add(t.id));
    return next;
  });

  const removeFromList = (ids: string[]) => {
    const gone = new Set(ids);
    setTasks(prev => prev.filter(t => !gone.has(t.id)));
    setSelected(prev => new Set([...prev].filter(id => !gone.has(id))));
  };

  const handleRestore = async (ids: string[]) => {
    setBusy(true);
    setError(null);
    try {
      for (const id of ids) await restoreTask(id);
      removeFromList(ids);
    } catch (e: any) {
      setError(e?.message ?? 'Αποτυχία επαναφοράς.');
      load();
    } finally {
      setBusy(false);
    }
  };

  const handlePurge = async (ids: string[]) => {
    if (!ids.length) return;
    const msg = ids.length === 1
      ? 'Οριστική διαγραφή της εργασίας; Η ενέργεια δεν αναιρείται.'
      : `Οριστική διαγραφή ${ids.length} εργασιών; Η ενέργεια δεν αναιρείται.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      await purgeDeletedTasks(tenantId, ids);
      removeFromList(ids);
    } catch (e: any) {
      setError(e?.message ?? 'Αποτυχία διαγραφής.');
      load();
    } finally {
      setBusy(false);
    }
  };

  const selectedIds = [...selected];

  return (
    <div className="p-6 space-y-5 max-w-5xl">
      <div>
        <h1 className="text-xl font-bold text-text-primary">Διαγραμμένες Εργασίες</h1>
        <p className="text-sm text-text-secondary mt-1">
          Εργασίες που διαγράφηκαν από το Google Calendar. Δεν εμφανίζονται στο ημερολόγιο —
          μπορείτε να τις επαναφέρετε ή να τις διαγράψετε οριστικά.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" />
          <input
            className="input w-full pl-9"
            placeholder="Αναζήτηση τίτλου, υπόθεσης, εντολέα…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
        <button
          onClick={() => handleRestore(selectedIds)}
          disabled={busy || selectedIds.length === 0}
          className="btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <RotateCcw className="h-4 w-4" />
          Επαναφορά ({selectedIds.length})
        </button>
        <button
          onClick={() => handlePurge(selectedIds)}
          disabled={busy || selectedIds.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-danger/10 text-danger hover:bg-danger/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Trash2 className="h-4 w-4" />
          Οριστική διαγραφή ({selectedIds.length})
        </button>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      {loading ? (
        <p className="text-sm text-text-secondary">Φόρτωση…</p>
      ) : tasks.length === 0 ? (
        <p className="text-sm text-text-secondary">Δεν υπάρχουν διαγραμμένες εργασίες.</p>
      ) : (
        <div className="rounded-xl border border-border/10 overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-2 bg-white/3 text-xs text-text-secondary border-b border-border/10">
            <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} className="cursor-pointer" />
            <span className="flex-1">Εργασία ({visible.length})</span>
            <span className="w-24 hidden sm:block">Προθεσμία</span>
            <span className="w-24 hidden sm:block">Διαγράφηκε</span>
            <span className="w-16" />
          </div>
          <div className="divide-y divide-border/10">
            {visible.map(task => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-3 bg-secondary-background hover:bg-white/3 transition-colors">
                <input type="checkbox" checked={selected.has(task.id)} onChange={() => toggle(task.id)} className="cursor-pointer" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-text-primary truncate">{task.title}</p>
                  {(task.case_code || task.category || task.client_name) && (
                    <p className="text-xs text-text-secondary truncate">
                      {[task.case_code, task.category ? TASK_CATEGORIES[task.category] : null, task.client_name].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <span className="w-24 hidden sm:block text-xs text-text-secondary">{fmtDate(task.due_date)}</span>
                <span className="w-24 hidden sm:block text-xs text-text-secondary">{fmtDate(task.deleted_at)}</span>
                <div className="w-16 flex justify-end gap-1">
                  <button
                    title="Επαναφορά"
                    onClick={() => handleRestore([task.id])}
                    disabled={busy}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg hover:bg-primary/10 text-text-secondary hover:text-primary transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    title="Οριστική διαγραφή"
                    onClick={() => handlePurge([task.id])}
                    disabled={busy}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg hover:bg-danger/10 text-text-secondary hover:text-danger transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
