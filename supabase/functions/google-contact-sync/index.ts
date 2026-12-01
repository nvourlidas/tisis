/**
 * google-contact-sync
 *
 * Actions:
 *   create — create a new Google Contact and return its resourceName
 *   update — update an existing Google Contact by resourceName
 *   delete — delete a Google Contact by resourceName
 *   pull  — fetch all Google contacts and update matching TISIS contacts by google_contact_id
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}
function adminClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
}
async function authenticate(req: Request) {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Unauthorized' }, 401)
  const supabase = adminClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
  if (authErr || !user) return json({ error: 'Unauthorized' }, 401)
  const { data: tu } = await supabase.from('tenant_users').select('tenant_id, role').eq('user_id', user.id).single()
  if (!tu) return json({ error: 'No tenant' }, 403)
  return { tenantId: tu.tenant_id, role: tu.role, supabase }
}

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const PEOPLE_BASE = 'https://people.googleapis.com/v1'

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

// Notes are synced as-is (the "--- Στοιχεία TISIS ---" section is kept on both sides).
function cleanNotes(notes: string | null | undefined): string | null {
  return notes?.trimEnd() || null
}

// TISIS column → Google Contacts custom field label ("userDefined" in the People API)
const CUSTOM_FIELDS = {
  vat: 'ΑΦΜ',
  amka: 'ΑΜΚΑ',
  iban: 'IBAN',
  at: 'ΑΤ',
  taxis_username: 'TAXISnet χρήστης',
  taxis_password: 'TAXISnet κωδικός',
} as const
type CustomKey = keyof typeof CUSTOM_FIELDS
const CUSTOM_LABELS = new Set<string>(Object.values(CUSTOM_FIELDS))

// father_name / mother_name map to Google's native Relations (type father / mother)
const RELATION_FIELDS = { father_name: 'father', mother_name: 'mother' } as const
const RELATION_TYPES = new Set<string>(Object.values(RELATION_FIELDS))

const PERSON_FIELDS = 'names,emailAddresses,phoneNumbers,organizations,urls,birthdays,addresses,biographies,userDefined,relations'

type ContactRow = {
  name: string
  phone: string | null; phone2: string | null; phone3: string | null; phone4: string | null
  email: string | null; email2: string | null; email3: string | null; email4: string | null
  organization: string | null; job_title: string | null; website: string | null
  birthdate: string | null; address: string | null; notes: string | null
  vat: string | null; amka: string | null; iban: string | null; at: string | null
  taxis_username: string | null; taxis_password: string | null
  father_name: string | null; mother_name: string | null
  /** Other Google custom fields. null = never pulled from Google (don't overwrite Google's). */
  custom_fields: CustomField[] | null
}
type CustomField = { key: string; value: string }
const CONTACT_COLUMNS = 'name, phone, phone2, phone3, phone4, email, email2, email3, email4, organization, job_title, website, birthdate, address, notes, vat, amka, iban, at, taxis_username, taxis_password, father_name, mother_name, custom_fields'

function cleanCustomFields(list: unknown): CustomField[] {
  if (!Array.isArray(list)) return []
  return list
    .map((u: any) => ({ key: String(u?.key ?? '').trim(), value: String(u?.value ?? '').trim() }))
    .filter((u) => u.key && u.value && !CUSTOM_LABELS.has(u.key))
}

/**
 * Builds the People API body. `current` is the existing Google person (on update) so that
 * custom fields / relations the user added directly in Google, which TISIS does not own, are kept.
 */
