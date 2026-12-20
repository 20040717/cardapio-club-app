// Conversa com uma página do app de teste (painel, WhatsApp ou iFood de mentira). Uso: node zap.mjs painel|zap|ifood "<expressão>"
const [qual, expr] = process.argv.slice(2), P = process.env.CDP_PORTA || 9333, dorme = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log('"sem resposta em 110 s"'); process.exit(0); }, 110000);
const re = qual === 'zap' ? /^https:\/\/web\.whatsapp\.com/ : qual === 'ifood' ? /^https:\/\/gestordepedidos\.ifood\.com\.br/ : /^https:\/\/(www\.)?cardapioclub\.com/;
let p; for (let i = 0; i < 25 && !p; i++) { try { p = (await (await fetch(`http://127.0.0.1:${P}/json/list`)).json()).find(x => x.type === 'page' && re.test(x.url)); } catch (e) { /* abrindo */ } if (!p) await dorme(1000); }
if (!p) { console.log('"página não achada"'); process.exit(0); }
const ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const ponte = `window.__z = window.__z || (() => { let n = 9000; const ab = {}, antes = window.__ccImp; window.__ccImp = (i, r) => { if (ab[i]) { ab[i](r); delete ab[i]; } else if (antes) antes(i, r); };
  return (acao, d) => new Promise(ok => { const i = String(++n); ab[i] = ok; setTimeout(() => ok('sem resposta'), 95000); CardapioAndroid.impPedir(i, acao, JSON.stringify(d || {})); }); })(); window.__avisos = window.__avisos || (addEventListener('cc-zap', () => { window.__n = (window.__n || 0) + 1; }), addEventListener('cc-ifood-pedidos', () => { window.__ni = (window.__ni || 0) + 1; }), true);`;
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id !== 1) return; const r = d.result || {}; console.log(JSON.stringify(r.exceptionDetails ? { erro: String((r.exceptionDetails.exception || {}).description).slice(0, 200) } : (r.result || {}).value)); process.exit(0); };
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => { ${qual === 'painel' ? ponte : ''} return await (${expr}); })()`, awaitPromise: true, returnByValue: true } }));
