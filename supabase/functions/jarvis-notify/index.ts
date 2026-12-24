import webpush from 'npm:web-push@3.6.7';
import { timingSafeEqual } from 'node:crypto';

// This endpoint is a private worker, authenticated with a dedicated random
// worker credential, never a public cron endpoint or a service-role key.
function dbHeaders() {
  const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('Missing DB configuration');
  const headers: Record<string,string> = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
  return headers;
}
async function db(path: string, method = 'GET', payload?: unknown) {
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + path, { method, headers: dbHeaders(), body: payload === undefined ? undefined : JSON.stringify(payload) });
  if (!r.ok) throw new Error(`database status ${r.status}`);
  const raw = await r.text();
  return raw ? JSON.parse(raw) : null;
}
function equal(a: string, b: string) {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function allowed(endpoint: string) {
  try {
    const u = new URL(endpoint), host = u.hostname;
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.hash &&
      (host.endsWith('.push.apple.com') || host === 'push.apple.com' || host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host.endsWith('.notify.windows.com'));
  } catch { return false; }
}

export default { async fetch(req: Request) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const auth = req.headers.get('x-jarvis-worker') || '';
  if (auth.length !== 64) return new Response('Unauthorized', { status: 401 });
  try {
    let [config] = await db('jarvis_push_config?id=eq.1&select=worker_secret,vapid_public,vapid_private');
    if (!config || !equal(auth, config.worker_secret)) return new Response('Unauthorized', { status: 401 });
    if (!config.vapid_public) {
      const keys = webpush.generateVAPIDKeys();
      await db('jarvis_push_config?id=eq.1&vapid_public=is.null', 'PATCH', { vapid_public: keys.publicKey, vapid_private: keys.privateKey });
      [config] = await db('jarvis_push_config?id=eq.1&select=vapid_public,vapid_private');
    }
    webpush.setVapidDetails('https://jarvis-static-ten.vercel.app', config.vapid_public, config.vapid_private);
    // Recover exhausted leases rather than leaving a crashed last attempt stuck forever.
    await db('jarvis_reminders?status=eq.sending&attempts=gte.5&lease_until=lte.' + encodeURIComponent(new Date().toISOString()), 'PATCH', { status: 'failed', last_error: 'Delivery timed out', lease_token: null, lease_until: null });
    const reminders = await db('rpc/jarvis_claim_reminders', 'POST', {}) || [];
    if (!reminders.length) return Response.json({ ok: true, processed: 0 });
    const devices = await db('jarvis_push_subscriptions?select=endpoint,subscription&limit=20') || [];
    const results = await Promise.all(reminders.map(async (r: {id:number,body:string,due_at:string,lease_token:string,kind?:string}) => {
      const payload = JSON.stringify({ title: 'J.A.R.V.I.S.', body: ['morning','proactive'].includes(r.kind || '') ? r.body : 'Påminnelse, sir. ' + r.body, tag: `jarvis-${r.id}-${r.due_at}`, url: '/' });
      const deliveries = await Promise.all(devices.map(async (device: {endpoint:string,subscription:webpush.PushSubscription}) => {
        if (!allowed(device.endpoint) || device.subscription.endpoint !== device.endpoint) return false;
        try {
          await webpush.sendNotification(device.subscription, payload, { TTL: r.kind === 'proactive' ? 300 : 3600, urgency: 'normal', timeout: 8000 });
          return true;
        } catch (e) {
          const status = (e as {statusCode?:number}).statusCode;
          if (status === 404 || status === 410) {
            await db('jarvis_push_subscriptions?endpoint=eq.' + encodeURIComponent(device.endpoint), 'DELETE');
          }
          return false;
        }
      }));
      // Each accepted push counts as successful dispatch, not confirmed reading.
      const ok = deliveries.some(Boolean);
      await db('rpc/jarvis_finish_reminder', 'POST', { p_id: r.id, p_lease: r.lease_token, p_ok: ok, p_error: ok ? null : 'No device accepted push' });
      return ok;
    }));
    return Response.json({ ok: true, processed: reminders.length, accepted: results.filter(Boolean).length });
  } catch (e) {
    console.error('JARVIS worker:', e instanceof Error ? e.name : 'error');
    return Response.json({ ok: false }, { status: 500 });
  }
}};

