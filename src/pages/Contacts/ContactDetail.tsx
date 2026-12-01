import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Phone, Mail, FileText, MapPin, Pencil, Check, X,
  /* ExternalLink, */ Trash2, Users, CalendarDays, ShieldCheck,
  CreditCard, KeyRound, RotateCcw, Briefcase, Building2, Globe, PhoneIncoming, PhoneCall, Plus, Link2, PlusCircle, Tag,
} from 'lucide-react';
import { formatDate } from '../../lib/dateUtils';
import { useAuth } from '../../auth';
import { fetchContact, fetchContactCases, updateContact, deleteContact /* , fetchLinkedClient */ } from './contactUtils';
import { createCase } from '../Cases/caseUtils';
import NewCaseModal from '../Cases/modals/NewCaseModal';
import type { CaseFormData } from '../Cases/types';
import { fetchContactRoles } from '../../lib/roleUtils';
import type { ContactRole } from '../../lib/roleUtils';
import { fetchCallsByContact, searchCallsForLinking, updateCall } from '../Calls/callUtils';
import type { Call } from '../Calls/types';
import NewCallModal from '../Calls/modals/NewCallModal';
import CaseEmails from '../Cases/components/CaseEmails';
import type { Contact, ContactCase } from './types';
// import type { Client } from '../Clients/types'; // Clients disabled

const STATUS_LABELS: Record<string, string> = {
  active: 'Ενεργή',
  pending: 'Εκκρεμής',
  closed: 'Κλειστή',
};

const STATUS_DOT: Record<string, string> = {
  active: 'bg-green-500',
  pending: 'bg-yellow-500',
  closed: 'bg-border',
};

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-green-500/10 text-green-500',
  pending: 'bg-yellow-500/10 text-yellow-500',
  closed: 'bg-border/20 text-text-secondary',
};

type FieldMeta = { icon: React.ReactNode; color: string; bg: string };

const FIELD_META: Record<string, FieldMeta> = {
  phone:               { icon: <Phone className="h-4 w-4" />,        color: 'text-blue-500',   bg: 'bg-blue-500/10' },
  phone2:              { icon: <Phone className="h-4 w-4" />,        color: 'text-blue-400',   bg: 'bg-blue-400/10' },
  phone3:              { icon: <Phone className="h-4 w-4" />,        color: 'text-blue-300',   bg: 'bg-blue-300/10' },
  phone4:              { icon: <Phone className="h-4 w-4" />,        color: 'text-blue-200',   bg: 'bg-blue-200/10' },
  email:               { icon: <Mail className="h-4 w-4" />,         color: 'text-purple-500', bg: 'bg-purple-500/10' },
  email2:              { icon: <Mail className="h-4 w-4" />,         color: 'text-purple-400', bg: 'bg-purple-400/10' },
  email3:              { icon: <Mail className="h-4 w-4" />,         color: 'text-purple-300', bg: 'bg-purple-300/10' },
  email4:              { icon: <Mail className="h-4 w-4" />,         color: 'text-purple-200', bg: 'bg-purple-200/10' },
  address:             { icon: <MapPin className="h-4 w-4" />,       color: 'text-green-500',  bg: 'bg-green-500/10' },
  vat:                 { icon: <FileText className="h-4 w-4" />,     color: 'text-orange-500', bg: 'bg-orange-500/10' },
  job_title:           { icon: <Briefcase className="h-4 w-4" />,   color: 'text-teal-500',   bg: 'bg-teal-500/10' },
  organization:        { icon: <Building2 className="h-4 w-4" />,   color: 'text-cyan-500',   bg: 'bg-cyan-500/10' },
  website:             { icon: <Globe className="h-4 w-4" />,        color: 'text-sky-500',    bg: 'bg-sky-500/10' },
  father_name:         { icon: <Users className="h-4 w-4" />,        color: 'text-slate-400',  bg: 'bg-slate-400/10' },
  mother_name:         { icon: <Users className="h-4 w-4" />,        color: 'text-slate-400',  bg: 'bg-slate-400/10' },
  birthdate:           { icon: <CalendarDays className="h-4 w-4" />, color: 'text-teal-500',   bg: 'bg-teal-500/10' },
  amka:                { icon: <ShieldCheck className="h-4 w-4" />,  color: 'text-indigo-500', bg: 'bg-indigo-500/10' },
  iban:                { icon: <CreditCard className="h-4 w-4" />,   color: 'text-green-500',  bg: 'bg-green-500/10' },
  at:                  { icon: <ShieldCheck className="h-4 w-4" />,  color: 'text-amber-500',  bg: 'bg-amber-500/10' },
  taxis_username:      { icon: <KeyRound className="h-4 w-4" />,     color: 'text-gray-400',   bg: 'bg-gray-400/10' },
  taxis_password:      { icon: <KeyRound className="h-4 w-4" />,     color: 'text-gray-400',   bg: 'bg-gray-400/10' },
};

