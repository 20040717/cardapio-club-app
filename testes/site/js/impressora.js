/* =========================================================
   impressora.js — ESTAÇÃO DE IMPRESSÃO do PDV (impressora.html?c=CÓDIGO), 08/12/2026, pedido do dono
   Fica aberta no aparelho ao lado da impressora. Ciclo: pega o PRÓXIMO da fila desta impressora
   (pdv_estacao_proximo: o mais antigo primeiro; "imprimindo" há mais de 90 s volta para a fila) → imprime →
   avisa que imprimiu (pdv_estacao_feito). Vários garçons ao mesmo tempo = sai um por vez, na ordem de chegada.
   - Bluetooth (Android + Chrome, impressora térmica BLE): comandos ESC/POS direto, sem perguntar nada.
     Lembra a impressora (getDevices) e reconecta sozinho quando cai.
   - Computador: cupom em HTML + window.print(); com o atalho (Chrome --kiosk-printing) sai direto na padrão.
   Só pega pedido da fila quando consegue imprimir (sem impressora conectada, os pedidos esperam na fila).
   NADA SE PERDE NEM SAI DUAS VEZES (13/12/2026): saiu no papel mas a internet caiu antes de avisar = guarda (K_FEITOS) e avisa
   depois, sem imprimir de novo; parou no meio (K_EM) = sai com "2a VIA" escrito. No app do computador (1.1.0), com a impressora
   desligada ou sem papel, nem pega o próximo: espera ela voltar.
   Mantém a tela acesa (Wake Lock) e faz um bip a cada pedido.
   ========================================================= */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const { esc, money } = Store;
  const codigo = (new URLSearchParams(location.search).get('c') || '').trim();
  const K_MODO = 'cc_estacao_modo_' + codigo, K_BT = 'cc_estacao_bt_' + codigo, K_ULT = 'cc_estacao_ult_' + codigo;
  const ler = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } };
  const rpc = async (fn, args) => { const { data, error } = await Api.client().rpc(fn, args); if (error) throw error; return data; };
  const dormir = ms => new Promise(r => setTimeout(r, ms));

  const K_FEITOS = 'cc_estacao_feitos_' + codigo, K_EM = 'cc_estacao_em_' + codigo, K_STATUS = 'cc_estacao_status_' + codigo;
  const noApp110 = !!(window.CardapioApp && CardapioApp.estado), escondida = noApp110 && new URLSearchParams(location.search).get('app') === '1';   /* janela escondida do app */
  const noCel = !!window.CardapioAndroid;                                      /* app do Android (js/app-android.js faz a ponte) */
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  let travada = '', conferiu = 0, vistoEm = 0;                                  /* impressora parada (desligada, sem papel...): motivo */
  let info = null, modo = escondida ? 'computador' : ler(K_MODO) || '', bt = null, ocupado = false, parado = false, ultimos = ler(K_ULT) || [];
  let fundoAtivo = false, filaN = 0, ultSt = { estado: 'carregando', t: '', p: '' };    /* segundo plano (ver abaixo) */

  /* ---------------- tela ---------------- */
  function status(estado, t, p) {
    ultSt = { estado, t, p: p || '' };
    $('#im-status').dataset.estado = estado;
    $('#im-st-t').textContent = t; $('#im-st-p').textContent = p || '';
    if (escondida) gravar(K_STATUS, { ...ultSt, fila: filaN, em: Date.now() });   /* a janela escondida conta à tela de frente como vai (espelhar) */
  }
  function fila(n) { filaN = n; const f = $('#im-fila'); f.hidden = !(n > 1); f.textContent = (n - 1) + ' na fila'; if (escondida) gravar(K_STATUS, { ...ultSt, fila: filaN, em: Date.now() }); }
  function telas() {
    $('#im-modo').hidden = !!modo;
    $('#im-bt').hidden = modo !== 'bluetooth';
    $('#im-pc').hidden = modo !== 'computador';
    $('#im-trocar').hidden = !modo;
    $('#im-ult').hidden = !ultimos.length;
    $('#im-lista').innerHTML = ultimos.map(u => `<li><b>${esc(u.t)}</b><small>${esc(u.h)}</small><span class="${u.ok ? 'ok' : 'erro'}">${u.ok ? '✓' : 'falhou'}</span></li>`).join('');
  }
  const pronto = () => modo === 'computador' || (modo === 'bluetooth' && bt && bt.ch);
  function pintarPronto() {
    if (!info) return;
    if (!info.premium) status('erro', 'PDV indisponível', 'O PDV é do plano Premium.');
    else if (!info.ativa) status('pausa', 'Impressora desligada no painel', 'Ligue no menu Impressoras para voltar a receber pedidos.');
    else if (!modo) status('pausa', 'Escolha como imprimir', '');
    else if (!pronto()) status('pausa', 'Impressora não conectada', 'Os pedidos ficam esperando na fila.');
    else status('ok', 'Pronta', 'Aguardando pedidos' + (modo === 'bluetooth' ? ' no Bluetooth' : noCel ? ' neste celular' : ''));
  }

  /* ---------------- cupom: linhas comuns aos dois jeitos ---------------- */
  /* 3 tipos de papel: CAIXA (impressora que recebe tudo: pedido inteiro com preços), PREPARO (impressora por
     categoria: só os itens dela, letra grande, sem preço) e CONTA da mesa (itens somados, 10%, total). */
  const din = v => money(v).replace(/\s/g, ' ');
  /* PEDIDO ONLINE (do cardápio; 2026-12_impressao_online.sql): a observação traz "Tel:", "Endereço:", "Pagamento:"... */
  function infoOnline(txt) {
    const o = { tel: '', end: '', ent: '', pag: '', obs: [] };
    String(txt || '').replace(/ \| /g, '\n').split('\n').map(x => x.trim()).filter(Boolean).forEach(l => {
      if (/^Tel:/i.test(l)) o.tel = l.replace(/^Tel:\s*/i, '');
      else if (/^Endere[cç]o:/i.test(l)) o.end = l.replace(/^Endere[cç]o:\s*/i, '');
      else if (/^Local\b[^:]*:/i.test(l)) { /* link do mapa: não vai no papel */ }
      else if (/^Entrega:/i.test(l)) o.ent = l.replace(/^Entrega:\s*/i, '');
      else if (/^Pagamento:/i.test(l)) o.pag = l.replace(/^Pagamento:\s*/i, '');
      else o.obs.push(l);
    });
    return o;
  }
  function linkEntrega(cod) {
    let u = new URL('entrega.html', location.href).href;
    if (location.protocol === 'https:') u = u.replace(/\/entrega\.html$/, '/entrega');   /* Cloudflare: sem o .html */
    return u + '#c=' + cod;
  }
  function qrCanvas(texto, px) {
    if (!window.QRNitido) return null;                                    /* sem a biblioteca: sai sem o QR */
    const n = QRNitido.lados(texto);                                      /* js/qr-nitido.js: cada quadradinho = pontos inteiros da impressora */
    return n ? QRNitido.canvas(texto, px / n, 0) : null;
  }
  /* imagem em preto e branco para a impressora térmica (GS v 0) */
  function qrRaster(cv) {
    const w = cv.width, h = cv.height, larg = Math.ceil(w / 8), px = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const out = [0x1d, 0x76, 0x30, 0x00, larg & 255, larg >> 8, h & 255, h >> 8];
    for (let y = 0; y < h; y++) for (let bx = 0; bx < larg; bx++) {
      let b = 0;
      for (let k = 0; k < 8; k++) { const x = bx * 8 + k; if (x < w) { const i = (y * w + x) * 4; if (px[i] + px[i + 1] + px[i + 2] < 384 && px[i + 3] > 127) b |= 0x80 >> k; } }
      out.push(b);
    }
    return out;
  }
  function linhasOnline(job, L, quando) {
    const p = job.online, inf = infoOnline(p.obs);
    const preparo = !!job.preparo, cancel = job.tipo === 'cancelado';
    const tipo = p.mesa ? 'MESA ' + p.mesa : p.tipo === 'Retirar no local' ? 'RETIRADA' : p.tipo === 'Entrega' ? 'ENTREGA' : String(p.tipo || '').toUpperCase();
    const hm = d => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (preparo) L.push({ c: 1, b: 1, t: String(job.impressora || info.nome).toUpperCase() });
    if (cancel) L.push({ c: 1, g: 1, t: 'CANCELADO' });
    L.push({ c: 1, b: 1, t: 'PEDIDO ONLINE' }, { c: 1, g: 1, t: 'Pedido ' + p.numero }, { c: 1, g: 1, t: tipo }, { c: 1, t: quando });
    if (p.previsao && !cancel) L.push({ c: 1, b: 1, t: 'Previsao: ' + hm(p.previsao) });
    L.push({ hr: 1 }, { b: 1, t: 'Cliente: ' + (p.cliente || '') });
    if (!preparo) {
      if (inf.tel) L.push({ t: 'Tel: ' + inf.tel });
      if (inf.end) L.push({ b: 1, t: 'Endereco: ' + inf.end });
    }
    L.push({ hr: 1 });
    const itens = Array.isArray(job.itens) ? job.itens : (p.itens || []);
    itens.forEach(i => {
      L.push({ b: 1, e: i.qtd + 'x ' + i.nome, d: cancel || preparo ? '' : din(i.preco * i.qtd) });
      (i.complementos || []).forEach(c => L.push({ t: '   + ' + (c.qtd > 1 ? c.qtd + 'x ' : '') + c.nome + (c.opcao ? ': ' + c.opcao.nome : '') }));
      if (i.obs) L.push({ b: 1, t: '   >> ' + i.obs });
    });
    L.push({ hr: 1 });
    if (!cancel && !preparo) {
      const ent = Number(p.taxa_entrega) || 0, sup = Number(p.taxa_suporte) || 0, tot = Number(p.total) || 0;
      if (ent > 0 || sup > 0 || inf.ent) L.push({ e: 'Subtotal', d: din(Number(p.valor_itens) - ent) });
      if (ent > 0) L.push({ e: 'Entrega', d: din(ent) }); else if (inf.ent) L.push({ e: 'Entrega', d: inf.ent });
      if (sup > 0) L.push({ e: 'Taxa de suporte', d: din(sup) });
      L.push({ b: 1, g: info.largura === 80 || din(tot).length <= 9 ? 1 : 0, e: 'TOTAL', d: din(tot) });
      if (inf.pag) {
        const m = inf.pag.match(/troco para R\$\s*([\d.,]+)/i), para = m ? Number(m[1].replace(/\./g, '').replace(',', '.')) || 0 : 0;
        L.push({ b: 1, t: 'Pagamento: ' + inf.pag.split(' · ')[0].trim() });
        if (para) { L.push({ e: 'Troco para', d: din(para) }); if (para - tot >= 0.005) L.push({ b: 1, e: 'LEVAR DE TROCO', d: din(para - tot) }); }
        else if (/sem troco/i.test(inf.pag)) L.push({ t: 'Sem troco' });
      }
    }
    if (cancel && p.motivo) L.push({ t: 'Motivo: ' + p.motivo });
    if (inf.obs.length) L.push({ b: 1, t: 'Obs: ' + inf.obs.join(' / ') });
    /* QR do ENTREGADOR (dono, 09/12/2026): o mesmo do papel do painel (entrega.html#c=código) */
    const cv = !preparo && !cancel && p.entrega_codigo ? qrCanvas(linkEntrega(p.entrega_codigo), info.largura === 58 ? 192 : 240) : null;
    if (cv) L.push({ hr: 1 }, { c: 1, b: 1, t: 'ENTREGADOR' }, { qr: cv }, { c: 1, t: 'Escaneie: endereco, mapa e marcar entregue' });
    if (!preparo) L.push({ c: 1, t: 'Obrigado pela preferencia!' });
    return L;
  }
  function linhas(job) {
    const p = job.pedido || {}, L = [];
    const agora = new Date(p.criado_em || job.criado_em || Date.now());
    const quando = agora.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    if (job.via2) L.push({ c: 1, g: 1, t: '2a VIA' }, { c: 1, t: 'Confira se ja saiu' }, { hr: 1 });
    L.push({ c: 1, b: 1, t: info.loja || '' });
    if (job.tipo === 'teste') {
      L.push({ c: 1, g: 1, t: 'TESTE' }, { c: 1, t: 'Impressora: ' + info.nome }, { c: 1, t: quando }, { c: 1, t: 'Tudo certo!' });
      return L;
    }
    if (job.online) return linhasOnline(job, L, new Date(job.online.criado_em || job.criado_em || Date.now()).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
    if (job.tipo === 'conta') {
      const c = job.dados || {};
      L.push({ c: 1, g: 1, t: 'CONTA' }, { c: 1, g: 1, t: 'MESA ' + (c.mesa || '') }, { c: 1, t: quando });
      if (c.cliente) L.push({ c: 1, t: 'Cliente: ' + c.cliente });
      if ((c.garcons || []).length) L.push({ c: 1, t: 'Garcom: ' + c.garcons.join(', ') });
      L.push({ hr: 1 });
      (c.itens || []).forEach(i => L.push({ e: i.qtd + 'x ' + i.nome, d: din(i.preco * i.qtd) }));
      L.push({ hr: 1 }, { e: 'Subtotal', d: din(c.subtotal) });
      if (Number(c.servico)) L.push({ e: '10% do garcom', d: din(c.servico) });
      L.push({ b: 1, g: info.largura === 80 || din(c.total).length <= 9 ? 1 : 0, e: 'TOTAL', d: din(c.total) });   /* 58 mm: letra grande só até R$ 999,99 */
      if (c.pagamento) L.push({ t: 'Pagamento: ' + c.pagamento });
      if ((c.numeros || []).length) L.push({ t: 'Pedidos: ' + c.numeros.join(', ') });
      L.push({ hr: 1 }, { c: 1, t: 'Obrigado pela preferencia!' }, { c: 1, t: 'Nao e documento fiscal' });
      return L;
    }
    const preparo = job.preparo != null ? !!job.preparo : Array.isArray(job.itens);   /* impressora por categoria */
    const ad = job.dados && job.dados.adicional ? job.dados : null;  /* itens a mais no mesmo pedido: só eles */
    const itens = Array.isArray(job.itens) ? job.itens : (p.itens || []);
    if (preparo) L.push({ c: 1, b: 1, t: String(job.impressora || info.nome).toUpperCase() });
    if (job.tipo === 'cancelado') L.push({ c: 1, g: 1, t: 'CANCELADO' });
    if (ad) L.push({ c: 1, g: 1, t: '+ ADICIONAL' });
    L.push({ c: 1, g: 1, t: 'MESA ' + (p.mesa || '') }, { c: 1, b: 1, t: 'Pedido ' + p.numero });
    const quem = ad ? ad.garcom : p.garcom;
    L.push({ t: (ad ? new Date(ad.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : quando) + (quem ? '  Garcom: ' + quem : '') });
    if (p.cliente) L.push({ t: 'Cliente: ' + p.cliente });
    L.push({ hr: 1 });
    itens.forEach(i => {
      L.push({ b: 1, e: i.qtd + 'x ' + i.nome, d: job.tipo === 'cancelado' || preparo ? '' : din(i.preco * i.qtd) });
      (i.complementos || []).forEach(c => L.push({ t: '   + ' + (c.qtd > 1 ? c.qtd + 'x ' : '') + c.nome + (c.opcao ? ': ' + c.opcao.nome : '') }));
      if (i.obs) L.push({ b: 1, t: '   >> ' + i.obs });
    });
    L.push({ hr: 1 });
    if (job.tipo !== 'cancelado' && !preparo) {
      if (ad) L.push({ b: 1, e: 'ADICIONAL', d: din(ad.valor) }, { e: 'Total do pedido', d: din(p.valor) });
      else L.push({ b: 1, e: 'TOTAL', d: din(p.valor) });
      if (p.pagamento) L.push({ t: 'Pagamento: ' + p.pagamento });
    }
    const obs = ad ? ad.obs : p.obs;
    if (obs) L.push({ b: 1, t: 'Obs: ' + obs });
    if (!preparo) L.push({ c: 1, t: info.nome });
    return L;
  }

  /* ---------------- BLUETOOTH (ESC/POS) ---------------- */
  const SERVICOS = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '0000ff00-0000-1000-8000-00805f9b34fb',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb', '0000ae00-0000-1000-8000-00805f9b34fb', '0000ff12-0000-1000-8000-00805f9b34fb'];
  const temBt = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
  async function ligarDispositivo(dev) {
    const srv = await dev.gatt.connect();
    let ch = null;
    for (const s of await srv.getPrimaryServices()) {
      for (const c of await s.getCharacteristics()) { if (c.properties.writeWithoutResponse || c.properties.write) { ch = c; break; } }
      if (ch) break;
    }
    if (!ch) throw new Error('Essa impressora não aceitou a conexão. Confira se ela é de cupom (térmica) com Bluetooth.');
    bt = { dev, ch, nome: dev.name || 'Impressora' };
    gravar(K_BT, { id: dev.id, nome: bt.nome });
    rpc('pdv_estacao', { p_codigo: codigo, p_modo: 'bluetooth' }).catch(() => {});       /* o painel mostra "Conectada · Bluetooth" */
    if (!dev._ouvindo) {
      dev._ouvindo = true;
      dev.addEventListener('gattserverdisconnected', () => { if (bt && bt.dev === dev) bt.ch = null; pintarBt(); pintarPronto(); reconectar(dev); });
    }
    pintarBt(); pintarPronto();
  }
  /* caiu a ligação: tenta de novo PARA SEMPRE (16/12/2026: antes desistia depois de 5 min e a impressora ficava "desconectada"
     até alguém tocar em conectar). Espera cresce até 30 s; para só se a pessoa escolheu outra impressora. Cada tentativa tem
     limite de 15 s (no Windows a conexão às vezes fica pendurada sem responder). */
  let religando = null;
  const comPrazo = (p, ms) => Promise.race([p, dormir(ms).then(() => { throw new Error('demorou'); })]);
  async function reconectar(dev, ja) {
    if (religando === dev) return;
    religando = dev;
    try {
      for (let i = 0; !(bt && bt.ch) && (!bt || bt.dev === dev); i++) {
        if (!(ja && i === 0)) await dormir(Math.min(30000, 3000 + i * 2000));
        if ((bt && bt.ch) || (bt && bt.dev !== dev)) break;
        try { await comPrazo(ligarDispositivo(dev), 15000); break; } catch (e) { try { dev.gatt.disconnect(); } catch (x) { /* */ } }
      }
    } finally { if (religando === dev) religando = null; }
  }
  /* voltou para a tela ou a internet voltou: tenta na hora, sem esperar a próxima volta */
  ['visibilitychange', 'online', 'focus'].forEach(ev => (ev === 'visibilitychange' ? document : window).addEventListener(ev, () => {
    if (document.visibilityState === 'visible' && bt && bt.dev && !bt.ch && religando !== bt.dev) reconectar(bt.dev, true);
  }));
  async function lembrarBt() {
    const s = ler(K_BT);
    if (!s || !temBt() || !navigator.bluetooth.getDevices) return;
    try {
      const d = (await navigator.bluetooth.getDevices()).find(x => x.id === s.id);
      if (d) {
        $('#im-bt-info').textContent = 'Reconectando em ' + (s.nome || 'impressora') + '…';
        try { await comPrazo(ligarDispositivo(d), 15000); }
        catch (e) { bt = { dev: d, ch: null, nome: s.nome || 'Impressora' }; pintarBt(); reconectar(d); }   /* desligada ao abrir: fica tentando */
      }
    } catch (e) { pintarBt(); }
  }
  /* BLUETOOTH NO PROGRAMA DO COMPUTADOR (17/12/2026, dono: "não deveria aparecer a lista para eu conectar?"): o Electron não tem o
     Bluetooth do Chrome, mas o app 1.2.0 fala com a impressora pareada (nome bt:...). Lista as pareadas; tocou = modo Computador com ela */
  const btNoApp = () => !!window.CardapioApp && (!noCel || typeof CardapioApp.btProcurar === 'function') && !temBt();      /* Android 1.2.0+ também procura e pareia aqui */
  let btLista = null;
  async function listarBtApp() {
    const box = $('#im-bt-app'); if (!box || modo !== 'bluetooth') { btLista = null; return; }
    let l = [], velho = false;
    try { l = ((await CardapioApp.impressoras()) || []).filter(x => /^bt:/.test(x.nome)); } catch (e) { /* */ }
    if (!l.length) { try { const i = await CardapioApp.info(); velho = !i || !/^(1\.([2-9]|\d\d)|[2-9])\./.test(i.versao || ''); } catch (e) { velho = true; } }
    if (modo !== 'bluetooth' || btBusca) return;
    const busca = typeof CardapioApp.btProcurar === 'function';                     /* app 1.2.2+: procura e pareia aqui dentro */
    $('#im-bt-info').textContent = l.length ? 'Toque na impressora.' : velho ? 'Feche e abra o programa para ele se atualizar.' : busca ? 'Ligue a impressora e toque em procurar.' : 'Nenhuma impressora pareada.';
    box.innerHTML = l.map(x => `<button type="button" class="im-btn ghost" data-bt="${esc(x.nome)}">${esc(x.rotulo)}</button>`).join('')
      + (busca ? `<button type="button" class="im-btn${l.length ? ' ghost' : ''}" data-acao="procurar">${l.length ? 'Procurar outra' : 'Procurar impressora'}</button>`
        : l.length || velho ? '' : `<p class="im-nota">Ligue a impressora e pareie no Bluetooth ${/Windows/i.test(navigator.userAgent) ? 'do Windows (Configurações › Bluetooth)' : 'do computador'}. Ela aparece aqui sozinha.</p>`);
    box.querySelectorAll('[data-bt]').forEach(b => b.addEventListener('click', () => usarBt(b.dataset.bt, b.textContent)));
    const pr = box.querySelector('[data-acao="procurar"]'); if (pr) pr.addEventListener('click', procurarBt);
    clearTimeout(btLista); btLista = setTimeout(listarBtApp, 5000);                  /* pareou agora: entra sozinha */
  }
  function usarBt(nome, rotulo) {
    const sel = $('#im-pc-imp');
    gravar(K_APPIMP, nome);
    if (sel) { if (![...sel.options].some(o => o.value === nome)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(nome)}">${esc(rotulo)}</option>`); sel.value = nome; }
    const pc = document.querySelector('[data-modo="computador"]'); if (pc) pc.click();
  }
  /* PROCURAR E PAREAR AQUI DENTRO (17/12/2026, dono: "quero que apareça a lista dos dispositivos e ao clicar ela conecta e já fica
     pareada no computador, dentro do meu sistema"). O app procura, pareia (senha de fábrica sozinho) e a impressora entra na lista */
  let btBusca = null;
  async function procurarBt() {
    btBusca = { indo: 1 }; pintarBusca();
    const r = await CardapioApp.btProcurar().catch(() => null);
    btBusca = { lista: (r && r.aparelhos) || [], erro: (r && r.erro) || (r ? '' : 'Não deu para procurar agora.') };
    pintarBusca();
  }
  function pintarBusca() {
    const box = $('#im-bt-app'), info = $('#im-bt-info'); if (!box || !btBusca) return;
    if (btBusca.indo || btBusca.pareando) {
      info.textContent = btBusca.indo ? 'Procurando… deixe a impressora ligada e perto.' : `Conectando a ${btBusca.pareando}…`;
      box.innerHTML = ''; return;
    }
    const l = btBusca.lista;
    info.textContent = btBusca.erro || (l.length ? (l.some(x => x.impressora) ? 'Toque na impressora.' : 'Toque no nome da impressora.') : 'Nada por perto. Ligue a impressora e procure de novo.');
    box.innerHTML = l.map(x => `<button type="button" class="im-btn ghost${x.impressora ? '' : ' im-outro'}" data-mac="${esc(x.mac)}">${esc(x.nome)}</button>`).join('')
      + `<button type="button" class="im-btn${l.length ? ' ghost' : ''}" data-acao="denovo">Procurar de novo</button><button type="button" class="im-volta" data-acao="voltar">Voltar</button>`;
    box.querySelectorAll('[data-mac]').forEach(b => b.addEventListener('click', async () => {
      const nome = b.textContent, lista = btBusca.lista;
      btBusca = { pareando: nome }; pintarBusca();
      const r = await CardapioApp.btParear(b.dataset.mac).catch(() => null);
      if (!r || !r.ok) { btBusca = { lista, erro: (r && r.erro) || 'Não conectou. Tente de novo.' }; pintarBusca(); return; }
      const imps = r.impressoras || [], esta = imps.find(x => x.rotulo === nome) || (imps.length === 1 ? imps[0] : null);
      btBusca = null;
      if (esta) usarBt(esta.nome, esta.rotulo); else listarBtApp();
    }));
    box.querySelector('[data-acao="denovo"]').addEventListener('click', procurarBt);
    box.querySelector('[data-acao="voltar"]').addEventListener('click', () => { btBusca = null; listarBtApp(); });
  }
  function pintarBt() {
    if (btNoApp()) { $('#im-bt-sem').hidden = true; $('#im-bt-con').hidden = true; $('#im-bt-teste').hidden = true; $('#im-bt-app').hidden = false; listarBtApp(); return; }
    if (!temBt()) { $('#im-bt-sem').hidden = false; $('#im-bt-con').hidden = true; return; }
    const s = ler(K_BT);
    $('#im-bt-info').textContent = bt && bt.ch ? `Conectada: ${bt.nome}` : s ? `Desconectada (${s.nome}). Ligue a impressora e toque em conectar.` : 'Ligue a impressora e toque em conectar.';
    $('#im-bt-con').textContent = bt && bt.ch ? 'Trocar impressora' : 'Conectar impressora';
    $('#im-bt-teste').hidden = !(bt && bt.ch);
  }
  $('#im-bt-con').addEventListener('click', async () => {
    try {
      const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICOS });
      $('#im-bt-info').textContent = 'Conectando…';
      await ligarDispositivo(dev);
      ciclo();
    } catch (e) { if (e && e.name !== 'NotFoundError') $('#im-bt-info').textContent = e.message || 'Não conectou. Tente de novo.'; else pintarBt(); }
  });
  const TROCA = { '½': '1/2', '⅓': '1/3', '¼': '1/4', '×': 'x', '–': '-', '—': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '•': '-', 'º': 'o', 'ª': 'a' };
  const ascii = t => String(t || '').replace(/[½⅓¼×–—“”‘’•ºª]/g, c => TROCA[c]).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?');
  function escpos(L) {
    const cols = info.largura === 58 ? 32 : 48, out = [];
    const put = (...b) => out.push(...b);
    const txt = t => { for (const ch of ascii(t)) out.push(ch.charCodeAt(0)); };
    const quebra = (t, w) => { const r = []; let s = ascii(t); while (s.length > w) { let k = s.lastIndexOf(' ', w); if (k < w * .5) k = w; r.push(s.slice(0, k)); s = s.slice(k).trimStart(); } r.push(s); return r; };
    put(0x1b, 0x40, 0x1b, 0x74, 0x00);                                       /* começa do zero; tabela de letras padrão */
    L.forEach(l => {
      put(0x1b, 0x61, l.c ? 1 : 0, 0x1b, 0x45, 1, 0x1b, 0x47, 1, 0x1d, 0x21, l.g ? 0x11 : 0x00);   /* tudo em negrito e passada dupla: mais escuro no papel (teste "D" aprovado, 14/12/2026) */
      if (l.hr) { txt('-'.repeat(cols)); put(0x0a); return; }
      if (l.qr) { put(0x1b, 0x61, 1); qrRaster(l.qr).forEach(b => out.push(b)); put(0x0a); return; }
      const w = l.g ? Math.floor(cols / 2) : cols;
      if (l.e != null) {
        const d = ascii(l.d || ''), larg = w - d.length - 1, partes = quebra(l.e, Math.max(8, larg));
        partes.forEach((p, i) => { txt(i === 0 ? p + ' '.repeat(Math.max(1, w - p.length - d.length)) + d : p); put(0x0a); });
        return;
      }
      quebra(l.t, w).forEach(p => { txt(p); put(0x0a); });
    });
    put(0x1b, 0x45, 0, 0x1b, 0x47, 0, 0x1d, 0x21, 0, 0x1b, 0x61, 0, 0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0x00);   /* avança e corta (se tiver guilhotina) */
    return new Uint8Array(out);
  }
  async function imprimirBt(L) {
    const dados = escpos(L), ch = bt.ch, semResp = ch.properties.writeWithoutResponse;
    for (let i = 0; i < dados.length; i += 100) {
      const parte = dados.slice(i, i + 100);
      if (semResp && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(parte); else await (ch.writeValueWithResponse ? ch.writeValueWithResponse(parte) : ch.writeValue(parte));
      await dormir(semResp ? 25 : 5);
    }
  }

  /* ---------------- COMPUTADOR (impressão do navegador) ---------------- */
  function cupomHtml(L) {
    return L.map(l => l.hr ? '<hr>' : l.qr ? `<p class="c"><img src="${l.qr.toDataURL('image/png')}" alt="" style="width:${l.qr.width / 8}mm;height:${l.qr.width / 8}mm;image-rendering:pixelated"></p>` : `<p class="${[l.c ? 'c' : '', l.b ? 'b' : '', l.g ? 'g' : '', l.e != null ? 'v' : ''].join(' ')}">${l.e != null ? `<span>${esc(l.e)}</span><span>${esc(l.d || '')}</span>` : esc(l.t)}</p>`).join('');
  }
  /* APP do Windows (_nao-publicar/app-windows): o cupom vai inteiro para o app e sai direto, na impressora escolhida */
  const K_APPIMP = 'cc_estacao_appimp_' + codigo;
  const cupomDoc = L => `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${info.largura}mm auto;margin:2mm}
    body{margin:0;width:${info.largura - 4}mm;font:700 12px/1.3 ${noCel ? 'monospace' : '"Courier New",ui-monospace,monospace'};color:#000}p{margin:0;white-space:pre-wrap;word-break:break-word}
    .v{display:flex;justify-content:space-between}.v span+span{margin-left:6px;white-space:nowrap}.c{text-align:center}.b{font-weight:700}.g{font-size:18px;font-weight:700;margin:2px 0}
    hr{border:0;border-top:1px dashed #000;margin:4px 0}</style></head><body>${cupomHtml(L)}</body></html>`;
  async function imprimirPc(L) {
    if (window.CardapioApp) {
      const r = await CardapioApp.imprimir(cupomDoc(L), { impressora: ler(K_APPIMP) || '' });
      if (!r || !r.ok) throw Object.assign(new Error((r && r.erro) || 'Não imprimiu.'), { motivo: (r && r.motivo) || '', duvida: !!(r && r.duvida) });
      return;
    }
    $('#im-pagina').textContent = `@page { size: ${info.largura}mm auto; margin: 2mm; } .cupom { width: ${info.largura - 4}mm; }`;
    $('#cupom').innerHTML = cupomHtml(L);
    await dormir(60);
    window.print();                                                        /* com --kiosk-printing: sai direto na impressora padrão */
    await dormir(300);
  }
  /* instalador (js/atalho-windows.js, 09/12/2026): ícone na Área de Trabalho + abre sozinho ao ligar o computador */
  $('#im-pc-atalho').addEventListener('click', () => {
    const nome = 'Impressora ' + ascii(info ? info.nome : '');
    if (window.AtalhoWindows && AtalhoWindows.baixar({ nome, url: location.href, perfil: nome.replace(/[^\w -]/g, ''), app: true })) return;
    alert('O instalador é só para Windows. Em outro sistema, abra o Chrome com o comando em "Outro sistema".');
  });

  /* ---------------- ciclo ---------------- */
  function bip() {
    if (escondida) return;                                               /* o painel já toca */
    try {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      const ctx = bip.ctx || (bip.ctx = new A()), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .15);
    } catch (e) { /* sem som */ }
  }
  function anotar(job, ok) {
    const p = job.pedido, o = job.online;
    if (o) { ultimos.unshift({ t: `${job.tipo === 'cancelado' ? 'Cancelado · ' : ''}Online · #${o.numero}${o.mesa ? ' · Mesa ' + o.mesa : ''}`, h: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), ok }); ultimos = ultimos.slice(0, 10); gravar(K_ULT, ultimos); telas(); return; }
    ultimos.unshift({ t: job.tipo === 'teste' ? 'Teste' : job.tipo === 'conta' ? `Conta · Mesa ${(job.dados || {}).mesa || ''}` : `${job.tipo === 'cancelado' ? 'Cancelado · ' : job.dados && job.dados.adicional ? 'Adicional · ' : ''}Mesa ${p ? p.mesa : ''} · #${p ? p.numero : ''}`, h: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), ok });
    ultimos = ultimos.slice(0, 10); gravar(K_ULT, ultimos); telas();
  }
  async function imprimir(job) {
    const L = linhas(job);
    if (modo === 'bluetooth') await imprimirBt(L); else await imprimirPc(L);
  }
  /* avisa o banco que saiu: insiste, porque sem esse aviso o pedido volta para a fila em 90 s */
  async function avisarFeito(id, ok) {
    if (ok) gravar(K_FEITOS, [...(ler(K_FEITOS) || []), id].slice(-50));
    for (let i = 1; i <= (ok ? 4 : 1); i++) {
      try { await rpc('pdv_estacao_feito', { p_codigo: codigo, p_job: id, p_ok: ok }); return; } catch (e) { if (ok && i < 4) await dormir(1500 * i); }
    }
  }
  /* app: a impressora parou? pergunta de novo a cada 10 s e só volta a pegar pedidos quando ela estiver pronta */
  async function aindaTravada() {
    if (!travada) return false;
    if (Date.now() - vistoEm > 15000) { vistoEm = Date.now(); rpc('pdv_estacao', { p_codigo: codigo, p_modo: modo }).catch(() => {}); }      /* o painel continua vendo este aparelho */
    if (Date.now() - conferiu < 10000) return true;
    conferiu = Date.now();
    const r = await CardapioApp.estado([ler(K_APPIMP) || '']).catch(() => null), e = r && r[0] ? r[0].estado : 'ok';
    if (['desligada', 'papel', 'tampa', 'sumiu'].includes(e)) return true;
    travada = ''; pintarPronto(); return false;
  }
  async function ciclo() {
    if (fundoAtivo || ocupado || parado) return;
    if (escondida && noCel && !ler(K_APPIMP)) { parado = true; soltar(); return; }      /* celular escondido sem impressora escolhida = janela do Android pulando na tela (15/12/2026, dono: "celular de garçom não pode ficar mostrando isso"): sai e não volta */                        /* quem imprime é a janela escondida (segundo plano): esta tela só espelha */
    ocupado = true;
    try {
      if (await aindaTravada()) return;
      while (!parado && info && info.ativa && info.premium && pronto()) {
        const r = await rpc('pdv_estacao_proximo', { p_codigo: codigo });
        if (!r || !r.job) { fila(0); pintarPronto(); break; }
        fila(r.fila || 1);
        const job = r.job, p = job.pedido, o = job.online;
        if ((ler(K_FEITOS) || []).includes(job.id)) { await rpc('pdv_estacao_feito', { p_codigo: codigo, p_job: job.id, p_ok: true }); continue; }      /* já saiu: só faltava avisar */
        const em = ler(K_EM) || {}; job.via2 = em.id === job.id;
        if (o) status('imprimindo', `Imprimindo · Pedido online ${o.numero}`, o.cliente || '');
        else status('imprimindo', job.tipo === 'teste' ? 'Imprimindo teste…' : `Imprimindo · Mesa ${p ? p.mesa : (job.dados || {}).mesa || ''}`, p ? `Pedido ${p.numero}${p.garcom ? ' · ' + p.garcom : ''}` : job.tipo === 'conta' ? 'Conta da mesa' : '');
        let ok = true;
        try { bip(); gravar(K_EM, { id: job.id, n: em.id === job.id ? em.n || 0 : 0 }); await imprimir(job); gravar(K_EM, {}); }
        catch (e) {
          ok = false;
          if (e && e.duvida) {                                              /* pode ter saído: mais uma vez, escrito "2a VIA"; depois disso não insiste */
            const n = ((ler(K_EM) || {}).n || 0) + 1; gravar(K_EM, { id: job.id, n }); if (n >= 2) { ok = true; gravar(K_EM, {}); }
          } else gravar(K_EM, {});
          if (e && e.motivo && noApp110 && modo === 'computador' && !e.duvida) { travada = e.motivo; conferiu = Date.now(); }
          status('erro', 'Não imprimiu', (e && e.message) || 'Confira a impressora.'); if (bt && modo === 'bluetooth') bt.ch = null;
        }
        if (ok && o && o.id && job.tipo === 'pedido') gravar('cc_estacao_online_' + codigo, [...(ler('cc_estacao_online_' + codigo) || []), o.id].slice(-100));      /* o painel lê se precisar assumir (js/impressora-facil.js) */
        await avisarFeito(job.id, ok);
        anotar(job, ok);
        if (!ok) { await dormir(4000); break; }
      }
    } catch (e) {
      if (/apagada|desconectada/i.test((e && e.message) || '')) { parado = true; soltar(); status('erro', 'Link desativado', e.message); }
      else status('erro', 'Sem internet', 'Tentando de novo…');
    } finally { ocupado = false; }
  }
  /* imprime teste local (sem passar pela fila) */
  /* 17/12/2026 (dono: "o botão deve ter uma reação de clique"): o botão mostra que foi apertado e o que aconteceu */
  const testeLocal = async ev => {
    const b = ev && ev.currentTarget, txt = b ? b.textContent : '';
    if (b) { if (b.disabled) return; b.disabled = true; b.textContent = 'Imprimindo…'; }
    let ok = false;
    try { await imprimir({ tipo: 'teste', criado_em: new Date().toISOString() }); anotar({ tipo: 'teste' }, true); ok = true; } catch (e) { status('erro', 'Não imprimiu', e.message || ''); }
    if (b) { b.textContent = ok ? 'Enviado' : 'Não saiu'; setTimeout(() => { b.textContent = txt; b.disabled = false; }, 1600); }
  };
  $('#im-bt-teste').addEventListener('click', testeLocal);
  $('#im-pc-teste').addEventListener('click', testeLocal);
  /* computador: dentro do app = escolher a impressora; no navegador = instalar o app / abrir no app */
  (async () => {
    const noApp = !!window.CardapioApp;
    $('#im-pc-app').hidden = !noApp; $('#im-pc-nav').hidden = noApp;
    /* navegador (15/12/2026, dono: "só perguntar se ainda não estiver instalado"): 1 botão "Abrir no app"; abriu = lembra e diz que pode
       fechar a aba; não abriu = o botão cheio vira o "Instalar". Celular/Chromebook (sem app para computador): só o jeito do navegador */
    const A = window.AtalhoWindows, ab = $('#im-pc-abrir'), ins = $('#im-pc-instalar'), volta = $('#im-pc-volta');
    if (A) { ins.href = A.APP_AQUI; ins.textContent = `Instalar o app (${A.SISTEMA})`; }
    if (!A || !A.temAqui) { $('.im-app').hidden = true; $('#im-pc-frase').textContent = 'O navegador pergunta a cada pedido.'; }
    else if (A.temApp()) $('#im-pc-frase').textContent = 'Este computador tem o app: abra nele e cada pedido sai sozinho.';
    ab.addEventListener('click', async () => {
      if (!A) return;
      ab.disabled = true; ab.textContent = 'Abrindo…'; volta.hidden = true;
      const foi = await A.abrirNoApp(location.href);
      ab.disabled = false; ab.textContent = 'Abrir no app';
      volta.hidden = false;
      volta.textContent = foi ? 'Abriu no app. Pode fechar esta aba.' : 'O app não abriu neste computador. Instale e toque em "Abrir no app" de novo.';
      if (!foi) { ins.className = 'im-btn'; ab.className = 'im-btn ghost'; }
    });
    if (!noApp || !codigo) return;                                        /* sem código não há o que imprimir: não pede o Bluetooth à toa (14/12/2026) */
    const sel = $('#im-pc-imp'), nada = $('#im-pc-nada');
    /* celular sem nenhuma impressora (15/12/2026, dono: "liguei no cabo e só aparece a janela de impressão"): avisa e procura de novo
       sozinho a cada 5 s, para ela entrar na lista assim que o celular enxergar o cabo (OTG) ou o Bluetooth */
    const listar = async (de_novo) => {
      try {
        const l = de_novo && CardapioApp.procurar ? ((await CardapioApp.procurar(false, false)) || {}).impressoras || [] : await CardapioApp.impressoras();   /* de novo: sem pedir o Bluetooth outra vez */
        let atual = sel.value || ler(K_APPIMP) || '', pad = l.find(x => x.padrao);
        /* 17/12/2026 (dono: "é a mesma impressora"): no computador, "Padrão do computador" repetia a impressora da lista; some quando
           há impressora, a não ser que já estivesse escolhida. Nada escolhido ainda = grava a padrão (é para onde já ia) */
        let comPadrao = noCel || !l.length;
        if (!comPadrao && ler(K_APPIMP) == null && !sel.value) { if (pad) { gravar(K_APPIMP, pad.nome); atual = pad.nome; } else comPadrao = true; }
        else if (!comPadrao && !atual) comPadrao = true;
        sel.innerHTML = (comPadrao ? `<option value="">${noCel ? 'Janela do Android' : 'Padrão do computador'}${pad ? ' (' + esc(pad.rotulo) + ')' : ''}</option>` : '') + l.map(x => `<option value="${esc(x.nome)}"${x.nome === atual ? ' selected' : ''}>${esc(x.rotulo)}</option>`).join('');
        if (nada) nada.hidden = !(noCel && !l.length);
        if (noCel && !l.length) setTimeout(() => listar(1), 5000);
      } catch (e) { /* */ }
    };
    await listar();
    sel.addEventListener('change', async () => { gravar(K_APPIMP, sel.value); if (noCel && !sel.value) await desligarFundo(); else await ligarFundo(); });
  })();

  /* SEGUNDO PLANO (15/12/2026, dono: "se a pessoa sai da página a impressora para; quero que rode em segundo plano").
     Só no app + computador: quem imprime passa a ser uma janela ESCONDIDA do app (a mesma estação do PDV, ligada pelo próprio
     código). Esta tela de frente deixa de pegar pedidos (fundoAtivo) e só ESPELHA o que a escondida grava (K_STATUS, K_ULT),
     então a pessoa pode ir ao painel que os pedidos continuam saindo. Bluetooth não vai para segundo plano (a conexão é da página). */
  const K_QUEBRADO = 'cc_estacao_fundo_ruim', quebrado = () => Date.now() - (Number(ler(K_QUEBRADO)) || 0) < 6 * 3600000;
  const podeFundo = () => !escondida && !quebrado() && !!window.CardapioApp && typeof CardapioApp.estacoes === 'function' && modo === 'computador' && UUID.test(codigo) && (!noCel || !!ler(K_APPIMP));   /* celular: só com impressora escolhida (sem ela seria a janela do Android escondida) */
  function espelhar() {
    if (!fundoAtivo) return;
    ultimos = ler(K_ULT) || []; telas();
    const s = ler(K_STATUS);
    if (s && s.estado && Date.now() - (s.em || 0) < 120000) {
      status(s.estado, s.t, s.p); fila(s.fila || 0);
      /* 15/12/2026: a escondida não alcança o banco (app 1.1.2: identificação com acento, o banco recusa) e ficava em "Sem internet"
         sem imprimir. Passou de 30 s assim e esta tela alcança o banco = esta tela volta a imprimir (e não tenta de novo por 6 h) */
      if (s.estado === 'erro' && s.t === 'Sem internet') { if (!fundoRuim) fundoRuim = Date.now(); else if (Date.now() - fundoRuim > 30000) voltarParaFrente(); }
      else fundoRuim = 0;
    }
    else status('ok', 'Pronta', 'Imprimindo em segundo plano');
    const n = $('#im-pc-fundo'); if (n) n.hidden = false;
  }
  let fundoRuim = 0;
  async function voltarParaFrente() {
    if (!fundoAtivo) return;
    try { await rpc('pdv_estacao', { p_codigo: codigo, p_modo: modo }); } catch (e) { return; }      /* aqui também não alcança: é a internet mesmo */
    gravar(K_QUEBRADO, Date.now()); fundoRuim = 0; await desligarFundo(); pintarPronto(); ciclo();
  }
  async function ligarFundo() {
    if (fundoAtivo || !podeFundo() || !info || !info.ativa || !info.premium) return;
    try {
      const e = await CardapioApp.estacoes(codigo);
      await CardapioApp.estacoes(codigo, { codigos: [codigo], auto: !!(e && e.auto) });
      fundoAtivo = true; espelhar();
    } catch (er) { /* não deu: esta tela segue imprimindo, como antes */ }
  }
  async function desligarFundo() {
    const estava = fundoAtivo; fundoAtivo = false;
    const n = $('#im-pc-fundo'); if (n) n.hidden = true;
    if (estava && window.CardapioApp && CardapioApp.estacoes) { try { const e = await CardapioApp.estacoes(codigo); await CardapioApp.estacoes(codigo, { codigos: [], auto: !!(e && e.auto) }); } catch (er) { /* */ } }
  }
  window.addEventListener('storage', ev => { if (fundoAtivo && (ev.key === K_STATUS || ev.key === K_ULT)) espelhar(); });

  /* VOLTAR AO PAINEL (15/12/2026). Antes de sair, garante o segundo plano; só avisa se nem isso der (ex.: Bluetooth). */
  function soltar() { if (escondida && window.CardapioApp && CardapioApp.estacoes) Promise.resolve(CardapioApp.estacoes(codigo, { codigos: [], auto: false })).catch(() => {}); }
  (() => {
    const v = $('#im-voltar'); if (!v || escondida || !window.CardapioApp) return;
    v.hidden = false;
    v.addEventListener('click', async ev => {
      ev.preventDefault();
      if (!fundoAtivo) await ligarFundo();
      if (!fundoAtivo && pronto() && info && info.ativa && !confirm('Saindo desta tela, este aparelho para de imprimir os pedidos desta impressora. Sair mesmo assim?')) return;
      location.href = 'admin.html';
    });
  })();

  /* ---------------- modo ---------------- */
  if (btNoApp()) { const sm = document.querySelector('[data-modo="bluetooth"] small'); if (sm) sm.textContent = 'Impressora pareada neste computador'; }
  document.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', async () => {
    modo = b.dataset.modo; gravar(K_MODO, modo); telas(); pintarBt(); pintarPronto();
    if (pronto()) rpc('pdv_estacao', { p_codigo: codigo, p_modo: modo }).catch(() => {});
    if (modo === 'computador') await ligarFundo(); else await desligarFundo();
    ciclo();
  }));
  $('#im-trocar').addEventListener('click', async () => { await desligarFundo(); modo = ''; gravar(K_MODO, ''); telas(); pintarPronto(); });

  /* tela acesa */
  let trava = null;
  async function acesa() { try { if ('wakeLock' in navigator && !trava && document.visibilityState === 'visible') { trava = await navigator.wakeLock.request('screen'); trava.addEventListener('release', () => { trava = null; }); } } catch (e) { /* sem permissão */ } }
  document.addEventListener('visibilitychange', acesa);

  async function iniciar() {
    if (!codigo) { status('erro', 'Link incompleto', 'Abra o link do painel › Impressoras › Conectar.'); return; }
    try { info = await rpc('pdv_estacao', { p_codigo: codigo, p_modo: modo === 'computador' ? modo : '' }); }
    catch (e) {
      const m = (e && e.message) || '';
      if (/apagada|desconectada/i.test(m)) { soltar(); status('erro', 'Link desativado', m); }
      else if (/function|schema/i.test(m)) status('erro', 'PDV não ativado', 'Falta atualizar o banco da loja.');
      else { status('erro', 'Sem internet', 'Tentando de novo…'); setTimeout(iniciar, 5000); }
      return;
    }
    document.title = info.nome + ' · Impressora';
    $('#im-nome').textContent = info.nome; $('#im-loja').textContent = info.loja || ''; $('#im-papel').textContent = info.largura + ' mm';
    $('#im-pc-cmd').textContent = `chrome --kiosk-printing --app="${location.href}"`;
    telas(); pintarBt(); pintarPronto(); acesa();
    if (modo === 'bluetooth') await lembrarBt();
    await ligarFundo();                                                   /* computador no app: passa a imprimir em segundo plano */
    ciclo();
    setInterval(ciclo, 3000);
    setInterval(async () => {                                              /* o painel liga/desliga a impressora: confere a cada 30 s */
      try { const n = await rpc('pdv_estacao', { p_codigo: codigo, p_modo: pronto() ? modo : '' }); const mudou = n.ativa !== info.ativa; info = n; if (mudou) pintarPronto(); }
      catch (e) { if (/apagada|desconectada/i.test((e && e.message) || '')) { parado = true; soltar(); status('erro', 'Link desativado', e.message); } }
    }, 30000);
  }
  window.addEventListener('cc-tique', () => { if (info) ciclo(); });       /* app do Android com a tela apagada: o app cutuca (os relógios da página atrasam) */
  /* atualização sozinha (js/site-novo.js): só sem nada imprimindo nem na fila. Bluetooth pelo navegador: religar pede um toque da pessoa, então não */
  (window.CC_LIVRE = window.CC_LIVRE || []).push(() => !ocupado && $('#im-fila').hidden && modo !== 'bluetooth');
  iniciar();
})();
