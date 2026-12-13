// Fala com o app aberto com --remote-debugging-port=9222 (Chrome DevTools Protocol), sem dependências (Node 22).
// node cdp.mjs estado | imprimir <impressora> | ir <url> | fechar | foto <arquivo> | esperar <regex-url> [segundos]
import { writeFileSync } from 'node:fs';
const [cmd, a1, a2] = process.argv.slice(2);
const PORTA = process.env.CDP_PORTA || '9222';
setTimeout(() => { console.log(JSON.stringify({ erro: 'sem resposta da página em 100 s' })); process.exit(0); }, 100000).unref();
const dorme = ms => new Promise(r => setTimeout(r, ms));

async function pagina() {
  for (let i = 0; i < 40; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${PORTA}/json/list`)).json();
      const p = l.find(x => x.type === 'page' && /^https:\/\/(www\.)?cardapioclub\.com\//.test(x.url) && !/[?&]app=1/.test(x.url));
      if (p) return p;
    } catch (e) { /* app ainda abrindo */ }
    await dorme(1000);
  }
  throw new Error('app sem página do cardapioclub.com em 60 s');
}
async function conectar() {
  const p = await pagina();
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; setTimeout(() => j(new Error('conexão com a página demorou')), 15000); });
  let id = 0; const esp = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && esp.has(d.id)) { esp.get(d.id)(d); esp.delete(d.id); } };
  const enviar = (method, params = {}, ms = 45000) => new Promise((r, j) => {
    const n = ++id; esp.set(n, r); ws.send(JSON.stringify({ id: n, method, params }));
    setTimeout(() => esp.has(n) && (esp.delete(n), j(new Error('sem resposta em ' + ms / 1000 + ' s: ' + method))), ms);
  });
  const avaliar = async (expr, ms) => {
    const d = await enviar('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, ms);
    if (d.result && d.result.exceptionDetails) throw new Error(JSON.stringify(d.result.exceptionDetails).slice(0, 300));
    return d.result && d.result.result && d.result.result.value;
  };
  return { ws, enviar, avaliar };
}

const c = await conectar();
let saida;
const CUPOM = `<!doctype html><html><head><meta charset="utf-8"><style>body{font:14px monospace;width:72mm}</style></head><body>
<h2>Cardápio Club - TESTE</h2><p>Pedido #123 · Mesa 4</p><p>1x X-Burguer ......... R$ 25,90</p><p>Total: R$ 25,90</p></body></html>`;
if (cmd === 'estado') {
  saida = await c.avaliar(`(async () => ({ url: location.href, titulo: document.title, ponte: typeof (window.CardapioApp || window.CardapioAndroid),
    info: window.CardapioApp ? await CardapioApp.info() : window.CardapioAndroid ? JSON.parse(CardapioAndroid.estado()) : null,
    impressoras: window.CardapioApp ? await CardapioApp.impressoras() : null,
    largura: innerWidth, altura: innerHeight, visivel: document.visibilityState }))()`);
} else if (cmd === 'imprimir') {
  const t0 = Date.now();
  saida = await c.avaliar(`CardapioApp.imprimir(${JSON.stringify(CUPOM)}, { impressora: ${JSON.stringify(a1 || '')} })`, 60000);
  saida = { ...(saida || {}), segundos: (Date.now() - t0) / 1000 };
} else if (cmd === 'ir') {
  await c.enviar('Page.navigate', { url: a1 }); await dorme(8000);
  saida = await c.avaliar('location.href');
} else if (cmd === 'tela') {
  /* a página cabe na tela? (largura montada x largura visível, e nada passando da lateral) */
  if (a1) { await c.enviar('Page.navigate', { url: a1 }); await dorme(7000); }
  saida = await c.avaliar(`(() => { const v = visualViewport, d = document.documentElement; return { pagina: location.pathname, montada: innerWidth, visivel: Math.round(v.width),
    rola: d.scrollWidth, zoom: +v.scale.toFixed(3), altura: innerHeight, cabe: v.width >= innerWidth - 2 && d.scrollWidth <= innerWidth + 1 }; })()`);
} else if (cmd === 'cair') {
  c.enviar('Page.crash', {}, 5000).catch(() => {}); await dorme(3000); saida = 'derrubada';
} else if (cmd === 'onde') {
  /* centro de um campo, em pontos da tela (sem o deslocamento da barra de cima) */
  saida = await c.avaliar(`(() => { const r = document.querySelector(${JSON.stringify(a1)}).getBoundingClientRect(), k = devicePixelRatio * visualViewport.scale; return { x: Math.round((r.left + r.width / 2) * k), y: Math.round((r.top + r.height / 2) * k), dpr: devicePixelRatio }; })()`);
} else if (cmd === 'tela-impressora') {
  saida = await c.avaliar(`(async () => { await new Promise(r => setTimeout(r, 4000)); const q = s => document.querySelector(s);
    return { url: location.href, app: q('#im-pc-app') ? !q('#im-pc-app').hidden : null, nav: q('#im-pc-nav') ? !q('#im-pc-nav').hidden : null,
      opcoes: q('#im-pc-imp') ? [...q('#im-pc-imp').options].map(o => o.textContent) : null }; })()`);
} else if (cmd === 'js') {
  saida = await c.avaliar(process.env.CC_JS, 90000);                /* expressão na variável: sem briga de aspas com o PowerShell */
} else if (cmd === 'janelas') {
  saida = (await (await fetch(`http://127.0.0.1:${PORTA}/json/list`)).json()).filter(x => x.type === 'page').map(x => x.url);
} else if (cmd === 'fechar') {
  saida = await c.avaliar('window.close(), "pedido de fechar enviado"');
} else if (cmd === 'foto') {
  const d = await c.enviar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(a1, Buffer.from(d.result.data, 'base64')); saida = a1;
} else if (cmd === 'esperar') {
  const re = new RegExp(a1), fim = Date.now() + (Number(a2) || 30) * 1000;
  while (Date.now() < fim) { saida = await c.avaliar('location.href'); if (re.test(saida)) break; await dorme(1000); }
}
console.log(JSON.stringify(saida));
c.ws.close();
process.exit(0);
