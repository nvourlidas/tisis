import { corsHeaders, json, authenticate } from '../_shared/auth.ts'
import { syncCalendar } from '../_shared/calendarSync.ts'

// Restores a soft-deleted task (deleted in Google Calendar). The original Google event is
// gone, so a new event is created and its id replaces the old one on the task.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const auth = await authenticate(req)
    if (auth instanceof Response) return auth
    const { tenantId, supabase } = auth
    const { id } = await req.json()
    if (!id) return json({ error: 'id is required' }, 400)

    const { data: task, error } = await supabase
      .from('tasks')
      .update({ deleted_at: null })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select('id, title, description, due_date, due_time')
      .single()
    if (error) return json({ error: error.message }, 400)

    // No google_event_id → google-calendar-sync creates a new event and stores its id.
    await syncCalendar(
      Deno.env.get('SUPABASE_URL')!,
      req.headers.get('Authorization')!,
      { action: 'update', taskId: task.id, title: task.title, description: task.description, due_date: task.due_date, due_time: task.due_time },
    )
    return json({ ok: true })
  } catch (e) { return json({ error: e.message }, 500) }
})