function buildPersonBody(c: ContactRow, current?: any) {
  // TISIS owns the full custom-field list once it has pulled it; before that, keep Google's
  const otherUserDefined = c.custom_fields !== null && c.custom_fields !== undefined
    ? cleanCustomFields(c.custom_fields)
    : (current?.userDefined ?? []).filter((u: any) => !CUSTOM_LABELS.has(u.key))
  const foreignRelations = (current?.relations ?? []).filter((r: any) => !RELATION_TYPES.has(r.type))
  const notes = cleanNotes(c.notes)

  return {
    names: [{ givenName: c.name }],
    phoneNumbers: [
      ...(c.phone  ? [{ value: c.phone,  type: 'mobile' }] : []),
      ...(c.phone2 ? [{ value: c.phone2, type: 'other'  }] : []),
      ...(c.phone3 ? [{ value: c.phone3, type: 'other'  }] : []),
      ...(c.phone4 ? [{ value: c.phone4, type: 'other'  }] : []),
    ],
    emailAddresses: [
      ...(c.email  ? [{ value: c.email  }] : []),
      ...(c.email2 ? [{ value: c.email2 }] : []),
      ...(c.email3 ? [{ value: c.email3 }] : []),
      ...(c.email4 ? [{ value: c.email4 }] : []),
    ],
    organizations: (c.organization || c.job_title) ? [{ name: c.organization ?? '', title: c.job_title ?? '' }] : [],
    urls: c.website ? [{ value: c.website }] : [],
    birthdays: c.birthdate ? [formatBirthdayForGoogle(c.birthdate)] : [],
    addresses: c.address ? [{ streetAddress: c.address }] : [],
    biographies: notes ? [{ value: notes, contentType: 'TEXT_PLAIN' }] : [],
    userDefined: [
      ...(Object.entries(CUSTOM_FIELDS) as [CustomKey, string][])
        .filter(([col]) => c[col])
        .map(([col, key]) => ({ key, value: c[col] })),
      ...otherUserDefined,
    ],
    relations: [
      ...(Object.entries(RELATION_FIELDS) as [keyof typeof RELATION_FIELDS, string][])
        .filter(([col]) => c[col])
        .map(([col, type]) => ({ person: c[col], type })),
      ...foreignRelations,
    ],
  }
}

function parseCustomFields(p: any) {
  const out: Record<string, string | null> = {}
  const ud = new Map<string, string>((p.userDefined ?? []).map((u: any) => [u.key, u.value?.trim()]))
  for (const [col, key] of Object.entries(CUSTOM_FIELDS)) out[col] = ud.get(key) || null
  for (const [col, type] of Object.entries(RELATION_FIELDS)) {
    out[col] = (p.relations ?? []).find((r: any) => r.type === type)?.person?.trim() || null
  }
  return {
    ...(out as Pick<ContactRow, CustomKey | keyof typeof RELATION_FIELDS>),
    custom_fields: cleanCustomFields(p.userDefined),
  }
}

