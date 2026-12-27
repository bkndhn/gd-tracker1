// deno-lint-ignore-file no-explicit-any
// WhatsApp Cloud API intake: turns staff messages into lost-visit entries.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { permitsIntakeShop, normalizeInternationalPhone } from '../_shared/operationalAuthorization.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
// Token-free reference to a private file; viewers must request their own short-lived link.
const storageRef = (bucket: string, path: string) =>
  `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/sign/${bucket}/${encodeURI(path)}`;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PHONE_NUMBER_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
const ACCESS_TOKEN = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET');
const VERIFY_TOKEN = Deno.env.get('WHATSAPP_VERIFY_TOKEN');

const GRAPH = 'https://graph.facebook.com/v20.0';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

/** Meta signs the raw body with the app secret (sha256). */
async function validSignature(raw: string, header: string | null): Promise<boolean> {
  if (!APP_SECRET) return false;
  if (!header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
  const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7);
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function sendText(to: string, body: string) {
  if (!PHONE_NUMBER_ID || !ACCESS_TOKEN) return;
  await fetch(`${GRAPH}/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: body.slice(0, 3500) } }),
  }).catch(() => undefined);
}

/** Downloads a WhatsApp media object and returns its bytes + mime. */
async function fetchMedia(mediaId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!ACCESS_TOKEN) return null;
  const metaRes = await fetch(`${GRAPH}/${mediaId}`, { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } });
  if (!metaRes.ok) return null;
  const meta = await metaRes.json();
  if (!meta?.url) return null;
  const binRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } });
  if (!binRes.ok) return null;
  return { bytes: new Uint8Array(await binRes.arrayBuffer()), mime: meta.mime_type || 'application/octet-stream' };
}

const numbered = (items: { label: string }[]) =>
  items.map((o, i) => `${i + 1}. ${o.label}`).join('\n');

async function setSession(supa: any, phone: string, patch: Record<string, unknown>) {
  await supa.from('wa_sessions').upsert(
    { phone, expires_at: new Date(Date.now() + 30 * 60000).toISOString(), ...patch },
    { onConflict: 'phone' },
  );
}

/** Reason field = first visible dropdown/radio custom field for this tenant. */
async function reasonField(supa: any, adminId: string) {
  const { data } = await supa
    .from('custom_fields')
    .select('id, name, field_type')
    .eq('admin_id', adminId)
    .is('deleted_at', null)
    .eq('is_visible', true)
    .or('scope.eq.visit,scope.is.null')
    .in('field_type', ['dropdown', 'radio'])
    .order('display_order');
  const fields = data || [];
  return fields.find((f: any) => /reason|why|lost/i.test(f.name)) || fields[0] || null;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_AUDIO = ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/webm', 'audio/wav'];
function looksLikeImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // jpeg
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // png
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return true; // webp
  return false;
}

async function createEntry(supa: any, session: any, contact: any) {
  const draft = session.draft || {};
  const { data: staff } = await supa.from('profiles').select('id,admin_id,role,status,deleted_at,shop_id').eq('id',contact.profile_id).maybeSingle();
  const { data: tenant } = await supa.from('profiles').select('status,deleted_at').eq('id',contact.admin_id).maybeSingle();
  const { data: shop } = await supa.from('shops').select('id').eq('id',draft.shop_id).eq('admin_id',contact.admin_id).is('deleted_at',null).maybeSingle();
  if (!shop || !tenant || tenant.status !== 'active' || tenant.deleted_at || !permitsIntakeShop(staff,contact.admin_id,draft.shop_id)) throw new Error('Visit shop permission denied');
  const entryPayload = {
    shop_id: draft.shop_id ?? null,
    employee_id: contact.profile_id ?? null,
    employee_name: contact.display_name || 'WhatsApp',
    notes: (draft.notes && String(draft.notes).trim()) || 'Voice note attached',
    admin_id: contact.admin_id,
  };

  const { data: entry, error } = await supa
    .from('goods_damaged_entries')
    .insert(entryPayload)
    .select('id')
    .single();
  if (error) throw error;

  if (draft.reason_field_id && draft.reason_option_id) {
    await supa.from('gd_entry_custom_values').insert({
      gd_entry_id: entry.id,
      custom_field_id: draft.reason_field_id,
      custom_field_option_id: draft.reason_option_id,
    });
  }

  // Voice note
  if (draft.audio_id) {
    const media = await fetchMedia(draft.audio_id);
    const okAudio = media && media.bytes.byteLength > 0 && media.bytes.byteLength <= MAX_AUDIO_BYTES
      && ALLOWED_AUDIO.includes(String(media.mime).split(';')[0].trim().toLowerCase());
    if (media && okAudio) {
      const path = `${contact.admin_id}/${entry.id}/${Date.now()}-wa-voice.ogg`;
      const up = await supa.storage.from('gd-voice-notes').upload(path, media.bytes, { contentType: String(media.mime).split(';')[0].trim() });
      if (!up.error) {
        await supa.from('goods_damaged_entries').update({ voice_note_url: storageRef('gd-voice-notes', path) }).eq('id', entry.id);
      }
    }
  }

  // Images
  for (const [i, imgId] of (draft.image_ids || []).slice(0, 3).entries()) {
    const media = await fetchMedia(imgId);
    if (!media) continue;
    const imgMime = String(media.mime).split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGES.includes(imgMime) || media.bytes.byteLength === 0 || media.bytes.byteLength > MAX_IMAGE_BYTES) continue;
    if (!looksLikeImage(media.bytes)) continue;
    const ext = imgMime === 'image/png' ? 'png' : imgMime === 'image/webp' ? 'webp' : 'jpg';
    const path = `${contact.admin_id}/${entry.id}/${Date.now()}-${i}-wa.${ext}`;
    const up = await supa.storage.from('gd-entry-images').upload(path, media.bytes, { contentType: imgMime });
    if (up.error) continue;
    await supa.from('gd_entry_images').insert({
      gd_entry_id: entry.id,
      image_url: storageRef('gd-entry-images', path),
      image_name: `whatsapp-${i + 1}.${ext}`,
      file_size: media.bytes.byteLength,
    });
  }

  return entry.id;
}

export type HandleResult = {
  status: 'processed' | 'unmatched' | 'ignored' | 'error';
  adminId?: string | null;
  followUpId?: string | null;
  entryId?: string | null;
  error?: string;
};

/** Resolve customer replies only within the trusted receiving number's business. */
async function handleCustomerReply(supa: any, from: string, text: string, adminId: string, replyTo?: string): Promise<HandleResult | null> {
  const phone = normalizeInternationalPhone(from);
  if (!phone) return null;
  let threadsQuery=supa.from('customer_conversations').select('*').eq('admin_id',adminId).eq('phone',phone).is('deleted_at',null);
  let threads=(await threadsQuery).data || [];
  if(replyTo){const {data: sent}=await supa.from('customer_messages').select('conversation_id').eq('admin_id',adminId).eq('provider_message_id',replyTo).maybeSingle(); if(sent)threads=threads.filter((t:any)=>t.id===sent.conversation_id);}
  if(threads.length===1){const t=threads[0];await supa.from('customer_messages').insert({conversation_id:t.id,admin_id:adminId,shop_id:t.shop_id,direction:'inbound',body:text || '[Media message]',delivery_status:'received',provider_message_id:undefined});await supa.from('customer_conversations').update({last_customer_message_at:new Date().toISOString(),...(/^(stop|unsubscribe)$/i.test(text)?{opted_out_at:new Date().toISOString(),opted_in:false}:{})}).eq('id',t.id).eq('admin_id',adminId);return {status:'processed',adminId};}
  let query=supa.from('follow_ups').select('id,admin_id,entry_id,shop_id,outcome').eq('admin_id',adminId).in('phone',[phone,phone.startsWith('91')?phone.slice(2):phone]).gte('sent_at',new Date(Date.now()-30*86400000).toISOString());
  if(replyTo)query=query.eq('wa_message_id',replyTo);
  const {data:rows}=await query.limit(2); if(!rows?.length)return null;
  if(rows.length!==1)return {status:'unmatched',adminId,error:'Ambiguous customer reply; no shop was selected'};
  const fu=rows[0];await supa.from('follow_ups').update({outcome:'replied',outcome_at:new Date().toISOString(),outcome_note:`Customer replied: ${text.slice(0,500)}`,next_reminder_at:null}).eq('id',fu.id).eq('admin_id',adminId).eq('outcome','pending');
  return {status:'processed',adminId,followUpId:fu.id,entryId:fu.entry_id};
}

async function handleMessage(supa: any, msg: any, contactName: string | undefined, adminId: string): Promise<HandleResult> {
  const from: string = msg.from;
  const text: string = msg.text?.body?.trim() || msg.button?.text?.trim() || '';

  const { data: contact } = await supa
    .from('wa_contacts')
    .select('*')
    .eq('phone', from)
    .eq('admin_id',adminId)
    .maybeSingle();

  if (!contact) {
    const reply = await handleCustomerReply(supa, from, text, adminId, msg.context?.id);
    if (reply) return reply;
    console.log('unregistered whatsapp sender', `***${String(from).slice(-4)}`);
    await sendText(from, 'This number is not registered for visit logging. Ask your admin to add it in Admin → WhatsApp intake.');
    return { status: 'unmatched', error: 'Sender is not a registered staff number and matches no recent follow-up' };
  }
  const {data:staff}=await supa.from('profiles').select('id,admin_id,role,status,deleted_at,shop_id').eq('id',contact.profile_id).maybeSingle();
  if (!staff || staff.status!=='active' || staff.deleted_at || !['admin','manager','user'].includes(staff.role) || (staff.role==='admin'?staff.id!==adminId:staff.admin_id!==adminId)) return {status:'unmatched',adminId,error:'Staff assignment is inactive or outside the business'};
  if (!contact.is_approved) {
    await sendText(from, 'Your number is pending approval. Ask your admin to approve it in Admin → WhatsApp intake.');
    return { status: 'unmatched', adminId: contact.admin_id, error: 'Number pending approval' };
  }
  await supa.from('wa_contacts').update({ last_message_at: new Date().toISOString() }).eq('id', contact.id);

  if (/^(cancel|stop|reset)$/i.test(text)) {
    await supa.from('wa_sessions').delete().eq('phone', from).eq('admin_id',contact.admin_id);
    await sendText(from, 'Cancelled. Send a new message to log another visit.');
    return { status: 'ignored', adminId: contact.admin_id };
  }

  const { data: existing } = await supa.from('wa_sessions').select('*').eq('phone', from).eq('admin_id',adminId).maybeSingle();
  const fresh = existing && new Date(existing.expires_at).getTime() > Date.now() ? existing : null;
  if (existing && !fresh) await supa.from('wa_sessions').delete().eq('phone', from).eq('admin_id',contact.admin_id);

  // --- Step: awaiting shop choice ---
  if (fresh?.step === 'shop') {
    const options = fresh.options || [];
    const pick = Number(text);
    if (!pick || pick < 1 || pick > options.length) {
      await sendText(from, `Please reply with a number:\n${numbered(options)}`);
      return { status: 'ignored', adminId: contact.admin_id };
    }
    const shop = options[pick - 1];
    if (!permitsIntakeShop(staff,adminId,shop.id)) return {status:'error',adminId,error:'Shop assignment changed'};
    const draft = { ...(fresh.draft || {}), shop_id: shop.id, shop_name: shop.label };
    return await askReason(supa, from, contact, draft);
  }

  // --- Step: awaiting reason choice ---
  if (fresh?.step === 'reason') {
    const options = fresh.options || [];
    const pick = Number(text);
    if (!pick || pick < 1 || pick > options.length) {
      await sendText(from, `Please reply with a number:\n${numbered(options)}`);
      return { status: 'ignored', adminId: contact.admin_id };
    }
    const opt = options[pick - 1];
    const draft = { ...(fresh.draft || {}), reason_option_id: opt.id, reason_label: opt.label };
    try {
      const entryId = await createEntry(supa, { draft }, contact);
      await supa.from('wa_sessions').delete().eq('phone', from).eq('admin_id',contact.admin_id);
      await sendText(
        from,
        `Logged ✅\nShop: ${draft.shop_name || '-'}\nReason: ${opt.label}\nNote: ${draft.notes || '(voice/photo only)'}`,
      );
      return { status: 'processed', adminId: contact.admin_id, entryId };
    } catch (e: any) {
      await sendText(from, `Could not save the visit: ${e.message || 'unknown error'}`);
      return { status: 'error', adminId: contact.admin_id, error: e.message || 'unknown error' };
    }
  }

  // --- New conversation: capture content, then ask shop ---
  const draft: Record<string, unknown> = { notes: text || '' };
  if (msg.type === 'image' && msg.image?.id) draft.image_ids = [msg.image.id];
  if (msg.image?.caption) draft.notes = msg.image.caption;
  if ((msg.type === 'audio' || msg.type === 'voice') && (msg.audio?.id || msg.voice?.id)) {
    draft.audio_id = msg.audio?.id || msg.voice?.id;
  }
  if (!draft.notes && !draft.image_ids && !draft.audio_id) {
    await sendText(from, 'Send the visit details as text, a photo or a voice note to start logging.');
    return { status: 'ignored', adminId: contact.admin_id };
  }

  const { data: shops } = await supa
    .from('shops')
    .select('id, name')
    .eq('admin_id', contact.admin_id)
    .is('deleted_at', null)
    .order('name');
  const shopList = (shops || []).filter((s:any)=>permitsIntakeShop(staff,adminId,s.id)).map((s: any) => ({ id: s.id, label: s.name }));

  if (shopList.length === 0) {
    await sendText(from, 'No shops are set up yet. Ask your admin to add a shop first.');
    return { status: 'error', adminId: contact.admin_id, error: 'No shops configured for this tenant' };
  }
  if (shopList.length === 1) {
    return await askReason(supa, from, contact, { ...draft, shop_id: shopList[0].id, shop_name: shopList[0].label });
  }

  await setSession(supa, from, {
    admin_id: contact.admin_id,
    profile_id: contact.profile_id,
    step: 'shop',
    draft,
    options: shopList,
  });
  await sendText(from, `Which shop?\n${numbered(shopList)}\n\n(Reply with the number, or "cancel")`);
  return { status: 'processed', adminId: contact.admin_id };
}

async function askReason(supa: any, from: string, contact: any, draft: Record<string, unknown>): Promise<HandleResult> {
  const field = await reasonField(supa, contact.admin_id);
  if (!field) {
    try {
      const entryId = await createEntry(supa, { draft }, contact);
      await supa.from('wa_sessions').delete().eq('phone', from).eq('admin_id',contact.admin_id);
      await sendText(from, `Logged ✅\nShop: ${draft.shop_name || '-'}`);
      return { status: 'processed', adminId: contact.admin_id, entryId };
    } catch (e: any) {
      await sendText(from, `Could not save the visit: ${e.message || 'unknown error'}`);
      return { status: 'error', adminId: contact.admin_id, error: e.message || 'unknown error' };
    }
  }

  const { data: opts } = await supa
    .from('custom_field_options')
    .select('id, value')
    .eq('custom_field_id', field.id)
    .is('deleted_at', null)
    .order('display_order');
  const list = (opts || []).map((o: any) => ({ id: o.id, label: o.value }));

  if (list.length === 0) {
    try {
      const entryId = await createEntry(supa, { draft }, contact);
      await supa.from('wa_sessions').delete().eq('phone', from).eq('admin_id',contact.admin_id);
      await sendText(from, `Logged ✅\nShop: ${draft.shop_name || '-'}`);
      return { status: 'processed', adminId: contact.admin_id, entryId };
    } catch (e: any) {
      await sendText(from, `Could not save the visit: ${e.message || 'unknown error'}`);
      return { status: 'error', adminId: contact.admin_id, error: e.message || 'unknown error' };
    }
  }

  await setSession(supa, from, {
    admin_id: contact.admin_id,
    profile_id: contact.profile_id,
    step: 'reason',
    draft: { ...draft, reason_field_id: field.id },
    options: list,
  });
  await sendText(from, `${field.name}?\n${numbered(list)}\n\n(Reply with the number, or "cancel")`);
  return { status: 'processed', adminId: contact.admin_id };
}

/**
 * Idempotency: claim an event id. Returns false when this exact event was already
 * seen (Meta retries the same payload), so nothing gets processed twice.
 */
async function claimEvent(
  supa: any,
  eventId: string,
  kind: 'message' | 'status',
  phone: string | undefined,
  payload: unknown,
): Promise<boolean> {
  const { error } = await supa
    .from('wa_webhook_events')
    .insert({ event_id: eventId, kind, phone: phone ?? null, payload: payload ?? {}, status: 'received' });
  if (!error) return true;
  // Duplicate key -> already handled; just record the retry attempt.
  const { data: existing } = await supa
    .from('wa_webhook_events')
    .select('id, attempts')
    .eq('event_id', eventId)
    .maybeSingle();
  if (existing) {
    await supa
      .from('wa_webhook_events')
      .update({ attempts: (existing.attempts || 1) + 1 })
      .eq('id', existing.id);
  }
  return false;
}

async function finishEvent(supa: any, eventId: string, res: HandleResult) {
  await supa
    .from('wa_webhook_events')
    .update({
      status: res.status,
      admin_id: res.adminId ?? null,
      follow_up_id: res.followUpId ?? null,
      entry_id: res.entryId ?? null,
      error_message: res.error ?? null,
      processed_at: new Date().toISOString(),
    })
    .eq('event_id', eventId);
}

/** Maps a WhatsApp delivery receipt onto the follow-up it belongs to. */
async function handleStatus(supa: any, st: any): Promise<HandleResult> {
  const messageId: string = st.id;
  const state: string = st.status; // sent | delivered | read | failed
  const ts = st.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString();

  const { data: fu } = await supa
    .from('follow_ups')
    .select('id, admin_id, entry_id, delivery_status, delivered_at')
    .eq('wa_message_id', messageId)
    .maybeSingle();

  if (!fu) {
    return { status: 'unmatched', error: `No follow-up linked to WhatsApp message ${messageId}` };
  }

  const rank: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
  const patch: Record<string, unknown> = {};
  // Never move a follow-up backwards when receipts arrive out of order.
  if ((rank[state] ?? 0) >= (rank[fu.delivery_status] ?? 0)) patch.delivery_status = state;
  if (state === 'delivered') patch.delivered_at = ts;
  if (state === 'read') { patch.read_at = ts; patch.delivered_at = fu.delivered_at ?? ts; }
  if (state === 'failed') patch.delivery_error = st.errors?.[0]?.title || 'Delivery failed';

  if (Object.keys(patch).length > 0) {
    await supa.from('follow_ups').update(patch).eq('id', fu.id);
  }
  return { status: 'processed', adminId: fu.admin_id, followUpId: fu.id, entryId: fu.entry_id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const url = new URL(req.url);

  // Meta verification handshake
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    if (!VERIFY_TOKEN) return new Response('not configured', { status: 503, headers: corsHeaders });
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      return new Response(challenge, { status: 200, headers: { ...corsHeaders, 'Content-Type': 'text/plain' } });
    }
    return new Response('forbidden', { status: 403, headers: corsHeaders });
  }

  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) {
    return json({ error: 'invalid signature' }, 401);
  }

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  const supa = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  try {
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const profileName = value.contacts?.[0]?.profile?.name;
        const receivingNumberId=String(value.metadata?.phone_number_id || '');
        const {data:channel}=await supa.from('whatsapp_channels').select('admin_id').eq('phone_number_id',receivingNumberId).is('deleted_at',null).maybeSingle();
        if(!channel) continue;
        const {data:tenant}=await supa.from('profiles').select('status,deleted_at').eq('id',channel.admin_id).maybeSingle();
        if(!tenant || tenant.status!=='active' || tenant.deleted_at)continue;

        // Inbound messages — one event row per WhatsApp message id (idempotent)
        for (const msg of value.messages || []) {
          const eventId = `msg:${msg.id}`;
          const claimed = await claimEvent(supa, eventId, 'message', msg.from, msg);
          if (!claimed) {
            console.log('duplicate whatsapp event ignored', eventId);
            continue;
          }
          try {
            const res = await handleMessage(supa, msg, profileName, channel.admin_id);
            await finishEvent(supa, eventId, res);
          } catch (e: any) {
            await finishEvent(supa, eventId, { status: 'error', error: e?.message || String(e) });
          }
        }

        // Delivery receipts — sent / delivered / read / failed
        for (const st of value.statuses || []) {
          const eventId = `status:${st.id}:${st.status}`;
          const claimed = await claimEvent(supa, eventId, 'status', st.recipient_id, st);
          if (!claimed) continue;
          try {
            const res = await handleStatus(supa, st);
            await finishEvent(supa, eventId, res);
          } catch (e: any) {
            await finishEvent(supa, eventId, { status: 'error', error: e?.message || String(e) });
          }
        }
      }
    }
  } catch (e) {
    console.error('whatsapp-webhook error', e);
  }

  // Always 200 so Meta does not retry endlessly.
  return json({ received: true });
});
