/* =========================================================
   app-android.js — site dentro do APP do Android (_nao-publicar/app-android, 10/12/2026)
   Só faz algo quando a página está no app (window.CardapioAndroid, ponte do app). Fora dele, nada.
   - <html class="app-android"> (CSS pode esconder o que não serve no app)
   - Imprimir (window.print e iframes de impressão) = janela de impressão do Android
   - Baixar arquivo gerado na página (blob:/data:, ex.: backup) = salva em Downloads
   - IMPRESSORA AUTOMÁTICA (app 1.1.0, 13/12/2026): window.CardapioApp, a MESMA ponte do app do computador, para o assistente, a fila
     segura e as estações do PDV funcionarem iguais no celular (Bluetooth, cabo USB e rede). App antigo: nada muda.
   - impressora.html no app antigo: o navegador interno não tem Bluetooth → botão "Abrir no Chrome"
   ========================================================= */
(() => {
  'use strict';
  const A = window.CardapioAndroid;
  if (!A) return;
  document.documentElement.classList.add('app-android');

  /* ---------- impressão ---------- */
  window.print = () => { try { A.imprimirPagina(document.title || 'Cardápio Club'); } catch (e) { /* app antigo */ } };
  const prepararIframe = f => {
    const ligar = () => {
      try {
        const w = f.contentWindow, d = f.contentDocument;
        if (w && d) w.print = () => A.imprimirHtml('<!doctype html>' + d.documentElement.outerHTML, document.title || 'Cardápio Club');
      } catch (e) { /* iframe de outro site */ }
    };
    ligar(); f.addEventListener('load', ligar);
  };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.tagName === 'IFRAME') prepararIframe(n);
    else if (n.querySelectorAll) n.querySelectorAll('iframe').forEach(prepararIframe);
  }))).observe(document.documentElement, { childList: true, subtree: true });

  /* ---------- impressora automática: o app responde em window.__ccImp(id, resposta) ---------- */
  if (typeof A.impPedir === 'function') {
    const abertos = new Map(); let conta = 0;
    window.__ccImp = (id, r) => { const f = abertos.get(String(id)); if (f) { abertos.delete(String(id)); f(r); } };
    const pedir = (acao, dados, seg, senao) => new Promise(ok => {
      const id = String(++conta), t = setTimeout(() => window.__ccImp(id, senao), seg * 1000);
      abertos.set(id, r => { clearTimeout(t); ok(r === null || r === undefined ? senao : r); });
      try { A.impPedir(id, acao, JSON.stringify(dados || {})); } catch (e) { window.__ccImp(id, senao); }
    });
    const procurar = (rede, conferir) => pedir('procurar', { rede: !!rede, conferir: conferir !== false }, 90, null);
    const preparar = () => pedir('preparar', {}, 120, {});                /* pede a permissão do Bluetooth e para ligar */
    window.CardapioApp = {
      info: async () => ({ versao: A.versao(), sistema: 'android' }),
      procurar, preparar,
      parear: () => pedir('parear', {}, 10, {}),
      estado: nomes => pedir('estado', { nomes }, 90, []),
      estacoes: (loja, op) => pedir('estacoes', { loja, op }, 20, null),
      mostrar: () => pedir('mostrar', {}, 10, {}),
      /* app 1.2.0+: procurar e parear a impressora aqui dentro (17/12/2026); o tempo cobre a permissão + a procura (~13 s) + a senha */
      ...(typeof A.parearAqui === 'function' && A.parearAqui() === true ? {
        btProcurar: () => pedir('btProcurar', {}, 120, null),
        btParear: mac => pedir('btParear', { mac: String(mac || '') }, 150, null)
      } : {}),
      /* app 1.3.0+: o WhatsApp da loja aqui dentro; o aviso do pedido vai sozinho (19/12/2026, mesmos comandos do programa do computador) */
      ...(typeof A.zapAqui === 'function' && A.zapAqui() === true ? {
        zapEstado: () => pedir('zapEstado', {}, 10, null),
        zapEntrar: () => pedir('zapEntrar', {}, 10, {}),
        zapSair: () => pedir('zapSair', {}, 10, {}),
        zapEnviar: (numero, texto) => pedir('zapEnviar', { numero: String(numero || ''), texto: String(texto || '') }, 85, { ok: false, erro: 'demorou' }),
        zapMostrar: (numero, texto) => pedir('zapMostrar', { numero: String(numero || ''), texto: String(texto || '') }, 10, {})
      } : {}),
      /* app 1.4.0+: o iFood da loja aqui dentro (20/12/2026, mesmos comandos do programa do computador + aceitar pelo cartão) */
      ...(typeof A.ifoodAqui === 'function' && A.ifoodAqui() === true ? {
        ifoodEstado: () => pedir('ifoodEstado', {}, 10, null),
        ifoodEntrar: () => pedir('ifoodEntrar', {}, 10, {}),
        ifoodSair: () => pedir('ifoodSair', {}, 10, {}),
        ifoodPedidos: () => pedir('ifoodPedidos', {}, 10, []),
        ifoodAbrir: id => pedir('ifoodAbrir', { id: String(id || '') }, 10, {}),
        ifoodAceitar: (id, numero) => pedir('ifoodAceitar', { id: String(id || ''), numero: String(numero || '') }, 45, { ok: false, erro: 'demorou' }),
        ifoodAjustes: o => pedir('ifoodAjustes', { ligado: !!(o && o.ligado), som: !!(o && o.som) }, 10, {})
      } : {}),
      /* sem impressora escolhida = janela de impressão do Android, como sempre foi. Sem resposta do app = pode ter saído (dúvida) */
      imprimir: async (html, o = {}) => {
        if (!o.impressora) { A.imprimirHtml(html, o.nome || document.title || 'Cardápio Club'); return { ok: true }; }
        return pedir('imprimir', { html, impressora: o.impressora }, 180, { ok: false, duvida: true, motivo: 'duvida', erro: 'A impressora não respondeu.' });
      },
      /* lista para escolher à mão (impressora.html aberta na tela) */
      impressoras: async () => {
        let r = await procurar(true, false);
        if (r && /permissao|desligado/.test(r.bluetooth) && !/[?&]app=1/.test(location.search)) { await preparar(); r = await procurar(true, false); }
        return (r && r.impressoras) || [];
      }
    };
  }

  /* ---------- baixar arquivo gerado na página ---------- */
  async function salvar(a) {
    try {
      const b = await (await fetch(a.href)).blob();
      const b64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = erro; r.readAsDataURL(b); });
      A.salvarArquivo(a.getAttribute('download') || 'arquivo', b.type || 'application/octet-stream', b64);
    } catch (e) { alert('Não deu para salvar o arquivo.'); }
  }
  const ehLocal = a => a && a.hasAttribute('download') && /^(blob|data):/i.test(a.href || '');
  const clique = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (ehLocal(this)) { salvar(this); return; } return clique.call(this); };
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[download]');
    if (ehLocal(a)) { e.preventDefault(); salvar(a); }
  }, true);

  /* ---------- estação de impressão: app novo imprime direto; app antigo, Bluetooth só no Chrome ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    const sem = document.getElementById('im-bt-sem');
    if (!sem) return;
    if (window.CardapioApp) {
      /* só textos: se a tela mudar e um deles sumir, segue sem erro (14/12/2026) */
      const muda = (onde, f) => { const el = document.querySelector(onde); if (el) f(el); };
      /* app 1.2.0+: Bluetooth = procurar e conectar aqui dentro (impressora.js); antes: escondido (a lista "Neste celular" usa as pareadas) */
      muda('[data-modo="bluetooth"]', el => { if (window.CardapioApp.btProcurar) el.innerHTML = '<b>Bluetooth</b><small>Procurar e conectar a impressora</small>'; else el.hidden = true; });
      muda('[data-modo="computador"]', el => { el.innerHTML = '<b>Neste celular</b><small>Bluetooth, cabo USB ou rede da loja</small>'; });
      muda('#im-pc h2', el => { el.textContent = 'Neste celular'; });
      return;
    }
    sem.innerHTML = 'No app, o Bluetooth da impressora funciona pelo <b>Chrome</b>. <button type="button" class="im-btn" id="im-bt-chrome">Abrir esta tela no Chrome</button>';
    document.getElementById('im-bt-chrome').addEventListener('click', () => A.abrirFora(location.href));
  });
})();
