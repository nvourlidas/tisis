/**
 * google-calendar-import
 *
 * Uses Google Calendar incremental sync (syncToken). Events are upserted
 * page-by-page (250 at a time) to keep memory flat regardless of calendar size.
 *
 * Body params:
 *   fullSync? — boolean, forces a full re-sync and clears the stored syncToken
 *   calendarId? — override calendar ID
 *
 * Returns:
 *   { imported: number }
 */

import { corsHeaders, json, authenticate } from '../_shared/auth.ts'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3'

async function getAccessToken(refreshToken: string): Promise<string> {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID')
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET')
  if (!clientId || !clientSecret) throw new Error('Google OAuth credentials not configured')
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error_description ?? 'Failed to refresh Google token')
  return data.access_token
}

class SyncTokenExpiredError extends Error {}

// Google returns start.dateTime in UTC ("...Z") since events.list/get here isn't passed
// a timeZone query param — convert to Athens wall-clock before slicing, otherwise every
// timed event comes back shifted by the UTC/Athens offset (3h in summer, 2h in winter).
function toAthensDateTimeParts(dateTime: string): { date: string; time: string } {
  const d = new Date(dateTime)
  const date = d.toLocaleDateString('en-CA', { timeZone: 'Europe/Athens' })
  const time = d.toLocaleTimeString('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hour12: false })
  return { date, time }
}

function extractDate(event: any): string | null {
  if (event.start?.dateTime) return toAthensDateTimeParts(event.start.dateTime).date
  return event.start?.date ?? null
}

function extractTime(event: any): string | null {
  if (!event.start?.dateTime) return null
  return toAthensDateTimeParts(event.start.dateTime).time
}

// Events created from a call (see google-calendar-sync) are tagged tisisSource: 'call' —
// they already exist as `calls` rows and must not be pulled back in as tasks; edits to
// them are instead pushed back onto the linked `calls` row (see upsertCallEvents below).
function isCallEvent(event: any): boolean {
  return event.extendedProperties?.private?.tisisSource === 'call'
}

// Titles are generated as "<dirLabel>: <caller_name-or-phone>" by google-calendar-sync
// (e.g. "Κλήση: Γιώργος Παπαδόπουλος"). Direction itself isn't recoverable (incoming vs
// outgoing both render as "Κλήση"), so only the name/phone portion is extracted.
function extractCallerName(event: any): string | null {
  const summary: string | undefined = event.summary
  if (!summary) return null
  const idx = summary.indexOf(': ')
  const name = idx === -1 ? summary : summary.slice(idx + 2)
  const trimmed = name.trim()
  return trimmed && trimmed !== 'Άγνωστος' ? trimmed : null
}

async function upsertCallEvents(supabase: any, tenantId: string, items: any[]): Promise<number> {
  if (items.length === 0) return 0
  const { data, error } = await supabase.rpc('upsert_google_calls', {
    p_tenant_id: tenantId,
    p_events: items.map((e) => ({
      google_event_id: e.id,
      caller_name: extractCallerName(e),
      description: e.description ?? null,
      due_date: extractDate(e),
      due_time: extractTime(e),
    })),
  })
  if (error) throw new Error(error.message)
  return data ?? 0
}

// Must mirror TASK_CATEGORIES in src/pages/Tasks/taskUtils.ts
const TASK_CATEGORIES: Record<string, string> = {
  legal_act: 'Νομικές Πράξεις',
  lawsuit: 'Αγωγή/Αίτηση/Προσφυγή/κτλ.',
  extrajudicial: 'Εξωδικαστικές Ενέργειες',
  appointment: 'Επαγγελματικά Ραντεβού',
  file_work: 'Εργασία Φακέλου',
  court: 'Δικαστήριο',
}

// Latin letters that look identical to Greek capitals — codes typed in Google Calendar
// on a Latin keyboard ("A295") should still match the Greek code ("Α295").
const LATIN_TO_GREEK: Record<string, string> = {
  A: 'Α', B: 'Β', E: 'Ε', H: 'Η', I: 'Ι', K: 'Κ', M: 'Μ', N: 'Ν',
  O: 'Ο', P: 'Ρ', T: 'Τ', X: 'Χ', Y: 'Υ', Z: 'Ζ',
}

// Case/accent-insensitive key: strips diacritics and Greek numeral marks (΄ ʹ ' ’).
function normKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ΄ʹ'’`]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[A-Z]/g, (ch) => LATIN_TO_GREEK[ch] ?? ch)
}

