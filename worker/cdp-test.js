// 用 CDP 在真 chrome 里打开 dolphin.gn0.cc，调用 window.__turnstilePass('dummy')，
// 读回 #gateHint 文案，验证浏览器侧到 trycloudflare 后端的 fetch 是否真的通。
const http = require('http');

function get(path) {
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: 9333, path }, (r) => {
      let b = '';
      r.on('data', (d) => (b += d));
      r.on('end', () => res(JSON.parse(b)));
    }).on('error', rej);
  });
}

(async () => {
  const targets = await get('/json/list');
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await new Promise((r) => (ws.onopen = r));

  await send('Page.enable');
  await send('Page.navigate', { url: 'https://dolphin.gn0.cc/' });
  await new Promise((r) => setTimeout(r, 6000));

  const r1 = await send('Runtime.evaluate', {
    expression: `(() => {
      const f = document.querySelector('.cf-turnstile iframe');
      return JSON.stringify({ ts: !!window.turnstile, frame: !!f, pass: typeof window.__turnstilePass });
    })()`,
    returnByValue: true,
  });
  console.log('page-state', r1.result.result.value);

  await send('Runtime.evaluate', { expression: `window.__turnstilePass('dummy-invalid-token')` });
  await new Promise((r) => setTimeout(r, 5000));

  const r2 = await send('Runtime.evaluate', {
    expression: `(function(){ var g=document.getElementById('gateHint'); return g ? g.textContent : 'no hint'; })()`,
    returnByValue: true,
  });
  console.log('gateHint', JSON.stringify(r2.result.result.value));
  ws.close();
  process.exit(0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
