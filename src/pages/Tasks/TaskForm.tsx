import { useEffect, useState } from 'react';
import { Search, X, Plus, Link2, Clock } from 'lucide-react';
import { searchCasesForCall } from '../Calls/callUtils';
import {
  TASK_CATEGORIES, searchTasks, fetchLinkedTasks, createTask, fetchCategoryRates, calcTaskAmount,
  type TaskCategory, type LegalActData, type AppointmentData, type CourtData, type Task, type LinkedTask, type CategoryRate,
} from './taskUtils';

export type TaskFormValues = {
  title: string;
  description: string;
  due_date: string;
  due_time: string;
  case_id: string;
  category: TaskCategory | '';
  extra_data: LegalActData | AppointmentData | null;
  hours: number | null;
  linked_task_ids: string[];
};

type Props = {
  tenantId: string;
  initial?: Partial<TaskFormValues> & { id?: string; case_code?: string; case_title?: string; case_client_name?: string };
  hideCaseField?: boolean;
  hideLinkedTasks?: boolean;
  saving: boolean;
  error: string | null;
  onSubmit: (values: TaskFormValues) => void;
  onCancel: () => void;
  submitLabel?: string;
};

const emptyLegalAct = (): LegalActData => ({
  protocol_number: '', creation_date: '', authority: '', gak: '', eak: '',
  decision: { number: '', date: '', description: '' },
});
const emptyAppointment = (): AppointmentData => ({ start_datetime: '', end_datetime: '' });
const emptyCourt = (): CourtData => ({ start_datetime: '', end_datetime: '', decision_number: '', decision_date: '' });

function legalActFromData(d: LegalActData | null | undefined): LegalActData {
  return {
    protocol_number: d?.protocol_number ?? '',
    creation_date: d?.creation_date ?? '',
    authority: d?.authority ?? '',
    gak: d?.gak ?? '',
    eak: d?.eak ?? '',
    decision: {
      number: d?.decision?.number ?? '',
      date: d?.decision?.date ?? '',
      description: d?.decision?.description ?? '',
    },
  };
}

function appointmentFromData(d: AppointmentData | null | undefined): AppointmentData {
  return { start_datetime: d?.start_datetime ?? '', end_datetime: d?.end_datetime ?? '' };
}

function courtFromData(d: CourtData | null | undefined): CourtData {
  return {
    start_datetime: d?.start_datetime ?? '',
    end_datetime: d?.end_datetime ?? '',
    decision_number: d?.decision_number ?? '',
    decision_date: d?.decision_date ?? '',
  };
}