const CATEGORY_BY_KEY = new Map(Object.entries(TASK_CATEGORIES).map(([k, label]) => [normKey(label), k]))

type CaseRef = { id: string; code: string }

async function loadCaseIndex(supabase: any, tenantId: string): Promise<Map<string, CaseRef>> {
  const index = new Map<string, CaseRef>()
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('cases')
      .select('id, code')
      .eq('tenant_id', tenantId)
      .range(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    for (const c of data ?? []) if (c.code) index.set(normKey(c.code), c)
    if (!data || data.length < pageSize) break
  }
  return index
}

// Event titles follow the app's own task-title format: "<case code> - <category> - <rest>"
// (category optional). When the leading segments match an existing case / category, link
// them and rebuild the title with the canonical prefix — exactly what TaskForm's
// buildTitlePrefix produces — so the form recognises the prefix instead of prepending it again.
function parseEventTitle(summary: string, caseIndex: Map<string, CaseRef>) {
  const parts = summary.split(' - ')
  let caseRef: CaseRef | null = null
  let category: string | null = null
  let i = 0

  if (parts.length > 1) {
    caseRef = caseIndex.get(normKey(parts[0])) ?? null
    if (caseRef) i = 1
  }
  // Category may be the last segment ("1005 - Δικαστήριο"), or the only one when it follows a case.
  if (parts.length > i && (caseRef || parts.length > 1)) {
    category = CATEGORY_BY_KEY.get(normKey(parts[i])) ?? null
    if (category) i += 1
  }

  if (!caseRef && !category) return { title: summary, case_id: null, category: null }

  const prefix = [caseRef?.code, category ? TASK_CATEGORIES[category] : null].filter(Boolean).join(' - ')
  const rest = parts.slice(i).join(' - ').trim()
  return { title: rest ? `${prefix} - ${rest}` : prefix, case_id: caseRef?.id ?? null, category }
}

async function processPage(
  supabase: any,
  tenantId: string,
  items: any[],
  caseIndex: Map<string, CaseRef>,
): Promise<number> {
  // Defensive net for events created before source-tagging existed: also exclude any
  // event id that's already linked to a call.
  const candidateIds = items.filter((e) => !isCallEvent(e)).map((e) => e.id)
  let knownCallEventIds = new Set<string>()
  if (candidateIds.length > 0) {
    const { data: linkedCalls } = await supabase
      .from('calls')
      .select('google_event_id')
      .eq('tenant_id', tenantId)
      .in('google_event_id', candidateIds)
    knownCallEventIds = new Set((linkedCalls ?? []).map((c: any) => c.google_event_id))
  }

  const callItems = items.filter((e) => isCallEvent(e) || knownCallEventIds.has(e.id))
  const callUpdates = callItems.filter((e) => e.status !== 'cancelled' && e.summary)
  const callsUpdated = await upsertCallEvents(supabase, tenantId, callUpdates)

  const relevant = items.filter((e) => !isCallEvent(e) && !knownCallEventIds.has(e.id))
  const toUpsert = relevant.filter((e) => e.status !== 'cancelled' && e.summary)
  const toCancelIds = relevant.filter((e) => e.status === 'cancelled').map((e) => e.id)

  // Deleted in Google → soft-delete (hidden, recoverable from the "Deleted tasks" page).
  // Status is left untouched so a restore brings the task back exactly as it was.
  if (toCancelIds.length > 0) {
    await supabase
      .from('tasks')
      .update({ deleted_at: new Date().toISOString() })
      .eq('tenant_id', tenantId)
      .in('google_event_id', toCancelIds)
      .is('deleted_at', null)
  }

  if (toUpsert.length === 0) return callsUpdated

  // Single SQL upsert: inserts new events, updates content fields on existing ones.
  // ON CONFLICT never touches status, and only fills case_id/category when still empty.
  const { data, error } = await supabase.rpc('upsert_google_tasks', {
    p_tenant_id: tenantId,
    p_events: toUpsert.map((e) => {
      const parsed = parseEventTitle(e.summary, caseIndex)
      return {
        google_event_id: e.id,
        title: parsed.title,
        case_id: parsed.case_id,
        category: parsed.category,
        description: e.description ?? null,
        due_date: extractDate(e),
        due_time: extractTime(e),
      }
    }),
  })
  if (error) throw new Error(error.message)

  return (data ?? 0) + callsUpdated
}

