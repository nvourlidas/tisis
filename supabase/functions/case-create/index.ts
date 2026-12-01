import { corsHeaders, json, authenticate } from '../_shared/auth.ts'
import { ensureCaseHeader } from '../_shared/caseNotes.ts'

async function createDriveFolder(supabaseUrl: string, authHeader: string, caseId: string, folderName: string): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/functions/v1/google-drive-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ action: 'create-folder', caseId, folderName }),
    })
  } catch (_) { /* best-effort */ }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const auth = await authenticate(req)
    if (auth instanceof Response) return auth
    const { tenantId, supabase } = auth
    // New cases link to a single contact (cases.contact_id); clients are no longer used for new cases.
    // New cases have no description / notes — case notes live under the case header in the contact's notes.
    const { code, title, contact_id, status, type, stage_id, next_critical_date, google_drive_url, created_at } = await req.json()
    if (!code?.trim() || !title?.trim()) return json({ error: 'code and title are required' }, 400)
    const { data, error } = await supabase
      .from('cases')
      .insert({ tenant_id: tenantId, code: code.trim(), title: title.trim(), contact_id: contact_id || null, uses_contact: true, status: status || 'active', type: type || null, stage_id: stage_id || null, next_critical_date: next_critical_date || null, google_drive_url: google_drive_url || null, ...(created_at ? { created_at } : {}) })
      .select().single()
    if (error) return json({ error: error.message }, 400)

    if (data.contact_id) {
      const { data: contact } = await supabase.from('contacts').select('notes').eq('id', data.contact_id).maybeSingle()
      if (contact) {
        const contactNotes = ensureCaseHeader(contact.notes, data.id, data.code, data.title)
        await supabase.from('contacts').update({ notes: contactNotes }).eq('id', data.contact_id)
      }
    }

    await createDriveFolder(
      Deno.env.get('SUPABASE_URL')!,
      req.headers.get('Authorization')!,
      data.id,
      `${data.code} — ${data.title}`,
    )
    return json(data)
  } catch (e) { return json({ error: e.message }, 500) }
})