function parseBirthday(b: any): string | null {
  const d = b?.date
  if (!d?.month || !d?.day) return null
  const year = d.year ? String(d.year).padStart(4, '0') : '1900'
  const month = String(d.month).padStart(2, '0')
  const day = String(d.day).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatBirthdayForGoogle(iso: string | null): any {
  if (!iso) return null
  const [year, month, day] = iso.split('-').map(Number)
  return { date: { year: year || undefined, month, day } }
}

/** Overwrites a Google contact with the given row (keeping foreign custom fields / relations). */
async function pushToGoogle(headers: Record<string, string>, resourceName: string, row: ContactRow) {
  const getRes = await fetch(`${PEOPLE_BASE}/${resourceName}?personFields=userDefined,relations`, { headers })
  const current = await getRes.json()
  if (!getRes.ok) throw new Error(current.error?.message ?? 'Google get failed')
  const updateRes = await fetch(
    `${PEOPLE_BASE}/${resourceName}:updateContact?updatePersonFields=${PERSON_FIELDS}`,
    { method: 'PATCH', headers, body: JSON.stringify({ etag: current.etag, ...buildPersonBody(row, current) }) },
  )
  const updated = await updateRes.json()
  if (!updateRes.ok) throw new Error(updated.error?.message ?? 'Google update failed')
}

/** Does this Google person carry any TISIS-owned custom field / relation? */
function hasTisisFields(p: any): boolean {
  return (p.userDefined ?? []).some((u: any) => CUSTOM_LABELS.has(u.key)) ||
    (p.relations ?? []).some((r: any) => RELATION_TYPES.has(r.type))
}

async function fetchAllGoogleContacts(accessToken: string, withTisisFields?: Set<string>): Promise<Map<string, ContactRow>> {
  const result = new Map<string, ContactRow>()
  let pageToken: string | undefined

  do {
    const url = new URL(`${PEOPLE_BASE}/people/me/connections`)
    url.searchParams.set('personFields', PERSON_FIELDS)
    url.searchParams.set('pageSize', '1000')
    if (pageToken) url.searchParams.set('pageToken', pageToken)

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!res.ok) throw new Error(`Google API error: ${res.status}`)
    const data = await res.json()

    for (const p of data.connections ?? []) {
      const name = p.names?.[0]?.displayName?.trim()
      if (!name) continue
      const phones: string[] = (p.phoneNumbers ?? []).map((ph: any) => ph.value?.replace(/\s+/g, '') ?? '')
      const emails: string[] = (p.emailAddresses ?? []).map((em: any) => em.value?.toLowerCase().trim() ?? '')
      result.set(p.resourceName, {
        name,
        phone:  phones[0] ?? null,
        phone2: phones[1] ?? null,
        phone3: phones[2] ?? null,
        phone4: phones[3] ?? null,
        email:  emails[0] ?? null,
        email2: emails[1] ?? null,
        email3: emails[2] ?? null,
        email4: emails[3] ?? null,
        organization: p.organizations?.[0]?.name?.trim() ?? null,
        job_title: p.organizations?.[0]?.title?.trim() ?? null,
        website: p.urls?.[0]?.value?.trim() ?? null,
        birthdate: parseBirthday(p.birthdays?.[0]),
        address: p.addresses?.[0]?.streetAddress?.trim() ?? null,
        notes: cleanNotes(p.biographies?.[0]?.value?.trim()),
        ...parseCustomFields(p),
      })
      if (withTisisFields && hasTisisFields(p)) withTisisFields.add(p.resourceName)
    }
    pageToken = data.nextPageToken
  } while (pageToken)

  return result
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const auth = await authenticate(req)
    if (auth instanceof Response) return auth
    const { tenantId, supabase } = auth

    const body = await req.json()
    const { action, contactId } = body
    // delete still receives resourceName from the caller (the row is already gone)
    let resourceName: string | null = body.resourceName ?? null

    // create / update always push the current DB row, so callers only need to send contactId
    let row: ContactRow | null = null
    if (action === 'create' || action === 'update') {
      if (!contactId) return json({ error: 'contactId is required' }, 400)
      const { data, error } = await supabase
        .from('contacts')
        .select(`${CONTACT_COLUMNS}, google_contact_id`)
        .eq('id', contactId)
        .eq('tenant_id', tenantId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) return json({ error: 'Contact not found' }, 404)
      row = data as ContactRow
      resourceName = (data as any).google_contact_id
    }

    const { data: tokenRow } = await supabase
      .from('tenant_google_tokens')
      .select('refresh_token')
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!tokenRow) return json({ ok: true, synced: false, reason: 'no_google_token' })

    const accessToken = await getAccessToken(tokenRow.refresh_token)
    const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }

    if (action === 'create') {
      const res = await fetch(`${PEOPLE_BASE}/people:createContact`, {
        method: 'POST', headers,
        body: JSON.stringify(buildPersonBody(row!)),
      })
      const person = await res.json()
      if (!res.ok) throw new Error(person.error?.message ?? 'Google create failed')
      await supabase.from('contacts').update({ google_contact_id: person.resourceName }).eq('id', contactId).eq('tenant_id', tenantId)
      return json({ ok: true, synced: true, resourceName: person.resourceName })
    }

    if (action === 'update') {
      if (!resourceName) return json({ ok: true, synced: false, reason: 'no_resource_name' })
      await pushToGoogle(headers, resourceName, row!)
      return json({ ok: true, synced: true })
    }

    if (action === 'delete') {
      if (!resourceName) return json({ ok: true, synced: false, reason: 'no_resource_name' })
      const delRes = await fetch(`${PEOPLE_BASE}/${resourceName}:deleteContact`, { method: 'DELETE', headers })
      if (!delRes.ok && delRes.status !== 404) {
        const err = await delRes.json()
        throw new Error(err.error?.message ?? 'Google delete failed')
      }
      return json({ ok: true, synced: true })
    }

    if (action === 'link') {
      // Match unlinked TISIS contacts to Google contacts by phone or email
      const googleContacts = await fetchAllGoogleContacts(accessToken)

      const { data: unlinked, error: fetchErr } = await supabase
        .from('contacts')
        .select('id, phone, phone2, phone3, phone4, email')
        .eq('tenant_id', tenantId)
        .is('google_contact_id', null)

      if (fetchErr) throw new Error(fetchErr.message)

      // Build lookup maps from Google contacts
      const byPhone = new Map<string, string>()
      const byEmail = new Map<string, string>()
      for (const [resourceName, g] of googleContacts) {
        if (g.phone)  byPhone.set(g.phone.replace(/\s+/g, ''),  resourceName)
        if (g.phone2) byPhone.set(g.phone2.replace(/\s+/g, ''), resourceName)
        if (g.phone3) byPhone.set(g.phone3.replace(/\s+/g, ''), resourceName)
        if (g.phone4) byPhone.set(g.phone4.replace(/\s+/g, ''), resourceName)
        if (g.email)  byEmail.set(g.email.toLowerCase(),  resourceName)
        if (g.email2) byEmail.set(g.email2.toLowerCase(), resourceName)
        if (g.email3) byEmail.set(g.email3.toLowerCase(), resourceName)
        if (g.email4) byEmail.set(g.email4.toLowerCase(), resourceName)
      }

      let linked = 0
      for (const contact of unlinked ?? []) {
        const p1 = contact.phone?.replace(/\s+/g, '')
        const p2 = contact.phone2?.replace(/\s+/g, '')
        const p3 = contact.phone3?.replace(/\s+/g, '')
        const p4 = contact.phone4?.replace(/\s+/g, '')
        const em = contact.email?.toLowerCase()
        const resourceName =
          (p1 && byPhone.get(p1)) ||
          (p2 && byPhone.get(p2)) ||
          (p3 && byPhone.get(p3)) ||
          (p4 && byPhone.get(p4)) ||
          (em && byEmail.get(em)) ||
          null
        if (!resourceName) continue
        await supabase
          .from('contacts')
          .update({ google_contact_id: resourceName })
          .eq('id', contact.id)
          .eq('tenant_id', tenantId)
        linked++
      }

      return json({ ok: true, linked, unlinkedBefore: (unlinked ?? []).length })
    }

    if (action === 'pull') {
      // Fetch all Google contacts
      const withTisisFields = new Set<string>()
      const googleContacts = await fetchAllGoogleContacts(accessToken, withTisisFields)
      const customCols = [...Object.keys(CUSTOM_FIELDS), ...Object.keys(RELATION_FIELDS)] as (keyof ContactRow)[]
      let migrated = 0

      // Fetch all TISIS contacts that have a google_contact_id
      const { data: tisisContacts, error: fetchErr } = await supabase
        .from('contacts')
        .select(`id, ${CONTACT_COLUMNS}, google_contact_id`)
        .eq('tenant_id', tenantId)
        .not('google_contact_id', 'is', null)

      if (fetchErr) throw new Error(fetchErr.message)

      let updated = 0
      const debugMisses: string[] = []
      const debugSkipped: Array<{ id: string; name: string; notesTisis: string | null; notesGoogle: string | null }> = []

      for (const contact of tisisContacts ?? []) {
        const googleData = googleContacts.get(contact.google_contact_id)
        if (!googleData) {
          debugMisses.push(contact.google_contact_id)
          continue
        }

        // Google is the source of truth on pull.
        const current = { ...contact, notes: cleanNotes(contact.notes) } as Record<string, unknown>
        const contactPatch: ContactRow = { ...googleData }

        // Contact created before custom-field sync existed: Google has none of our custom
        // fields yet, so keep the DB values (don't wipe them) and push them up to Google.
        const needsMigration = !withTisisFields.has(contact.google_contact_id) &&
          customCols.some((k) => contact[k])
        if (needsMigration) {
          for (const k of customCols) (contactPatch as any)[k] = contact[k] ?? null
        }

        const changed = (Object.keys(contactPatch) as (keyof ContactRow)[])
          .some((k) => JSON.stringify(contactPatch[k] ?? null) !== JSON.stringify(current[k] ?? null))

        if (needsMigration) {
          try {
            await pushToGoogle(headers, contact.google_contact_id, contactPatch)
            migrated++
          } catch (e: any) {
            console.warn('custom-field migration failed for', contact.id, e.message)
          }
        }

        if (!changed) {
          debugSkipped.push({ id: contact.id, name: contact.name, notesTisis: current.notes as string | null, notesGoogle: googleData.notes })
          continue
        }

        await supabase
          .from('contacts')
          .update(contactPatch)
          .eq('id', contact.id)
          .eq('tenant_id', tenantId)

        // Sync to linked client if one exists (clients has no custom_fields column)
        const { custom_fields: _cf, ...clientPatch } = contactPatch
        await supabase
          .from('clients')
          .update(clientPatch)
          .eq('contact_id', contact.id)
          .eq('tenant_id', tenantId)

        updated++
      }

      return json({ ok: true, updated, migrated, debug: { googleFetched: googleContacts.size, tisisLinked: (tisisContacts ?? []).length, misses: debugMisses, skipped: debugSkipped.slice(0, 5) } })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (e: any) {
    console.error('google-contact-sync error:', e.message)
    return json({ error: e.message }, 500)
  }
})
