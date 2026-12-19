// IMPRESSORA AUTOMÁTICA num celular virtual (13/12/2026): app de teste de verdade + impressoras de mentira na porta 9100 do computador do emulador
// (10.0.2.2 visto do celular). Uso: node testes/impressora-android.mjs <api> <pasta-das-fotos>. Precisa de adb e do app instalado e aberto.
// As páginas do site usam os arquivos de testes/site/ (os que ainda vão ser publicados). Bluetooth e cabo USB não existem no emulador.
import { execFileSync } from 'node:child_process'; import { writeFileSync, existsSync, readFileSync, appendFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const { ligar, imagem, pbm } = createRequire(import.meta.url)('./impressora-falsa.js');
const API = Number(process.argv[2]), D = process.argv[3], P = 'com.cardapioclub.app', IMP = 'rede:10.0.2.2', AQUI = new URL('.', import.meta.url).pathname;
const dorme = ms => new Promise(r => setTimeout(r, ms)); let falhou = 0;
const ok = (n, c, x = '') => { const l = `| ${c ? '✅' : '❌'} | ${n} | ${c ? '' : String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400)} |`; console.log(l); appendFileSync(`${D}/resultado-android-${API}.md`, l + '\n'); if (!c) falhou = 1; };
const adb = (...a) => { try { return execFileSync('adb', a, { encoding: 'utf8', timeout: 60000, maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return String(e.stdout || ''); } };
const sh = (...a) => adb('shell', ...a), foto = n => { try { writeFileSync(`${D}/android${API}-${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 1e8 })); } catch (e) { /* */ } };
const ate = async (f, ms = 20000) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (await f()) return true; await dorme(400); } return false; };
const alvos = async () => { const pid = sh('pidof', P).trim(); adb('forward', '--remove-all'); adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid); return (await fetch('http://127.0.0.1:9333/json/list')).json(); };
async function falar(qual, seg = 40) {
  let a; await ate(async () => { try { a = (await alvos()).find(x => x.type === 'page' && qual.test(x.url)); } catch (e) { a = null; } return a; }, seg * 1000); if (!a) return null;
  const ws = new WebSocket(a.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const esp = new Map(), ouve = []; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const f = esp.get(d.id); esp.delete(d.id); f && f(d); } else ouve.forEach(f => f(d)); };
  const env = (method, params = {}) => new Promise((r, j) => { const i = ++n; esp.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => esp.delete(i) && j(new Error('sem resposta: ' + method)), 100000); });
  const e = async x => { const d = await env('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (d.result && d.result.exceptionDetails) throw new Error(JSON.stringify(d.result.exceptionDetails).slice(0, 400)); return d.result && d.result.result && d.result.result.value; };
  /* arquivos do site que ainda não foram publicados */
  const trocar = async () => { ouve.push(async d => { if (d.method !== 'Fetch.requestPaused') return; const u = new URL(d.params.request.url), f = AQUI + 'site' + u.pathname + (/\.\w+$/.test(u.pathname) ? '' : '.html');
      if (existsSync(f)) env('Fetch.fulfillRequest', { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: /\.js$/.test(f) ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' }], body: readFileSync(f).toString('base64') }); else env('Fetch.continueRequest', { requestId: d.params.requestId }); });
    const fe = await env('Fetch.enable', { patterns: [{ urlPattern: 'https://cardapioclub.com/*' }] });
    if (fe.error) { console.log('navegador antigo: ponte nova posta antes da página'); await env('Page.enable'); await env('Page.addScriptToEvaluateOnNewDocument', { source: `(function r(){if(!document.documentElement)return setTimeout(r,0);${readFileSync(AQUI + 'site/js/app-android.js', 'utf8')}\n})()` }); }
    await env('Network.enable'); await env('Network.setCacheDisabled', { cacheDisabled: true }); };
  return { env, e, trocar, ir: async u => { await env('Page.navigate', { url: u }); await dorme(7000); }, fim: () => ws.close() };
}
/* desde o app 1.2.1 o cupom sai em TEXTO (48 letras em 80 mm, 32 em 58 mm) + o QR em foto: '' = certo, senão o que está errado (19/12/2026) */
const cupomRuim = (t, mm, n) => { const c = mm === 80 ? 48 : 32, l = t.split('\n'), maior = Math.max(...l.map(x => x.length)); return maior !== c ? `linha de ${maior} letras, devia ser ${c}` : !t.includes('PEDIDO No ' + n) ? 'sem o número' : l.filter(x => /^\d+x Pizza 1\/2 Calabresa.*R\$ 32,90$/.test(x)).length !== 12 ? 'itens faltando' : !/^TOTAL +R\$ 394,80$/m.test(t) ? 'sem o total' : ''; };
const comandaRuim = (im, mm) => { const c = mm === 80 ? 48 : 32, t = im.texto, maior = Math.max(...t.split('\n').map(x => x.length)); return maior !== c ? `linha de ${maior} letras, devia ser ${c}` : ['CLIENTE', 'Rua das Flores, 10 - Centro', 'OBS: bem assada', 'PAGAMENTO Dinheiro', 'Sem cebola, por favor', 'CARDAPIO CLUB'].find(x => !t.includes(x)) || (!/^TOTAL +R\$ 32,00$/m.test(t) ? 'sem o total' : im.w < 160 || im.h < 160 || caixa(im).pct < .2 ? 'sem o QR' : ''); };
const caixa = im => { let e = im.w, d = 0, n = 0; im.linhas.forEach(l => l.forEach((v, x) => { if (v) { n++; if (x < e) e = x; if (x > d) d = x; } })); return { e, d, n, pct: n / (im.w * im.h) }; };
const cupom = (mm, n, m = 3) => `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${mm}mm auto;margin:${m}mm}*{box-sizing:border-box}body{margin:0;width:${mm - 2 * m}mm;font:13px/1.4 Arial,sans-serif;color:#000}.l{display:flex;justify-content:space-between}.f{background:#000;color:#fff;padding:4px;font-weight:700}hr{border:0;border-top:2px solid #000}</style></head><body><div class="f">PEDIDO Nº ${n}</div>${Array.from({ length: 12 }, (_, i) => `<div class="l"><span>${i + 1}x Pizza ½ Calabresa + Açaí</span><b>R$ 32,90</b></div>`).join('')}<hr><div class="l"><b>TOTAL</b><b>R$ 394,80</b></div></body></html>`;

const imp = await ligar('0.0.0.0', 9100);
let w = await falar(/cardapioclub\.com/); if (!w) { ok('impressora: página do app aberta', false); process.exit(1); }
await w.trocar(); await w.ir('https://cardapioclub.com/login');
/* login não carrega a ponte: põe o arquivo do site nesta página */
await w.e(readFileSync(AQUI + 'site/js/app-android.js', 'utf8') + ';1');
ok('impressora: ponte nova no app', await w.e('typeof CardapioAndroid.impPedir==="function"&&typeof CardapioApp.procurar==="function"'));
const r = await w.e('CardapioApp.procurar(true)'); const mesma = /inet 10\.0\.2\./.test(sh('ip', 'addr')); console.log('celular na rede da impressora:', mesma, sh('ip', 'addr').match(/inet [\d.]+/g));
if (!mesma) ok('impressora: outra rede = procura e não acha nada, sem travar', r && Array.isArray(r.impressoras), r); else ok('impressora: acha sozinha a da rede', r && r.impressoras.some(x => x.nome === IMP && x.estado === 'ok' && x.ligacao === 'rede'), r);
ok('impressora: diz como está o Bluetooth', /^(nao|permissao|desligado|ok)$/.test(r && r.bluetooth), r); console.log('bluetooth:', r && r.bluetooth);
const manda = (mm, n, m) => w.e(`CardapioApp.imprimir(${JSON.stringify(cupom(mm, n, m))},{impressora:'${IMP}'})`);
for (const [mm, pontos] of [[80, 576], [58, 384]]) {
  const antes = imp.papeis.length, t0 = Date.now(), x = await manda(mm, 100 + mm); const seg = ((Date.now() - t0) / 1000).toFixed(1);
  ok(`impressora: papel de ${mm} mm confirmado (${seg} s)`, x && x.ok && imp.papeis.length === antes + 1, [x, imp.papeis.length]);
  const p = imp.papeis.at(-1); if (!p) continue; const im = imagem(p), _ = writeFileSync(`${D}/papel-${API}-${mm}.pbm`, pbm(im));
  const erro = cupomRuim(im.texto, mm, 100 + mm); ok(`impressora: ${mm} mm usa a largura certa, sem cortar`, !erro, erro);
}
/* a comanda de verdade do painel (feita pelo js/pedidos.js; comanda.py), nos dois papéis */
for (const mm of [80, 58]) { const f = AQUI + `site/comanda-${mm}.html`; if (!existsSync(f)) continue; const n = imp.papeis.length, x = await w.e(`CardapioApp.imprimir(${JSON.stringify(readFileSync(f, 'utf8'))},{impressora:'${IMP}'})`), im = imp.papeis.length > n ? imagem(imp.papeis.at(-1)) : null;
  if (im) writeFileSync(`${D}/papel-${API}-comanda${mm}.pbm`, pbm(im)); ok(`impressora: comanda do painel em ${mm} mm`, x && x.ok && im && !comandaRuim(im, mm), [x, im && comandaRuim(im, mm)]); }
for (const [e, t] of [['papel', 'sem papel'], ['tampa', 'tampa aberta']]) { imp.estado = e; const n = imp.papeis.length, x = await manda(80, 1); ok(`impressora: ${t} = não manda e avisa`, x && !x.ok && x.motivo === e && !x.duvida && imp.papeis.length === n, x); }
imp.estado = 'ok'; await imp.desligar(); let x = await manda(80, 2); ok('impressora: desligada = espera, sem dúvida', x && !x.ok && x.motivo === 'desligada' && !x.duvida, x);
ok('impressora: estado "desligada"', (await w.e(`CardapioApp.estado(['${IMP}'])`))[0].estado === 'desligada'); await imp.religar();
imp.travar = true; x = await manda(80, 3); ok('impressora: caiu no meio = dúvida (o site manda "2ª via")', x && !x.ok && x.duvida, x); imp.travar = false;
let n0 = imp.papeis.length; const l = await w.e(`Promise.all([1,2,3,4,5,6].map(n=>CardapioApp.imprimir(${JSON.stringify(cupom(80, 'XX'))}.replace('XX',n),{impressora:'${IMP}'})))`); ok('impressora: 6 de uma vez, 1 papel cada, inteiros', l.every(y => y.ok) && imp.papeis.length === n0 + 6 && new Set(imp.papeis.slice(n0).map(p => imagem(p).h)).size === 1, [l, imp.papeis.length - n0]);
/* tela apagada e app fora da tela */
sh('input', 'keyevent', 'KEYCODE_HOME'); await dorme(3000); sh('input', 'keyevent', 'KEYCODE_SLEEP'); await dorme(15000); n0 = imp.papeis.length; x = await manda(80, 4); const ap = imp.papeis.length > n0 ? imagem(imp.papeis.at(-1)) : null;
ok('impressora: imprime com a tela apagada', x && x.ok && ap && !cupomRuim(ap.texto, 80, 4), [x, ap && cupomRuim(ap.texto, 80, 4)]); sh('input', 'keyevent', 'KEYCODE_WAKEUP'); sh('wm', 'dismiss-keyguard');
/* ESTAÇÃO DO PDV escondida: a página impressora.html de verdade, com o banco de mentira */
const LOJA = '11111111-1111-4111-8111-111111111111', COD = '22222222-2222-4222-8222-222222222222';
const BANCO = `(()=>{const K='t_jobs',le=()=>JSON.parse(localStorage.getItem(K)||'[]'),gr=l=>localStorage.setItem(K,JSON.stringify(l)),f0=window.fetch;localStorage.setItem('cc_estacao_appimp_${COD}',JSON.stringify('${IMP}'));
window.__job=()=>{const l=le(),id=l.length+1;l.push({id,e:'pendente'});gr(l);return id};window.__fila=()=>le().map(j=>j.e).join();
window.fetch=async(u,o)=>{const m=/rpc\\/(\\w+)/.exec(String(u&&u.url||u));if(!m)return f0(u,o);const a=o&&o.body?JSON.parse(o.body):{},l=le();let r=null;
if(m[1]==='pdv_estacao')r={nome:'Caixa',ativa:true,largura:80,premium:true,loja:'Cantina Modelo'};
if(m[1]==='pdv_estacao_proximo'){const j=l.find(x=>x.e==='pendente');if(j){j.e='imprimindo';gr(l)}r=j?{fila:1,job:{id:j.id,tipo:'pedido',criado_em:new Date().toISOString(),online:{numero:500+j.id,tipo:'Entrega',mesa:'',cliente:'Ana',obs:'Tel: (27) 99999-0000',itens:[{qtd:1,nome:'X-Tudo',preco:27}],valor_itens:32,taxa_entrega:5,total:32,criado_em:new Date().toISOString()}}}:{fila:0}}
if(m[1]==='pdv_estacao_feito'){const j=l.find(x=>x.id===a.p_job);if(j)j.e=a.p_ok?'impresso':'pendente';gr(l)}
return new Response(JSON.stringify(r),{status:200,headers:{'Content-Type':'application/json'}})}})()`;
let est = await w.e(`CardapioApp.estacoes('${LOJA}',{codigos:['${COD}'],auto:true})`); ok('estação: o app guarda', est && est.codigos[0] === COD, est);
async function estacao() { const s = await falar(/impressora\?c=|impressora\.html\?c=/); if (!s) return null; await s.trocar(); await s.env('Page.enable'); await s.env('Page.addScriptToEvaluateOnNewDocument', { source: BANCO }); await s.env('Page.reload'); await dorme(8000); return s; }
let s = await estacao(); ok('estação: abre escondida', !!s);
if (s) {
  n0 = imp.papeis.length; await s.e('__job()'); await s.e('__job()'); ok('estação: imprime sozinha, na ordem', await ate(() => imp.papeis.length >= n0 + 2, 40000) && await ate(async () => (await s.e('__fila()')) === 'impresso,impresso', 10000), [imp.papeis.length - n0, await s.e('__fila()'), await s.e("document.querySelector('#im-status').innerText")]);
  if (imp.papeis.length > n0) writeFileSync(`${D}/papel-${API}-estacao.pbm`, pbm(imagem(imp.papeis.at(-1))));
  /* app fechado pela lista de recentes (a tela é destruída) e tela apagada */
  sh('input', 'keyevent', 'KEYCODE_SLEEP'); await dorme(20000); n0 = imp.papeis.length; await s.e('__job()'); ok('estação: imprime com a tela apagada', await ate(() => imp.papeis.length > n0, 40000), await s.e('__fila()'));
  await dorme(3000); imp.estado = 'papel'; n0 = imp.papeis.length; await s.e('__job()'); await dorme(12000); const pend = await s.e('__fila()'); imp.estado = 'ok'; ok('estação: sem papel espera; voltou, sai 1 vez', imp.papeis.length === n0 && /pendente$/.test(pend) && await ate(() => imp.papeis.length > n0, 40000) && (await dorme(6000), imp.papeis.length === n0 + 1), [pend, imp.papeis.length - n0]); s.fim();
}
sh('input', 'keyevent', 'KEYCODE_WAKEUP'); sh('wm', 'dismiss-keyguard'); w.fim();
/* o celular/serviço reinicia: a estação volta sozinha */
sh('am', 'start', '-W', '-n', P + '/.MainActivity'); await dorme(3000); adb('logcat', '-c'); sh('am', 'force-stop', P); await dorme(2000); sh('am', 'start', '-W', '-n', P + '/.MainActivity');
s = await falar(/impressora(\.html)?\?c=/, 60); ok('estação: volta sozinha quando o app abre de novo', !!s); if (s) s.fim();
w = await falar(/cardapioclub\.com\/(?!.*[?&]c=)/); await w.e(readFileSync(AQUI + 'site/js/app-android.js', 'utf8') + ';1'); est = await w.e(`CardapioApp.estacoes('${LOJA}',{codigos:[],auto:false})`); await dorme(3000);
ok('estação: desligou, fecha a página', est.codigos.length === 0 && !(await alvos()).some(a => /impressora(\.html)?\?c=/.test(a.url)), (await alvos()).map(a => a.url));
/* assistente de Bluetooth: pergunta do Android (12+) não trava o app */
if (API >= 31) { w.e("CardapioApp.preparar().then(()=>{window.__prep=1})"); await dorme(4000); foto('permissao-bt'); const tela = sh('dumpsys', 'activity', 'activities'); ok('Bluetooth: o Android pergunta se permite', /GrantPermissionsActivity/.test(tela), 'sem a janela de permissão'); sh('input', 'keyevent', 'KEYCODE_BACK'); ok('Bluetooth: negou e o app segue', await ate(() => w.e('window.__prep===1'), 15000)); }
ok('impressora: sem erro fatal no app', !/FATAL EXCEPTION[\s\S]{0,200}cardapioclub/.test(adb('logcat', '-d')));
process.exit(falhou);
