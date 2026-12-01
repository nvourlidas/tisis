import { useEffect, useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Phone, Mail, MapPin, FileText, Search, User, RotateCcw, CreditCard,
  ShieldCheck, KeyRound, CalendarDays, Lock, ExternalLink,
} from 'lucide-react';
import { formatDate } from '../../lib/dateUtils';
import { fetchClient } from './clientUtils';
import { supabase } from '../../lib/supabase';
import type { Client } from './types';
import DataTable, { type ColumnDef } from '../../components/DataTable';
import CaseEmails from '../Cases/components/CaseEmails';

// Clients are legacy / read-only: new cases link directly to a contact (cases.contact_id).

type CaseSummary = { id: string; code: string; title: string; status: string; created_at: string };

const STATUS_LABELS: Record<string, string> = {
  active:  'Ενεργή',
  pending: 'Εκκρεμής',
  closed:  'Κλειστή',
};

const STATUS_COLORS: Record<string, string> = {
  active:  'bg-green-500/15 text-green-500',
  pending: 'bg-yellow-500/15 text-yellow-600',
  closed:  'bg-border/10 text-text-secondary',
};

const STATUS_DOT: Record<string, string> = {
  active:  'bg-green-500',
  pending: 'bg-yellow-500',
  closed:  'bg-text-secondary/40',
};

const CASE_COLUMNS: ColumnDef<CaseSummary>[] = [
  {
    key: 'code',
    header: 'Κωδικός',
    render: (c) => <span className="font-mono text-xs text-text-secondary">{c.code}</span>,
    sortValue: (c) => c.code,
  },
  {
    key: 'title',
    header: 'Τίτλος',
    render: (c) => <span className="font-medium text-text-primary">{c.title}</span>,
    sortValue: (c) => c.title,
  },
  {
    key: 'status',
    header: 'Κατάσταση',
    render: (c) => (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_COLORS[c.status] ?? 'bg-border/10 text-text-secondary'}`}>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[c.status] ?? ''}`} />
        {STATUS_LABELS[c.status] ?? c.status}
      </span>
    ),
    sortValue: (c) => c.status,
  },
  {
    key: 'created_at',
    header: 'Ημ/νία Δημιουργίας',
    render: (c) => <span className="text-text-secondary text-xs">{formatDate(c.created_at)}</span>,
    sortValue: (c) => c.created_at,
    defaultVisible: true,
  },
];