async function syncCalendar(
  accessToken: string,
  calendarId: string,
  syncToken: string | null,
  supabase: any,
  tenantId: string,
): Promise<{ nextSyncToken: string | undefined; totalImported: number }> {
  let pageToken: string | undefined
  let nextSyncToken: string | undefined
  let totalImported = 0
  const caseIndex = await loadCaseIndex(supabase, tenantId)

  // For full sync, only go back 5 years — existing rows are already in DB.
  // Subsequent runs use syncToken and only fetch changes (fast).
  const fiveYearsAgo = new Date()
  fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5)
  const defaultTimeMin = fiveYearsAgo.toISOString()

  const baseParams: Record<string, string> = syncToken
    ? { syncToken }
    : { timeMin: defaultTimeMin, singleEvents: 'true' }

  do {
    // 2500 is Google Calendar API's max page size — 10x fewer round trips than 250
    const params = new URLSearchParams({ ...baseParams, maxResults: '2500' })
    if (pageToken) params.set('pageToken', pageToken)

    const res = await fetch(
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    const data = await res.json()

    if (res.status === 410) throw new SyncTokenExpiredError()
    if (!res.ok) throw new Error(data.error?.message ?? 'Failed to fetch calendar events')

    // Process and upsert this page immediately — keeps memory flat
    if ((data.items ?? []).length > 0) {
      totalImported += await processPage(supabase, tenantId, data.items, caseIndex)
    }

    pageToken = data.nextPageToken
    if (!pageToken) nextSyncToken = data.nextSyncToken
  } while (pageToken)

  return { nextSyncToken, totalImported }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const auth = await authenticate(req)
    if (auth instanceof Response) return auth
    const { tenantId, supabase } = auth

    const body = await req.json().catch(() => ({}))
    const forceFullSync: boolean = body.fullSync === true

    const { data: tokenRow } = await supabase
      .from('tenant_google_tokens')
      .select('refresh_token, google_calendar_id, google_sync_token')
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!tokenRow?.refresh_token) return json({ error: 'Google account not connected' }, 400)

    const calendarId = body.calendarId ?? tokenRow.google_calendar_id
    if (!calendarId) return json({ error: 'No Google Calendar linked to this tenant' }, 400)

    const accessToken = await getAccessToken(tokenRow.refresh_token)
    const storedSyncToken: string | null = forceFullSync ? null : (tokenRow.google_sync_token ?? null)

    let result: { nextSyncToken: string | undefined; totalImported: number }
    try {
      result = await syncCalendar(accessToken, calendarId, storedSyncToken, supabase, tenantId)
    } catch (e) {
      if (e instanceof SyncTokenExpiredError) {
        result = await syncCalendar(accessToken, calendarId, null, supabase, tenantId)
      } else {
        throw e
      }
    }

    if (result.nextSyncToken) {
      await supabase
        .from('tenant_google_tokens')
        .update({ google_sync_token: result.nextSyncToken })
        .eq('tenant_id', tenantId)
    }

    return json({ imported: result.totalImported })
  } catch (e: any) {
    console.error('google-calendar-import error:', e.message)
    return json({ error: e.message }, 500)
  }
})
