export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = {
      'Access-Control-Allow-Origin': 'https://dolphin.gn0.cc',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '86400'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);
    let body;
    try { body = await request.json(); } catch { return json({ ok: false, error: 'bad_json' }, 400, cors); }
    const token = body && typeof body.token === 'string' ? body.token : '';
    if (!token || token.length > 2048) return json({ ok: false, error: 'no_token' }, 400, cors);
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET);
    form.append('response', token);
    form.append('remoteip', request.headers.get('CF-Connecting-IP') || '');
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const data = await r.json().catch(() => ({}));
    const hostOk = !data.hostname || data.hostname === 'dolphin.gn0.cc';
    const actionOk = !data.action || data.action === 'download';
    const ok = data.success === true && hostOk && actionOk;
    return json({ ok, codes: data['error-codes'] || [], hostname: data.hostname || null, action: data.action || null }, ok ? 200 : 403, cors);
  }
};
function json(o, status, cors) {
  return new Response(JSON.stringify(o), { status, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, cors) });
}