// Map field keys to icon + color for the info cards
const FIELD_META: Partial<Record<keyof Client, { icon: React.ReactNode; color: string; bg: string }>> = {
  phone:             { icon: <Phone className="h-4 w-4" />,       color: 'text-blue-500',   bg: 'bg-blue-500/10' },
  phone2:            { icon: <Phone className="h-4 w-4" />,       color: 'text-blue-400',   bg: 'bg-blue-400/10' },
  phone3:            { icon: <Phone className="h-4 w-4" />,       color: 'text-blue-400',   bg: 'bg-blue-400/10' },
  phone4:            { icon: <Phone className="h-4 w-4" />,       color: 'text-blue-400',   bg: 'bg-blue-400/10' },
  email:             { icon: <Mail className="h-4 w-4" />,        color: 'text-purple-500', bg: 'bg-purple-500/10' },
  email2:            { icon: <Mail className="h-4 w-4" />,        color: 'text-purple-400', bg: 'bg-purple-400/10' },
  email3:            { icon: <Mail className="h-4 w-4" />,        color: 'text-purple-400', bg: 'bg-purple-400/10' },
  email4:            { icon: <Mail className="h-4 w-4" />,        color: 'text-purple-400', bg: 'bg-purple-400/10' },
  address:           { icon: <MapPin className="h-4 w-4" />,      color: 'text-green-500',  bg: 'bg-green-500/10' },
  vat:               { icon: <FileText className="h-4 w-4" />,    color: 'text-orange-500', bg: 'bg-orange-500/10' },
  father_name:       { icon: <User className="h-4 w-4" />,        color: 'text-text-secondary', bg: 'bg-border/5' },
  mother_name:       { icon: <User className="h-4 w-4" />,        color: 'text-text-secondary', bg: 'bg-border/5' },
  birthdate:         { icon: <CalendarDays className="h-4 w-4" />, color: 'text-teal-500',  bg: 'bg-teal-500/10' },
  amka:              { icon: <ShieldCheck className="h-4 w-4" />, color: 'text-indigo-500', bg: 'bg-indigo-500/10' },
  iban:              { icon: <CreditCard className="h-4 w-4" />,  color: 'text-green-600',  bg: 'bg-green-600/10' },
  at:                { icon: <ShieldCheck className="h-4 w-4" />, color: 'text-amber-500',  bg: 'bg-amber-500/10' },
  taxis_username:    { icon: <KeyRound className="h-4 w-4" />,    color: 'text-text-secondary', bg: 'bg-border/5' },
  taxis_password:    { icon: <KeyRound className="h-4 w-4" />,    color: 'text-text-secondary', bg: 'bg-border/5' },
};

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [client, setClient] = useState<Client | null>(null);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'info' | 'cases' | 'emails'>('info');
  const [caseSearch, setCaseSearch] = useState('');

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      fetchClient(id),
      supabase.from('cases').select('id, code, title, status, created_at').eq('client_id', id).order('created_at', { ascending: false }),
    ]).then(([c, { data: caseData }]) => {
      setClient(c);
      setCases(caseData ?? []);
    }).finally(() => setLoading(false));
  }, [id]);

  const filteredCases = useMemo(() => {
    const q = caseSearch.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter((c) => c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q));
  }, [cases, caseSearch]);

  if (loading) return (
    <div className="p-6 flex items-center gap-3 text-sm text-text-secondary animate-pulse-soft">
      <RotateCcw className="h-4 w-4 animate-spin" />
      Φόρτωση εντολέα…
    </div>
  );
  if (!client) return (
    <div className="p-6 flex items-center gap-3 text-sm text-text-secondary">
      <User className="h-4 w-4 opacity-40" />
      Ο εντολέας δεν βρέθηκε.
    </div>
  );

  return (
    <div className="p-6 space-y-5">
      {/* Back */}
      <button
        onClick={() => navigate('/clients')}
        className="animate-fade-in inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-text-primary transition-colors cursor-pointer group"
      >
        <ArrowLeft className="h-4 w-4 group-hover:-translate-x-0.5 transition-transform" />
        Εντολείς
      </button>

      {/* Header card */}
      <div className="animate-fade-in-up rounded-xl border border-border/10 bg-secondary-background px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <User className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h1 className="text-xl font-bold text-text-primary leading-tight">{client.name}</h1>
              <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                {client.job_title && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary">
                    {client.job_title}
                  </span>
                )}
                {client.contact_id && (
                  <button
                    onClick={() => navigate(`/contacts/${client.contact_id}`)}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                  >
                    Προβολή επαφής <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border/15 text-xs text-text-secondary shrink-0">
            <Lock className="h-3.5 w-3.5" />Μόνο προβολή
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="animate-fade-in-up flex gap-1 border-b border-border/10">
        {([['info', 'Στοιχεία'], ['cases', `Υποθέσεις${cases.length > 0 ? ` (${cases.length})` : ''}`], ['emails', 'Email']] as const).map(([tab, label]) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              activeTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Info tab */}
      {activeTab === 'info' && <div className="animate-fade-in-up stagger-1">
        <div className="rounded-xl border border-border/10 bg-secondary-background p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ['phone',          'Τηλέφωνο',             client.phone],
                ['phone2',         'Τηλέφωνο 2',           client.phone2],
                ['phone3',         'Τηλέφωνο 3',           client.phone3],
                ['phone4',         'Τηλέφωνο 4',           client.phone4],
                ['email',          'Email',                 client.email],
                ['email2',         'Email 2',               client.email2],
                ['email3',         'Email 3',               client.email3],
                ['email4',         'Email 4',               client.email4],
                ['address',        'Διεύθυνση',             client.address],
                ['vat',            'ΑΦΜ',                   client.vat],
                ['job_title',      'Ιδιότητα / Επάγγελμα', client.job_title],
                ['organization',   'Οργανισμός / Εταιρεία', client.organization],
                ['website',        'Website',               client.website],
                ['father_name',    'Όνομα πατρός',          client.father_name],
                ['mother_name',    'Όνομα μητρός',          client.mother_name],
                ['birthdate',      'Ημ/νία γέννησης',       client.birthdate ? formatDate(client.birthdate) : null],
                ['amka',           'ΑΜΚΑ',                  client.amka],
                ['iban',           'IBAN',                  client.iban],
                ['at',             'ΑΤ',                    client.at],
                ['taxis_username', 'Taxisnet Username',     client.taxis_username],
                ['taxis_password', 'Taxisnet Password',     client.taxis_password ?? null],
              ] as [keyof Client, string, string | null | undefined][]
            ).filter(([, , v]) => !!v).map(([k, label, value]) => {
              const meta = FIELD_META[k];
              return (
                <div key={k} className="flex items-center gap-3 rounded-xl border border-border/10 bg-background p-3.5">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta?.bg ?? 'bg-border/5'} ${meta?.color ?? 'text-text-secondary'}`}>
                    {meta?.icon ?? <FileText className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-text-secondary mb-0.5">{label}</div>
                    <div className="text-sm font-medium text-text-primary truncate">{value}</div>
                  </div>
                </div>
              );
            })}
          </div>
          {client.notes && (
            <div className="border-t border-border/10 pt-4">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider mb-2">Σημειώσεις</div>
              <p className="text-sm text-text-primary whitespace-pre-wrap leading-relaxed">{client.notes}</p>
            </div>
          )}
        </div>
      </div>}

      {/* Emails tab */}
      {activeTab === 'emails' && <div className="animate-fade-in-up stagger-1"><CaseEmails clientName={client.name} clientEmail={client.email} /></div>}

      {/* Cases tab */}
      {activeTab === 'cases' && <div className="animate-fade-in-up stagger-1 space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-text-primary">Υποθέσεις</h2>
          {cases.length > 0 && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
              {cases.length}
            </span>
          )}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary pointer-events-none" />
          <input
            className="input rounded-xl border-border/15 hover:border-border/30 focus:border-primary/40 focus:ring-2 focus:ring-primary/10 transition-colors w-full pl-9!"
            placeholder="Αναζήτηση με κωδικό ή τίτλο…"
            value={caseSearch}
            onChange={(e) => setCaseSearch(e.target.value)}
          />
        </div>

        <DataTable
          tableId="client-detail-cases"
          columns={CASE_COLUMNS}
          data={filteredCases}
          rowKey={(c) => c.id}
          onRowClick={(c) => navigate(`/cases/${c.id}`)}
          emptyState={
            <div className="flex flex-col items-center gap-2 py-8 text-text-secondary">
              <div className="w-12 h-12 rounded-2xl bg-border/5 flex items-center justify-center">
                <FileText className="h-6 w-6 opacity-30" />
              </div>
              <p className="text-sm">{caseSearch ? 'Δεν βρέθηκαν υποθέσεις.' : 'Δεν υπάρχουν υποθέσεις.'}</p>
            </div>
          }
        />
      </div>}
    </div>
  );
}