export default function ContactDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const tenantId = profile?.tenant_id ?? '';

  const [contact, setContact] = useState<Contact | null>(null);
  const [cases, setCases] = useState<ContactCase[]>([]);
  const [roles, setRoles] = useState<ContactRole[]>([]);
  const [calls, setCalls] = useState<Call[]>([]);
  const [activeTab, setActiveTab] = useState<'info' | 'cases' | 'events' | 'emails'>('info');
  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [showLinkPanel, setShowLinkPanel] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const [linkResults, setLinkResults] = useState<Call[]>([]);
  const [linkSearching, setLinkSearching] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  // const [linkedClient, setLinkedClient] = useState<Client | null>(null); // Clients disabled
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Partial<Contact>>({});
  const [phoneSlots, setPhoneSlots] = useState(1);
  const [emailSlots, setEmailSlots] = useState(1);
  const [saving, setSaving] = useState(false);
  const [showNewCase, setShowNewCase] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id || !tenantId) return;
    setLoading(true);
    Promise.all([fetchContact(id), fetchContactCases(id), fetchCallsByContact(id)])
      .then(([c, cc, cls]) => {
        setContact(c);
        setForm(c ?? {});
        setCases(cc);
        setCalls(cls);
        // if (c?.is_client) fetchLinkedClient(id).then(setLinkedClient); // Clients disabled
      })
      .finally(() => setLoading(false));
  }, [id, tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    fetchContactRoles(tenantId).then(setRoles);
  }, [tenantId]);

  const roleMap = useMemo(() => new Map(roles.map(r => [r.name, r])), [roles]);

  const startEdit = () => {
    if (!contact) return;
    const c = contact;
    setForm(c);
    const phones = [c.phone, c.phone2, c.phone3, c.phone4];
    const emails = [c.email, c.email2, c.email3, c.email4];
    setPhoneSlots(Math.max(1, phones.filter(Boolean).length));
    setEmailSlots(Math.max(1, emails.filter(Boolean).length));
    setEditing(true);
    setError(null);
  };
  const cancelEdit = () => { setEditing(false); setError(null); };

  const saveEdit = async () => {
    if (!id || !form.name?.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const vat = form.vat ?? '', father_name = form.father_name ?? '', mother_name = form.mother_name ?? '';
      const amka = form.amka ?? '', iban = form.iban ?? '', at = form.at ?? '';
      const taxis_username = form.taxis_username ?? '', taxis_password = form.taxis_password ?? '';
      const notes = (form.notes ?? '').trimEnd();
      const custom_fields = (form.custom_fields ?? [])
        .map(f => ({ key: f.key.trim(), value: f.value.trim() }))
        .filter(f => f.key && f.value);
      await updateContact(id, {
        name: form.name, phone: form.phone ?? '', phone2: form.phone2 ?? '',
        phone3: form.phone3 ?? '', phone4: form.phone4 ?? '',
        email: form.email ?? '', email2: form.email2 ?? '',
        email3: form.email3 ?? '', email4: form.email4 ?? '', notes,
        vat, address: form.address ?? '',
        job_title: form.job_title ?? '', organization: form.organization ?? '', website: form.website ?? '',
        father_name, mother_name,
        birthdate: form.birthdate ?? '', amka, iban,
        at, taxis_username, taxis_password,
        // Not sent while still unknown (never pulled from Google), so Google's own fields are kept
        ...(customFieldsLocked ? {} : { custom_fields }),
      });

      // Google Contacts sync (incl. custom fields) happens server-side in contact-update
      setContact((prev) => prev ? { ...prev, ...form, notes, custom_fields: customFieldsLocked ? prev.custom_fields : custom_fields } : prev);
      setEditing(false);
    } catch (err: any) {
      setError(err?.message ?? 'Αποτυχία αποθήκευσης.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteContact(id);
      navigate('/contacts');
    } catch (err: any) {
      setError(err?.message ?? 'Αποτυχία διαγραφής.');
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleNewCase = async (data: CaseFormData) => {
    const created = await createCase(tenantId, data);
    navigate(`/cases/${created.id}`);
  };

  const set = (k: keyof Contact) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  // Linked to Google but custom fields never pulled yet → editing here could drop Google-only fields
  const customFieldsLocked = !!contact?.google_contact_id && contact?.custom_fields == null;

  const setCustomField = (i: number, part: 'key' | 'value', value: string) =>
    setForm((f) => ({
      ...f,
      custom_fields: (f.custom_fields ?? []).map((cf, j) => (j === i ? { ...cf, [part]: value } : cf)),
    }));
  const addCustomField = () =>
    setForm((f) => ({ ...f, custom_fields: [...(f.custom_fields ?? []), { key: '', value: '' }] }));
  const removeCustomField = (i: number) =>
    setForm((f) => ({ ...f, custom_fields: (f.custom_fields ?? []).filter((_, j) => j !== i) }));

  if (loading) return (
    <div className="flex items-center gap-3 p-8 text-sm text-text-secondary animate-pulse-soft">
      <RotateCcw className="h-4 w-4 animate-spin" /> Φόρτωση επαφής…
    </div>
  );
  if (!contact) return <div className="p-6 text-sm text-text-secondary">Η επαφή δεν βρέθηκε.</div>;

  return (
    <div className="p-6 space-y-6">
      {/* Back */}
      <button
        onClick={() => navigate('/contacts')}
        className="animate-fade-in inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        Επαφές
      </button>

      {/* Header card */}
      <div className="animate-fade-in-up rounded-2xl border border-border/10 bg-secondary-background p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
              <Users className="h-6 w-6 text-primary" />
            </div>
            <div className="space-y-1">
              {editing ? (
                <input
                  className="input text-xl font-bold w-full max-w-sm"
                  value={form.name ?? ''}
                  onChange={set('name')}
                  required
                />
              ) : (
                <h1 className="text-xl font-bold text-text-primary">{contact.name}</h1>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                {contact.is_client && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-primary/15 text-primary border border-primary/20">
                    Εντολέας
                  </span>
                )}
                {/* Clients disabled — no longer used
                {contact.is_client && linkedClient && (
                  <button
                    onClick={() => navigate(`/clients/${linkedClient.id}`)}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                  >
                    Προβολή εντολέα <ExternalLink className="h-3 w-3" />
                  </button>
                )}
                */}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {editing ? (
              <>
                <button
                  onClick={cancelEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-text-secondary border border-border/15 hover:border-border/30 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" /> Ακύρωση
                </button>
                <button
                  onClick={saveEdit}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {saving ? <RotateCcw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  {saving ? 'Αποθήκευση…' : 'Αποθήκευση'}
                </button>
              </>
            ) : confirmDelete ? (
              <>
                <span className="text-sm text-text-secondary">Σίγουρα;</span>
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-text-secondary border border-border/15 hover:border-border/30 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" /> Ακύρωση
                </button>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium bg-danger/10 text-danger hover:bg-danger/20 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deleting ? <RotateCcw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  {deleting ? 'Διαγραφή…' : 'Διαγραφή'}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-text-secondary hover:text-danger hover:bg-danger/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Διαγραφή
                </button>
                <button
                  onClick={startEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-text-secondary border border-border/15 hover:border-border/30 hover:text-text-primary transition-colors cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" /> Επεξεργασία
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="animate-fade-in rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="animate-fade-in-up flex gap-1 border-b border-border/10">
        {([
          ['info', 'Στοιχεία'],
          ['cases', `Υποθέσεις${cases.length > 0 ? ` (${cases.length})` : ''}`],
          ['events', `Γεγονότα${calls.length > 0 ? ` (${calls.length})` : ''}`],
          ['emails', 'Email'],
        ] as const).map(([tab, label]) => (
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
      {activeTab === 'info' && <div className="animate-fade-in-up stagger-1 rounded-xl border border-border/10 bg-secondary-background p-5 space-y-4">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Phones */}
            {(['phone', 'phone2', 'phone3', 'phone4'] as const).slice(0, phoneSlots).map((key, i) => (
              <div key={key}>
                <label className="block text-xs text-text-secondary mb-1">{i === 0 ? 'Τηλέφωνο' : `Τηλέφωνο ${i + 1}`}</label>
                <input className="input w-full" value={(form[key] as string) ?? ''} onChange={set(key)} />
              </div>
            ))}
            {phoneSlots < 4 && (
              <div className="flex items-end">
                <button type="button" onClick={() => setPhoneSlots(s => s + 1)} className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-primary transition-colors cursor-pointer pb-0.5">
                  <PlusCircle className="h-3.5 w-3.5" /> Τηλέφωνο
                </button>
              </div>
            )}
            {/* Emails */}
            {(['email', 'email2', 'email3', 'email4'] as const).slice(0, emailSlots).map((key, i) => (
              <div key={key}>
                <label className="block text-xs text-text-secondary mb-1">{i === 0 ? 'Email' : `Email ${i + 1}`}</label>
                <input className="input w-full" value={(form[key] as string) ?? ''} onChange={set(key)} />
              </div>
            ))}
            {emailSlots < 4 && (
              <div className="flex items-end">
                <button type="button" onClick={() => setEmailSlots(s => s + 1)} className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-primary transition-colors cursor-pointer pb-0.5">
                  <PlusCircle className="h-3.5 w-3.5" /> Email
                </button>
              </div>
            )}
            {([
              ['vat', 'ΑΦΜ'],
              ['job_title', 'Επαγγελματική Ιδιότητα'],
              ['organization', 'Οργανισμός / Εταιρεία'],
              ['website', 'Ιστοσελίδα'],
              ['address', 'Διεύθυνση'],
              ['father_name', 'Όνομα πατρός'],
              ['mother_name', 'Όνομα μητρός'],
              ['amka', 'ΑΜΚΑ'],
              ['iban', 'IBAN'],
              ['at', 'ΑΤ (Αστυνομική Ταυτότητα)'],
              ['taxis_username', 'Taxisnet Username'],
            ] as [keyof Contact, string][]).map(([k, label]) => (
              <div key={k}>
                <label className="block text-xs text-text-secondary mb-1">{label}</label>
                <input className="input w-full" value={(form[k] as string) ?? ''} onChange={set(k)} />
              </div>
            ))}
            <div>
              <label className="block text-xs text-text-secondary mb-1">Taxisnet Password</label>
              <input className="input w-full" value={(form.taxis_password as string) ?? ''} onChange={set('taxis_password')} />
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Ημ/νία γέννησης</label>
              <input className="input w-full" type="date" value={(form.birthdate as string) ?? ''} onChange={set('birthdate')} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-text-secondary mb-1">Σημειώσεις</label>
              <textarea className="input w-full resize-none" rows={3} value={(form.notes as string) ?? ''} onChange={set('notes')} />
            </div>
            {/* Extra Google custom fields */}
            <div className="sm:col-span-2 space-y-2">
              <label className="block text-xs text-text-secondary">Επιπλέον πεδία (Google custom fields)</label>
              {customFieldsLocked ? (
                <p className="text-xs text-text-secondary">
                  Πατήστε πρώτα «Google Sync» στη λίστα επαφών για να φορτωθούν τα επιπλέον πεδία.
                </p>
              ) : (
                <>
                  {(form.custom_fields ?? []).map((cf, i) => (
                    <div key={i} className="flex gap-2">
                      <input className="input w-2/5" placeholder="Ετικέτα" value={cf.key} onChange={e => setCustomField(i, 'key', e.target.value)} />
                      <input className="input flex-1" placeholder="Τιμή" value={cf.value} onChange={e => setCustomField(i, 'value', e.target.value)} />
                      <button type="button" onClick={() => removeCustomField(i)} className="p-2 rounded-lg text-text-secondary hover:text-danger hover:bg-danger/10 transition-colors cursor-pointer">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button type="button" onClick={addCustomField} className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-primary transition-colors cursor-pointer">
                    <PlusCircle className="h-3.5 w-3.5" /> Πεδίο
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                ['phone', 'Τηλέφωνο', contact.phone],
                ['phone2', 'Τηλέφωνο 2', contact.phone2],
                ['phone3', 'Τηλέφωνο 3', contact.phone3],
                ['phone4', 'Τηλέφωνο 4', contact.phone4],
                ['email', 'Email', contact.email],
                ['email2', 'Email 2', contact.email2],
                ['email3', 'Email 3', contact.email3],
                ['email4', 'Email 4', contact.email4],
                ['job_title', 'Επαγγελματική Ιδιότητα', contact.job_title],
                ['organization', 'Οργανισμός / Εταιρεία', contact.organization],
                ['website', 'Ιστοσελίδα', contact.website],
                ['address', 'Διεύθυνση', contact.address],
                ['vat', 'ΑΦΜ', contact.vat],
                ['father_name', 'Όνομα πατρός', contact.father_name],
                ['mother_name', 'Όνομα μητρός', contact.mother_name],
                ['birthdate', 'Ημ/νία γέννησης', contact.birthdate ? formatDate(contact.birthdate) : null],
                ['amka', 'ΑΜΚΑ', contact.amka],
                ['iban', 'IBAN', contact.iban],
                ['at', 'ΑΤ', contact.at],
                ['taxis_username', 'Taxisnet Username', contact.taxis_username],
                ['taxis_password', 'Taxisnet Password', contact.taxis_password],
              ] as [string, string, string | null | undefined][]).map(([key, label, val]) =>
                val ? (
                  <InfoCard
                    key={key}
                    icon={(FIELD_META[key] ?? FIELD_META.vat).icon}
                    iconColor={(FIELD_META[key] ?? FIELD_META.vat).color}
                    iconBg={(FIELD_META[key] ?? FIELD_META.vat).bg}
                    label={label}
                    value={<span className="text-sm text-text-primary">{val}</span>}
                  />
                ) : null
              )}
              {(contact.custom_fields ?? []).map((cf, i) => (
                <InfoCard
                  key={`cf-${i}`}
                  icon={<Tag className="h-4 w-4" />}
                  iconColor="text-pink-500"
                  iconBg="bg-pink-500/10"
                  label={cf.key}
                  value={<span className="text-sm text-text-primary">{cf.value}</span>}
                />
              ))}
            </div>
            {contact.notes && (
              <div className="border-t border-border/10 pt-4">
                <p className="text-xs text-text-secondary mb-1">Σημειώσεις</p>
                <p className="text-sm text-text-primary whitespace-pre-wrap">{contact.notes}</p>
              </div>
            )}
          </>
        )}
      </div>}

      {/* Cases / Events / Emails tabs */}
      <div className="animate-fade-in-up stagger-2 space-y-3">
        {activeTab === 'cases' && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowNewCase(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border/15 text-xs text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Νέα Υπόθεση
            </button>
          </div>
        )}
        {activeTab === 'cases' && (
          cases.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-text-secondary">
              <div className="w-10 h-10 rounded-xl bg-border/5 flex items-center justify-center">
                <Briefcase className="h-5 w-5 opacity-30" />
              </div>
              <p className="text-sm">Η επαφή δεν είναι συνδεδεμένη σε καμία υπόθεση.</p>
            </div>
          ) : (
            <div className="rounded-xl border border-border/10 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-white/3 border-b border-border/10 text-text-secondary text-xs uppercase tracking-wider">
                    <th className="text-left px-4 py-2.5 font-medium">Κωδικός</th>
                    <th className="text-left px-4 py-2.5 font-medium">Τίτλος</th>
                    <th className="text-left px-4 py-2.5 font-medium">Ρόλος</th>
                    <th className="text-left px-4 py-2.5 font-medium">Κατάσταση</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/10">
                  {cases.map((c) => (
                    <tr
                      key={c.case_id}
                      onClick={() => navigate(`/cases/${c.case_id}`)}
                      className="hover:bg-white/3 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono text-xs text-text-secondary">{c.code}</td>
                      <td className="px-4 py-2.5 text-text-primary">{c.title}</td>
                      <td className="px-4 py-2.5">
                        {c.role ? (() => {
                          const r = roleMap.get(c.role!);
                          return r ? (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium"
                              style={{ backgroundColor: r.color + '25', color: r.color }}
                            >
                              <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                              {c.role}
                            </span>
                          ) : (
                            <span className="text-xs text-text-secondary">{c.role}</span>
                          );
                        })() : (
                          <span className="text-xs text-text-secondary">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE[c.status] ?? STATUS_BADGE.closed}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[c.status] ?? 'bg-border'}`} />
                          {STATUS_LABELS[c.status] ?? c.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {activeTab === 'events' && (
          <div className="space-y-3">
            {/* Action buttons */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowNewCallModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border/15 text-xs text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Νέο Γεγονός
              </button>
              <button
                onClick={() => { setShowLinkPanel(v => !v); setLinkQuery(''); setLinkResults([]); }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border/15 text-xs text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                Σύνδεση Γεγονότος
              </button>
            </div>

            {/* Link panel */}
            {showLinkPanel && (
              <div className="rounded-xl border border-border/10 bg-secondary-background p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-text-primary">Αναζήτηση γεγονότος για σύνδεση</p>
                  <button onClick={() => setShowLinkPanel(false)} className="p-1 rounded hover:bg-white/5 text-text-secondary cursor-pointer">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Όνομα, τηλέφωνο ή περιγραφή…"
                  value={linkQuery}
                  onChange={async e => {
                    const q = e.target.value;
                    setLinkQuery(q);
                    if (q.trim().length < 2) { setLinkResults([]); return; }
                    setLinkSearching(true);
                    try {
                      const res = await searchCallsForLinking(tenantId, q);
                      setLinkResults(res);
                    } finally {
                      setLinkSearching(false);
                    }
                  }}
                  className="w-full bg-background border border-border/15 rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary outline-none focus:border-primary/40"
                />
                {linkSearching && <p className="text-xs text-text-secondary">Αναζήτηση…</p>}
                {!linkSearching && linkQuery.trim().length >= 2 && linkResults.length === 0 && (
                  <p className="text-xs text-text-secondary">Δεν βρέθηκαν αποτελέσματα.</p>
                )}
                {linkResults.length > 0 && (
                  <div className="divide-y divide-border/10 rounded-lg border border-border/10 overflow-hidden">
                    {linkResults.map(call => (
                      <div key={call.id} className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-white/3 transition-colors">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-text-primary truncate">{call.caller_name || '—'}</p>
                          <p className="text-xs text-text-secondary truncate">{call.description || call.phone || '—'} · {new Date(call.created_at).toLocaleDateString('el-GR')}</p>
                        </div>
                        <button
                          disabled={linking === call.id}
                          onClick={async () => {
                            setLinking(call.id);
                            try {
                              await updateCall(call.id, { contact_id: contact.id });
                              const updated = await fetchCallsByContact(id!);
                              setCalls(updated);
                              setLinkResults(r => r.filter(c => c.id !== call.id));
                            } finally {
                              setLinking(null);
                            }
                          }}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {linking === call.id ? <RotateCcw className="h-3 w-3 animate-spin" /> : 'Σύνδεση'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Call list */}
            {calls.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-text-secondary">
                <div className="w-10 h-10 rounded-xl bg-border/5 flex items-center justify-center">
                  <PhoneCall className="h-5 w-5 opacity-30" />
                </div>
                <p className="text-sm">Δεν υπάρχουν γεγονότα για αυτή την επαφή.</p>
              </div>
            ) : (
              <div className="rounded-xl border border-border/10 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-white/3 border-b border-border/10 text-text-secondary text-xs uppercase tracking-wider">
                      <th className="text-left px-4 py-2.5 font-medium">Τύπος</th>
                      <th className="text-left px-4 py-2.5 font-medium">Τηλέφωνο</th>
                      <th className="text-left px-4 py-2.5 font-medium">Υπόθεση</th>
                      <th className="text-left px-4 py-2.5 font-medium">Περιγραφή</th>
                      <th className="text-left px-4 py-2.5 font-medium">Ημ/νία</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/10">
                    {calls.map(call => (
                      <tr key={call.id} className="hover:bg-white/3 transition-colors">
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1 text-xs">
                            {call.direction === 'inperson'
                              ? <PhoneCall className="h-3.5 w-3.5 text-teal-400" />
                              : <PhoneIncoming className="h-3.5 w-3.5 text-blue-400" />}
                            <span className="text-text-secondary">
                              {call.direction === 'inperson' ? 'Αυτοπρόσωπα' : 'Τηλέφωνο'}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-text-secondary font-mono text-xs">{call.phone ?? '—'}</td>
                        <td className="px-4 py-2.5">
                          {call.case_code ? (
                            <button
                              onClick={() => navigate(`/cases/${call.case_id}`)}
                              className="text-xs text-primary hover:underline cursor-pointer font-mono"
                            >
                              {call.case_code}
                            </button>
                          ) : (
                            <span className="text-xs text-orange-400">Χωρίς υπόθεση</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-text-secondary text-xs max-w-xs truncate">{call.description ?? '—'}</td>
                        <td className="px-4 py-2.5 text-text-secondary text-xs whitespace-nowrap">
                          {new Date(call.created_at).toLocaleDateString('el-GR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'emails' && (
          <CaseEmails clientName={contact.name} clientEmail={contact.email} />
        )}
      </div>

      <NewCallModal
        open={showNewCallModal}
        onClose={() => setShowNewCallModal(false)}
        onCreated={async () => {
          setShowNewCallModal(false);
          const updated = await fetchCallsByContact(id!);
          setCalls(updated);
        }}
        initialContactId={contact.id}
        initialContactName={contact.name}
      />

      <NewCaseModal
        open={showNewCase}
        onClose={() => setShowNewCase(false)}
        onSubmit={handleNewCase}
        tenantId={tenantId}
        defaultContact={{ id: contact.id, name: contact.name }}
      />
    </div>
  );
}

function InfoCard({
  icon, iconColor, iconBg, label, value,
}: {
  icon: React.ReactNode;
  iconColor: string;
  iconBg: string;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg bg-background px-3 py-2.5">
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${iconBg} ${iconColor}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs text-text-secondary mb-0.5">{label}</p>
        {value}
      </div>
    </div>
  );
}
