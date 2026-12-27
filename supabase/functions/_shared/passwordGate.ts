import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

/**
 * Returns a 403 response while the signed-in caller still has a temporary password,
 * otherwise null. Functions that use the service role call this first, because the
 * service role skips the database rules that block such accounts.
 */
export async function passwordChangeBlock(req: Request): Promise<Response | null> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) return null
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data, error } = await client.rpc('password_change_pending')
  if (!error && data === false) return null
  return new Response(
    JSON.stringify({ error: error ? 'Could not confirm your account status. Please try again.' : 'Set your new password before using the app.' }),
    { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}
