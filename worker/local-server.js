// Turnstile siteverify 的本地/内网版后端。
// 逻辑与 worker.js 完全一致，只是跑在 Node 的 http 服务里，
// 这样没有 Cloudflare 账号也能先把后端接上（配合 cloudflared tunnel 暴露到公网）。
//
// 用法：
//   set TURNSTILE_SECRET=<secret>
//   node local-server.js            # 默认监听 8799
//   set PORT=9000 & node local-server.js
//
// 可选环境变量：
//   TURNSTILE_SECRET  必填，widget 的 Secret Key
//   PORT              监听端口，默认 8799
//   ALLOW_ORIGIN      允许的来源，默认 https://dolphin.gn0.cc
//   ALLOW_HOSTNAME    期望的 hostname，默认 dolphin.gn0.cc
//   ALLOW_ACTION      期望的 action，默认 download

const http = require('http');

const SECRET = process.env.TURNSTILE_SECRET || '';
const PORT = parseInt(process.env.PORT || '8799', 10);
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || 'https://dolphin.gn0.cc';
const ALLOW_HOSTNAME = process.env.ALLOW_HOSTNAME || 'dolphin.gn0.cc';
const ALLOW_ACTION = process.env.ALLOW_ACTION || 'download';
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

if (!SECRET) {
  console.error('缺少 TURNSTILE_SECRET 环境变量');
  process.exit(1);
}

function cors(origin) {
  const ok = origin === ALLOW_ORIGIN;
  return {
    'access-control-allow-origin': ok ? origin : ALLOW_ORIGIN,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    'cache-control': 'no-store',
  };
}

function send(res, status, body, origin) {
  const payload = JSON.stringify(body);
  res.writeHead(status, Object.assign({ 'content-type': 'application/json; charset=utf-8' }, cors(origin)));
  res.end(payload);
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin || '';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors(origin));
    return res.end();
  }
  if (req.method !== 'POST') {
    return send(res, 405, { ok: false, error: 'method_not_allowed' }, origin);
  }

  let raw = '';
  let tooBig = false;
  req.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 8192) {
      tooBig = true;
      req.destroy();
    }
  });
  req.on('end', async () => {
    if (tooBig) return send(res, 413, { ok: false, error: 'too_large' }, origin);

    let token;
    try {
      token = JSON.parse(raw || '{}').token;
    } catch (e) {
      return send(res, 400, { ok: false, error: 'bad_json' }, origin);
    }
    if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
      return send(res, 400, { ok: false, error: 'no_token' }, origin);
    }

    const form = new URLSearchParams();
    form.set('secret', SECRET);
    form.set('response', token);
    const remoteip = req.headers['cf-connecting-ip'] || (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (remoteip) form.set('remoteip', remoteip);

    try {
      const r = await fetch(VERIFY_URL, { method: 'POST', body: form });
      const data = await r.json();
      const hostOk = !data.hostname || data.hostname === ALLOW_HOSTNAME;
      const actionOk = !data.action || data.action === ALLOW_ACTION;
      if (data.success === true && hostOk && actionOk) {
        return send(res, 200, { ok: true, hostname: data.hostname, action: data.action }, origin);
      }
      return send(res, 403, {
        ok: false,
        codes: data['error-codes'] || [],
        hostname: data.hostname || null,
        action: data.action || null,
      }, origin);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'verify_unreachable' }, origin);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('turnstile verify listening on 0.0.0.0:' + PORT);
});
