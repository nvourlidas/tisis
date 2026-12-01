import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search, Loader2 } from 'lucide-react';
import { searchContacts } from '../pages/Contacts/contactUtils';

export type PickedContact = { id: string; name: string };

type Props = {
  tenantId: string;
  value: PickedContact | null;
  onChange: (c: PickedContact | null) => void;
  placeholder?: string;
};

/** Searchable single-contact dropdown (server-side search, debounced). */
export default function ContactPicker({ tenantId, value, onChange, placeholder = '— Χωρίς εντολέα —' }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const [searching, setSearching] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (!open || !tenantId) return;
    const q = query.trim();
    if (!q) { setResults([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await searchContacts(tenantId, q);
        if (!cancelled) setResults(data.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null })));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, open, tenantId]);

  const pick = (c: PickedContact | null) => {
    onChange(c);
    setOpen(false);
    setQuery('');
    setResults([]);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="input w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className={value ? 'text-text-primary truncate' : 'text-text-secondary'}>
          {value ? value.name : placeholder}
        </span>
        <ChevronDown className={`h-4 w-4 text-text-secondary shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full rounded-xl border border-border/15 bg-secondary-background shadow-xl overflow-hidden">
          <div className="p-2 border-b border-border/10">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-background border border-border/10">
              <Search className="h-3.5 w-3.5 text-text-secondary shrink-0" />
              <input
                className="flex-1 bg-transparent text-sm outline-none text-text-primary placeholder:text-text-secondary"
                placeholder="Αναζήτηση επαφής (όνομα, τηλέφωνο, email)…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              {searching && <Loader2 className="h-3.5 w-3.5 animate-spin text-text-secondary" />}
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto">
            <button
              type="button"
              onClick={() => pick(null)}
              className="w-full px-4 py-2.5 text-left text-sm text-text-secondary hover:bg-border/5 transition-colors"
            >
              {placeholder}
            </button>
            {results.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => pick({ id: c.id, name: c.name })}
                className={`w-full px-4 py-2.5 text-left text-sm transition-colors hover:bg-border/5 ${value?.id === c.id ? 'text-primary font-medium bg-primary/5' : 'text-text-primary'}`}
              >
                {c.name}
                {c.phone && <span className="ml-2 text-xs text-text-secondary">{c.phone}</span>}
              </button>
            ))}
            {query.trim() && !searching && results.length === 0 && (
              <p className="px-4 py-3 text-sm text-text-secondary">Δεν βρέθηκαν επαφές.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