function buildDescriptionFromFields(category: TaskCategory | '', legalAct: LegalActData, appointment: AppointmentData, court: CourtData): string {
  const lines: string[] = [];
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const fmtDate = (iso: string) => {
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  if (category === 'legal_act' || category === 'lawsuit') {
    if (category === 'legal_act' && legalAct.protocol_number) lines.push(`Αρ. Πρωτοκόλου: ${legalAct.protocol_number}`);
    if (legalAct.creation_date) lines.push(`Ημ. Κατάθεσης: ${fmtDate(legalAct.creation_date)}`);
    if (legalAct.authority) lines.push(`${category === 'lawsuit' ? 'Αρμόδιο Δικαστήριο' : 'Αρμόδια Αρχή'}: ${legalAct.authority}`);
    if (legalAct.gak) lines.push(`ΓΑΚ: ${legalAct.gak}`);
    if (legalAct.eak) lines.push(`ΕΑΚ: ${legalAct.eak}`);
    const dec = legalAct.decision;
    if (dec?.number) lines.push(`Αρ. Απόφασης: ${dec.number}`);
    if (dec?.date) lines.push(`Ημ. Απόφασης: ${fmtDate(dec.date)}`);
    if (dec?.description) lines.push(dec.description);
  } else if (category === 'appointment') {
    if (appointment.start_datetime) lines.push(`Έναρξη: ${fmt(appointment.start_datetime)}`);
    if (appointment.end_datetime) lines.push(`Λήξη: ${fmt(appointment.end_datetime)}`);
  } else if (category === 'court') {
    if (court.start_datetime) lines.push(`Έναρξη: ${fmt(court.start_datetime)}`);
    if (court.end_datetime) lines.push(`Λήξη: ${fmt(court.end_datetime)}`);
    if (court.decision_number) lines.push(`Αρ. Απόφασης: ${court.decision_number}`);
    if (court.decision_date) lines.push(`Ημ. Έκδοσης: ${fmtDate(court.decision_date)}`);
  }
  return lines.join('\n');
}

export function buildExtraData(category: TaskCategory | '', legalAct: LegalActData, appointment: AppointmentData, court: CourtData): LegalActData | AppointmentData | CourtData | null {
  if (category === 'legal_act' || category === 'lawsuit') {
    const d: LegalActData = {};
    if (category === 'legal_act' && legalAct.protocol_number) d.protocol_number = legalAct.protocol_number;
    if (legalAct.creation_date) d.creation_date = legalAct.creation_date;
    if (legalAct.authority) d.authority = legalAct.authority;
    if (legalAct.gak) d.gak = legalAct.gak;
    if (legalAct.eak) d.eak = legalAct.eak;
    const dec = legalAct.decision ?? {};
    if (dec.number || dec.date || dec.description) {
      d.decision = {};
      if (dec.number) d.decision.number = dec.number;
      if (dec.date) d.decision.date = dec.date;
      if (dec.description) d.decision.description = dec.description;
    }
    return Object.keys(d).length ? d : null;
  }
  if (category === 'court') {
    const d: CourtData = {};
    if (court.start_datetime) d.start_datetime = court.start_datetime;
    if (court.end_datetime) d.end_datetime = court.end_datetime;
    if (court.decision_number) d.decision_number = court.decision_number;
    if (court.decision_date) d.decision_date = court.decision_date;
    return Object.keys(d).length ? d : null;
  }
  if (category === 'appointment') {
    const d: AppointmentData = {};
    if (appointment.start_datetime) d.start_datetime = appointment.start_datetime;
    if (appointment.end_datetime) d.end_datetime = appointment.end_datetime;
    return Object.keys(d).length ? d : null;
  }
  return null;
}

export function taskToFormValues(task: Task): TaskFormValues {
  return {
    title: task.title,
    description: task.description ?? '',
    due_date: task.due_date ?? '',
    due_time: task.due_time ?? '',
    case_id: task.case_id ?? '',
    category: task.category ?? '',
    extra_data: task.extra_data ?? null,
    hours: task.hours ?? null,
    linked_task_ids: task.linked_tasks?.map(t => t.id) ?? [],
  };
}

function buildTitlePrefix(caseCode: string | undefined, _clientName: string | undefined, cat: TaskCategory | ''): string {
  const parts: string[] = [];
  if (caseCode) parts.push(caseCode);
  if (cat) parts.push(TASK_CATEGORIES[cat]);
  return parts.length ? parts.join(' - ') + ' - ' : '';
}

// Removes a leading case code and/or category label already typed into the title (e.g. a
// task imported from Google Calendar, or a saved title whose trailing " - " was trimmed), so
// the prefix shown beside the input isn't duplicated in the saved title.
function stripTitlePrefix(title: string, caseCode: string | undefined, cat: TaskCategory | ''): string {
  let rest = title;
  for (const seg of [caseCode, cat ? TASK_CATEGORIES[cat] : undefined]) {
    if (!seg) continue;
    const trimmed = rest.trimStart();
    if (trimmed.toLocaleLowerCase() === seg.toLocaleLowerCase() || trimmed.toLocaleLowerCase() === (seg + ' -').toLocaleLowerCase()) {
      rest = '';
    } else if (trimmed.toLocaleLowerCase().startsWith((seg + ' - ').toLocaleLowerCase())) {
      rest = trimmed.slice(seg.length + 3);
    }
  }
  return rest;
}

export default function TaskForm({ tenantId, initial, hideCaseField, hideLinkedTasks, saving, error, onSubmit, onCancel, submitLabel = 'Δημιουργία' }: Props) {
  const initPrefix = buildTitlePrefix(initial?.case_code, initial?.case_client_name, initial?.category ?? '');
  const initBody = stripTitlePrefix(initial?.title ?? '', initial?.case_code, initial?.category ?? '');
  const [titleBody, setTitleBody] = useState(initBody);
  const [titlePrefix, setTitlePrefix] = useState(initPrefix);
  const title = titleBody.trim() ? titlePrefix + titleBody : titlePrefix.replace(/ - $/, '');

  const initExtra = initial?.extra_data;
  const initCategory = initial?.category ?? '';
  const initLegalAct = (initCategory === 'legal_act' || initCategory === 'lawsuit') ? legalActFromData(initExtra as LegalActData) : emptyLegalAct();
  const initAppointment = initCategory === 'appointment' ? appointmentFromData(initExtra as AppointmentData) : emptyAppointment();
  const initCourt = initCategory === 'court' ? courtFromData(initExtra as CourtData) : emptyCourt();
  const initAutoDesc = buildDescriptionFromFields(initCategory, initLegalAct, initAppointment, initCourt);
  const initFullDesc = initial?.description ?? '';
  const initExtraNotes = initFullDesc.startsWith(initAutoDesc)
    ? initFullDesc.slice(initAutoDesc.length).replace(/^\n/, '')
    : initAutoDesc ? initFullDesc : initFullDesc;
  const [description, setDescription] = useState(initAutoDesc);
  const [extraNotes, setExtraNotes] = useState(initExtraNotes);
  const [due_date, setDueDate] = useState(initial?.due_date ?? '');
  const [due_time, setDueTime] = useState(initial?.due_time ?? '');
  const [case_id, setCaseId] = useState(initial?.case_id ?? '');
  const [category, setCategory] = useState<TaskCategory | ''>(initCategory);

  const [legalAct, setLegalAct] = useState<LegalActData>(initLegalAct);
  const [appointment, setAppointment] = useState<AppointmentData>(initAppointment);
  const [court, setCourt] = useState<CourtData>(initCourt);

  const [hours, setHours] = useState<string>(initial?.hours != null ? String(initial.hours) : '');
  const [rates, setRates] = useState<CategoryRate[]>([]);

  useEffect(() => {
    const built = buildDescriptionFromFields(category, legalAct, appointment, court);
    setDescription(built);
    if (!initial?.id && built) setExtraNotes(n => n || '-------\n');
    if (!initial?.id && !built) setExtraNotes(n => n === '-------\n' ? '' : n);
  }, [
    category,
    legalAct.protocol_number, legalAct.creation_date, legalAct.authority, legalAct.gak, legalAct.eak,
    legalAct.decision?.number, legalAct.decision?.date, legalAct.decision?.description,
    appointment.start_datetime, appointment.end_datetime,
    court.start_datetime, court.end_datetime, court.decision_number, court.decision_date,
  ]);

  useEffect(() => {
    if (!tenantId) return;
    fetchCategoryRates(tenantId).then(setRates).catch(() => {});
  }, [tenantId]);

  const calculatedAmount = calcTaskAmount(hours !== '' ? parseFloat(hours) : null, rates, category || null);

  // Linked tasks
  const [linkedTasks, setLinkedTasks] = useState<LinkedTask[]>([]);
  const [taskQuery, setTaskQuery] = useState('');
  const [taskOptions, setTaskOptions] = useState<LinkedTask[]>([]);
  const [searchingTasks, setSearchingTasks] = useState(false);
  const [showTaskSearch, setShowTaskSearch] = useState(false);
  const [showNewTaskModal, setShowNewTaskModal] = useState(false);

  const [selectedCase, setSelectedCase] = useState<{ id: string; code: string; title: string; client_name?: string } | null>(
    initial?.case_code ? { id: initial.case_id ?? '', code: initial.case_code, title: initial.case_title ?? '', client_name: initial.case_client_name } : null
  );
  const [caseQuery, setCaseQuery] = useState('');
  const [caseOptions, setCaseOptions] = useState<{ id: string; code: string; title: string; client_name?: string }[]>([]);
  const [searchingCases, setSearchingCases] = useState(false);
  const [showCaseSearch, setShowCaseSearch] = useState(false);

  useEffect(() => {
    if (!caseQuery.trim() || !tenantId) { setCaseOptions([]); return; }
    const t = setTimeout(async () => {
      setSearchingCases(true);
      const results = await searchCasesForCall(tenantId, caseQuery.trim());
      setCaseOptions(results);
      setSearchingCases(false);
    }, 250);
    return () => clearTimeout(t);
  }, [caseQuery, tenantId]);

  // Load existing linked tasks when editing
  useEffect(() => {
    if (!initial?.id) return;
    fetchLinkedTasks(initial.id).then(setLinkedTasks).catch(() => {});
  }, [initial?.id]);

  // Task search
  useEffect(() => {
    if (!taskQuery.trim() || !tenantId) { setTaskOptions([]); return; }
    const t = setTimeout(async () => {
      setSearchingTasks(true);
      const excludeId = initial?.id;
      const results = await searchTasks(tenantId, taskQuery.trim(), excludeId);
      setTaskOptions(results.filter(r => !linkedTasks.some(lt => lt.id === r.id)));
      setSearchingTasks(false);
    }, 250);
    return () => clearTimeout(t);
  }, [taskQuery, tenantId, linkedTasks]);

  const selectCase = (c: { id: string; code: string; title: string; client_name?: string }) => {
    setSelectedCase(c);
    setCaseId(c.id);
    setShowCaseSearch(false);
    setCaseQuery('');
    setCaseOptions([]);
    setTitlePrefix(buildTitlePrefix(c.code, c.client_name, category));
    setTitleBody(b => stripTitlePrefix(b, c.code, category));
  };

  const clearCase = () => {
    setSelectedCase(null);
    setCaseId('');
    setTitlePrefix(buildTitlePrefix(undefined, undefined, category));
  };

  const setLA = (k: keyof LegalActData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setLegalAct(f => ({ ...f, [k]: e.target.value }));
  const setDecision = (k: keyof NonNullable<LegalActData['decision']>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setLegalAct(f => ({ ...f, decision: { ...f.decision, [k]: e.target.value } }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleBody.trim() && !titlePrefix) return;
    if (!title.trim()) return;
    const fullDescription = description + (extraNotes.trim() ? '\n' + extraNotes : '');
    onSubmit({
      title, description: fullDescription, due_date, due_time, case_id, category,
      extra_data: buildExtraData(category, legalAct, appointment, court),
      hours: hours !== '' ? parseFloat(hours) : null,
      linked_task_ids: linkedTasks.map(t => t.id),
    });
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs text-text-secondary mb-1">Τίτλος <span className="text-danger">*</span></label>
          <div className="flex items-center input w-full gap-0 p-0 overflow-hidden">
            {titlePrefix && (
              <span className="shrink-0 px-3 py-2 text-sm text-text-secondary bg-white/4 border-r border-border/10 whitespace-nowrap select-none">
                {titlePrefix}
              </span>
            )}
            <input
              className="flex-1 bg-transparent px-3 py-2 text-sm outline-none min-w-0"
              value={titleBody}
              onChange={e => setTitleBody(e.target.value)}
              required={!titlePrefix}
              autoFocus
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-text-secondary mb-1">Κατηγορία</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { setCategory(''); setTitlePrefix(buildTitlePrefix(selectedCase?.code, selectedCase?.client_name, '')); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${!category ? 'bg-primary text-white' : 'bg-white/5 text-text-secondary hover:bg-white/10'}`}>
              Καμία
            </button>
            {(Object.keys(TASK_CATEGORIES) as TaskCategory[]).map(cat => (
              <button key={cat} type="button" onClick={() => { setCategory(cat); setTitlePrefix(buildTitlePrefix(selectedCase?.code, selectedCase?.client_name, cat)); setTitleBody(b => stripTitlePrefix(b, selectedCase?.code, cat)); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${category === cat ? 'bg-primary text-white' : 'bg-white/5 text-text-secondary hover:bg-white/10'}`}>
                {TASK_CATEGORIES[cat]}
              </button>
            ))}
          </div>
        </div>

        <div className={`grid grid-cols-1 gap-4 ${!hideCaseField ? 'sm:grid-cols-2' : ''}`}>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs text-text-secondary mb-1">Ημερομηνία</label>
              <input type="date" className="input w-full" value={due_date} onChange={e => setDueDate(e.target.value)} />
            </div>
            <div className="w-32">
              <label className="block text-xs text-text-secondary mb-1">Ώρα</label>
              <input type="time" className="input w-full" value={due_time} onChange={e => setDueTime(e.target.value)} />
            </div>
          </div>
          {!hideCaseField && (
            <div>
              <label className="block text-xs text-text-secondary mb-1">Υπόθεση</label>
              {selectedCase ? (
                <div className="flex items-center gap-2 input">
                  <span className="font-mono text-xs text-text-secondary">{selectedCase.code}</span>
                  <span className="text-sm text-text-primary flex-1 truncate">{selectedCase.title}</span>
                  <button type="button" onClick={clearCase} className="text-text-secondary hover:text-danger cursor-pointer shrink-0">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  {!showCaseSearch ? (
                    <button type="button" onClick={() => setShowCaseSearch(true)}
                      className="w-full flex items-center gap-2 input text-text-secondary hover:text-text-primary cursor-pointer">
                      <Search className="h-3.5 w-3.5 shrink-0" />
                      <span className="text-sm">Επιλογή υπόθεσης</span>
                    </button>
                  ) : (
                    <input className="input w-full" placeholder="Αναζήτηση…" value={caseQuery}
                      onChange={e => setCaseQuery(e.target.value)} autoFocus
                      onBlur={() => { if (!caseQuery.trim()) setShowCaseSearch(false); }} />
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {showCaseSearch && caseOptions.length > 0 && (
          <div className="rounded-lg border border-border/10 overflow-hidden divide-y divide-border/10 -mt-2">
            {searchingCases && <p className="px-3 py-2 text-xs text-text-secondary">Αναζήτηση…</p>}
            {caseOptions.map(c => (
              <button key={c.id} type="button" onClick={() => selectCase(c)}
                className="w-full flex items-center gap-3 px-3 py-2 hover:bg-white/5 cursor-pointer transition-colors text-left">
                <span className="font-mono text-xs text-text-secondary shrink-0">{c.code}</span>
                <span className="text-sm text-text-primary truncate">{c.title}</span>
              </button>
            ))}
          </div>
        )}

        {/* Extra fields: Νομικές Πράξεις / Αγωγή */}
        {(category === 'legal_act' || category === 'lawsuit') && (
          <div className="space-y-3 rounded-xl border border-border/10 p-4">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              {category === 'lawsuit' ? 'Στοιχεία Αγωγής/Αίτησης/Προσφυγής' : 'Στοιχεία Νομικής Πράξης'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {category === 'legal_act' && (
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Αριθμός Πρωτοκόλου</label>
                  <input className="input w-full text-sm" value={legalAct.protocol_number ?? ''} onChange={setLA('protocol_number')} />
                </div>
              )}
              <div>
                <label className="block text-xs text-text-secondary mb-1">Ημ. Κατάθεσης</label>
                <input type="date" className="input w-full text-sm" value={legalAct.creation_date ?? ''} onChange={setLA('creation_date')} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">{category === 'lawsuit' ? 'Αρμόδιο Δικαστήριο' : 'Αρμόδια Αρχή'}</label>
                <input className="input w-full text-sm" value={legalAct.authority ?? ''} onChange={setLA('authority')} />
              </div>
              {category === 'lawsuit' && (<>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">ΓΑΚ</label>
                  <input className="input w-full text-sm" value={legalAct.gak ?? ''} onChange={setLA('gak')} />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">ΕΑΚ</label>
                  <input className="input w-full text-sm" value={legalAct.eak ?? ''} onChange={setLA('eak')} />
                </div>
              </>)}
            </div>
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider mt-2">Απόφαση</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Αριθμός</label>
                <input className="input w-full text-sm" value={legalAct.decision?.number ?? ''} onChange={setDecision('number')} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Ημερομηνία</label>
                <input type="date" className="input w-full text-sm" value={legalAct.decision?.date ?? ''} onChange={setDecision('date')} />
              </div>
            </div>
          </div>
        )}

        {/* Extra fields: Επαγγελματικά Ραντεβού */}
        {category === 'appointment' && (
          <div className="space-y-3 rounded-xl border border-border/10 p-4">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Στοιχεία Ραντεβού</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Έναρξη</label>
                <input type="datetime-local" className="input w-full text-sm" value={appointment.start_datetime ?? ''} onChange={e => setAppointment(f => ({ ...f, start_datetime: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Λήξη</label>
                <input type="datetime-local" className="input w-full text-sm" value={appointment.end_datetime ?? ''} onChange={e => setAppointment(f => ({ ...f, end_datetime: e.target.value }))} />
              </div>
            </div>
          </div>
        )}

        {/* Extra fields: Δικαστήριο */}
        {category === 'court' && (
          <div className="space-y-3 rounded-xl border border-border/10 p-4">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Στοιχεία Δικαστηρίου</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Έναρξη</label>
                <input type="datetime-local" className="input w-full text-sm" value={court.start_datetime ?? ''} onChange={e => setCourt(f => ({ ...f, start_datetime: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Λήξη</label>
                <input type="datetime-local" className="input w-full text-sm" value={court.end_datetime ?? ''} onChange={e => setCourt(f => ({ ...f, end_datetime: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Αριθμός Απόφασης</label>
                <input className="input w-full text-sm" value={court.decision_number ?? ''} onChange={e => setCourt(f => ({ ...f, decision_number: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Ημερομηνία Έκδοσης</label>
                <input type="date" className="input w-full text-sm" value={court.decision_date ?? ''} onChange={e => setCourt(f => ({ ...f, decision_date: e.target.value }))} />
              </div>
            </div>
          </div>
        )}

        {/* Linked Tasks */}
        {!hideLinkedTasks && (
          <div className="space-y-3 rounded-xl border border-border/10 p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5" />
                Συνδεδεμένες Εργασίες
              </p>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => { setShowTaskSearch(s => !s); }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-primary hover:bg-primary/10 cursor-pointer transition-colors">
                  <Search className="h-3 w-3" />
                  Αναζήτηση
                </button>
                <button type="button" onClick={() => setShowNewTaskModal(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-primary hover:bg-primary/10 cursor-pointer transition-colors">
                  <Plus className="h-3 w-3" />
                  Νέα
                </button>
              </div>
            </div>

            {linkedTasks.length > 0 && (
              <div className="space-y-1.5">
                {linkedTasks.map(t => (
                  <div key={t.id} className="flex items-center gap-2 rounded-lg bg-white/4 px-3 py-2">
                    <span className="flex-1 text-xs text-text-primary truncate">{t.title}</span>
                    {t.due_date && <span className="text-[10px] text-text-secondary shrink-0">{t.due_date}</span>}
                    <button type="button" onClick={() => setLinkedTasks(lt => lt.filter(x => x.id !== t.id))}
                      className="text-text-secondary hover:text-danger cursor-pointer shrink-0">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showTaskSearch && (
              <div className="space-y-1.5">
                <input
                  className="input w-full text-sm"
                  placeholder="Αναζήτηση εργασίας…"
                  value={taskQuery}
                  onChange={e => setTaskQuery(e.target.value)}
                  autoFocus
                />
                {searchingTasks && <p className="text-xs text-text-secondary px-1">Αναζήτηση…</p>}
                {taskOptions.length > 0 && (
                  <div className="rounded-lg border border-border/10 overflow-hidden divide-y divide-border/10 max-h-64 overflow-y-auto">
                    {taskOptions.map(t => (
                      <button key={t.id} type="button"
                        onClick={() => {
                          setLinkedTasks(lt => [...lt, t]);
                          setTaskQuery('');
                          setTaskOptions([]);
                          setShowTaskSearch(false);
                        }}
                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-white/5 cursor-pointer transition-colors text-left">
                        <span className="text-sm text-text-primary truncate flex-1">{t.title}</span>
                        {t.due_date && <span className="text-[10px] text-text-secondary shrink-0">{t.due_date}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {!searchingTasks && taskQuery.trim() && taskOptions.length === 0 && (
                  <p className="text-xs text-text-secondary px-1">Δεν βρέθηκαν εργασίες.</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Hours */}
        <div className="rounded-xl border border-border/10 p-4 space-y-3">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            Χρεώσιμες Ώρες
          </p>
          <div className="flex items-end gap-3">
            <div className="w-40">
              <label className="block text-xs text-text-secondary mb-1">Ώρες</label>
              <input
                type="number" min="0" step="0.25"
                className="input w-full text-sm"
                placeholder="0.00"
                value={hours}
                onChange={e => setHours(e.target.value)}
              />
            </div>
            {calculatedAmount != null && (
              <div className="pb-0.5">
                <p className="text-xs text-text-secondary mb-1">Υπολογισμένο ποσό</p>
                <p className="text-sm font-semibold text-blue-500">
                  {new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' }).format(calculatedAmount)}
                </p>
              </div>
            )}
            {hours && !calculatedAmount && category && (
              <p className="text-xs text-text-secondary pb-1">Δεν έχει οριστεί χρέωση για αυτή την κατηγορία.</p>
            )}
            {hours && !category && (
              <p className="text-xs text-text-secondary pb-1">Επιλέξτε κατηγορία για υπολογισμό ποσού.</p>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs text-text-secondary mb-1">Περιγραφή</label>
          {description && (
            <>
              <textarea className="input w-full resize-none text-text-secondary" rows={Math.max(2, description.split('\n').length)} value={description} readOnly />
              <div className="flex items-center gap-2 my-2">
                <div className="flex-1 border-t border-border/20" />
                <span className="text-[10px] text-text-secondary uppercase tracking-wider">Σημειώσεις</span>
                <div className="flex-1 border-t border-border/20" />
              </div>
            </>
          )}
          <textarea className="input w-full resize-none" rows={3} placeholder="Επιπλέον σημειώσεις…" value={extraNotes} onChange={e => setExtraNotes(e.target.value)} />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-secondary cursor-pointer">Ακύρωση</button>
          <button type="submit" disabled={saving} className="btn-primary cursor-pointer">
            {saving ? 'Αποθήκευση…' : submitLabel}
          </button>
        </div>
      </form>

      {showNewTaskModal && (
        <NewLinkedTaskModal
          tenantId={tenantId}
          defaultCaseId={case_id}
          onCreated={task => {
            setLinkedTasks(lt => [...lt, task]);
            setShowNewTaskModal(false);
          }}
          onClose={() => setShowNewTaskModal(false)}
        />
      )}
    </>
  );
}

// ── New linked task modal ─────────────────────────────────────────────────────

function NewLinkedTaskModal({ tenantId, defaultCaseId, onCreated, onClose }: {
  tenantId: string;
  defaultCaseId: string;
  onCreated: (task: LinkedTask) => void;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (values: TaskFormValues) => {
    setSaving(true);
    setError(null);
    try {
      const result = await createTask(tenantId, {
        title: values.title,
        description: values.description,
        due_date: values.due_date,
        due_time: values.due_time || undefined,
        case_id: values.case_id || defaultCaseId,
        category: values.category || undefined,
        extra_data: values.extra_data,
        hours: values.hours,
      });
      onCreated({
        id: result.id,
        title: values.title,
        due_date: values.due_date || null,
        status: 'open',
        category: values.category || null,
      });
    } catch (e: any) {
      setError(e?.message ?? 'Αποτυχία δημιουργίας εργασίας.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-200 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border/20 bg-secondary-background shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-secondary-background px-6 py-4 border-b border-border/10">
          <h2 className="text-sm font-semibold text-text-primary">Νέα Συνδεδεμένη Εργασία</h2>
          <button onClick={onClose} className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-white/8 text-text-secondary cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6">
          <TaskForm
            tenantId={tenantId}
            initial={{ case_id: defaultCaseId }}
            saving={saving}
            error={error}
            hideLinkedTasks
            onSubmit={handleSubmit}
            onCancel={onClose}
            submitLabel="Δημιουργία & Σύνδεση"
          />
        </div>
      </div>
    </div>
  );
}
