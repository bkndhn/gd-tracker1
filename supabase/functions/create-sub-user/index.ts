import { passwordChangeBlock } from '../_shared/passwordGate.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3'
const userSchema=z.object({name:z.string().trim().min(1).max(200),email:z.string().email().max(255),password:z.string().min(8).max(128),role:z.enum(['user','manager','warehouse']).default('user'),shop_id:z.string().uuid().nullable().optional(),warehouse_all_shops:z.boolean().default(false),warehouse_shop_ids:z.array(z.string().uuid()).max(500).default([])})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Verify caller identity
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    )

    const token = authHeader.replace('Bearer ', '')
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token)
    if (claimsError || !claimsData?.claims) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const userId = claimsData.claims.sub as string
    const passwordBlock = await passwordChangeBlock(req); if (passwordBlock) return passwordBlock;

    // Check if caller is an active admin
    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (profileError || !callerProfile) {
      return new Response(JSON.stringify({ error: 'Profile not found' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (callerProfile.role !== 'admin' && callerProfile.role !== 'super_admin') {
      return new Response(JSON.stringify({ error: 'Only admins can create sub-users' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if ((callerProfile as any).status !== 'active' || callerProfile.deleted_at) {
      return new Response(JSON.stringify({ error: 'Your account is paused' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const parsed=userSchema.safeParse(await req.json())
    if(!parsed.success)return new Response(JSON.stringify({error:'Invalid staff details',details:parsed.error.flatten()}),{status:400,headers:{...corsHeaders,'Content-Type':'application/json'}})
    const body = parsed.data
    const { name, email, password, role, shop_id, warehouse_all_shops, warehouse_shop_ids } = body

    if (!name || !email || !password) {
      return new Response(JSON.stringify({ error: 'Name, email, and password are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (role && !['user', 'manager', 'warehouse'].includes(role)) {
      return new Response(JSON.stringify({ error: 'Role must be user, manager or warehouse' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Use service role for admin operations
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    // Check user limit
    const { count } = await supabaseAdmin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('admin_id', userId)
      .neq('id', userId)
      .is('deleted_at', null)

    const maxUsers = (callerProfile as any).max_users || 10
    if ((count || 0) >= maxUsers) {
      return new Response(JSON.stringify({ 
        error: `Sub-user limit reached (${maxUsers}). Contact super admin to increase your limit.` 
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const tenantId = (callerProfile as any).role === 'super_admin'
      ? userId
      : ((callerProfile as any).admin_id || userId)

    let whAll = false
    let whShops: string[] = []

    if (role === 'warehouse') {
      const { count: whCount } = await supabaseAdmin
        .from('profiles')
        .select('*', { count: 'exact', head: true })
        .eq('admin_id', tenantId)
        .eq('role', 'warehouse')
        .is('deleted_at', null)

      const maxWarehouse = (callerProfile as any).max_warehouse_users ?? 3
      if ((whCount || 0) >= maxWarehouse) {
        return new Response(JSON.stringify({
          error: `Warehouse staff limit reached (${maxWarehouse}). Contact super admin to increase your limit.`
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      whAll = warehouse_all_shops === true
      if (!whAll) {
        const requested: string[] = Array.isArray(warehouse_shop_ids) ? warehouse_shop_ids : []
        const { data: validShops } = await supabaseAdmin
          .from('shops')
          .select('id')
          .eq('admin_id', tenantId)
          .is('deleted_at', null)
          .in('id', requested.length ? requested : ['00000000-0000-0000-0000-000000000000'])
        whShops = (validShops || []).map((s: any) => s.id)
        if (whShops.length === 0) {
          return new Response(JSON.stringify({ error: 'Select at least one valid shop for this warehouse user' }), {
            status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
      }
    }

    if (role !== 'warehouse' && !shop_id) return new Response(JSON.stringify({error:'Shop assignment is required'}),{status:400,headers:{...corsHeaders,'Content-Type':'application/json'}})
    if (role !== 'warehouse' && shop_id) {
      const { data: ownShop } = await supabaseAdmin
        .from('shops')
        .select('id')
        .eq('id', shop_id)
        .eq('admin_id', tenantId)
        .is('deleted_at', null)
        .maybeSingle()
      if (!ownShop) {
        return new Response(JSON.stringify({ error: 'Select a valid shop from your account' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
    }

    // Create auth user. The signup trigger intentionally ignores any client
    // metadata for role/admin_id, so the tenant assignment is applied here with
    // the service role after the user exists.
    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    })

    if (createError) {
      return new Response(JSON.stringify({ error: createError.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { error: assignError } = await supabaseAdmin
      .from('profiles')
      .update({
        name,
        role: role === 'manager' ? 'manager' : role === 'warehouse' ? 'warehouse' : 'user',
        admin_id: tenantId,
        shop_id: role === 'warehouse' ? null : (shop_id || null),
        warehouse_all_shops: whAll,
        warehouse_shop_ids: whShops,
        status: 'active',
      })
      .eq('id', newUser.user.id)

    if (assignError) {
      // Roll back the orphaned auth user so no unassigned account is left behind
      await supabaseAdmin.auth.admin.deleteUser(newUser.user.id)
      return new Response(JSON.stringify({ error: 'Could not assign the new user to your account' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // The admin chose this password, so the new person must replace it before reading any data.
    const { error: gateError } = await supabaseAdmin.rpc('require_password_change', { _user_id: newUser.user.id })
    if (gateError) console.error('Could not require a password change:', gateError.message)

    return new Response(JSON.stringify({
      success: true,
      user: { id: newUser.user.id, email: newUser.user.email, name },
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error: any) {
    console.error('Error creating sub-user:', error)
    return new Response(JSON.stringify({ error: error.message || 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
