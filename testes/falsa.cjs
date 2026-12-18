// impressora de cupom de mentira na rede (127.0.0.50:9190). Controle por arquivos em C:\cc\rede: "cmd.txt" (on|off|ok|papel|tampa) e "papeis.json" (o que saiu)
const F = require('./impressora-falsa.js'), fs = require('fs'), D = process.argv[2];
fs.mkdirSync(D, { recursive: true });
F.ligar('127.0.0.50', 9190).then(i => {
  let ult = '', n = 0; const saiu = [];
  setInterval(async () => {
    while (i.papeis.length) { const im = F.imagem(i.papeis.shift()); n++; saiu.push({ w: im.w, h: im.h, tinta: im.linhas.reduce((a, l) => a + l.reduce((b, x) => b + x, 0), 0), texto: im.texto }); fs.writeFileSync(D + '/papel-' + n + '.pbm', F.pbm(im)); fs.writeFileSync(D + '/papeis.json', JSON.stringify(saiu)); }
    let c = ''; try { c = fs.readFileSync(D + '/cmd.txt', 'utf8').trim(); } catch (e) { /* */ }
    if (c && c !== ult) { ult = c; const a = c.split(' ')[0]; if (a === 'off') await i.desligar(); else if (a === 'on') await i.religar(); else i.estado = a; fs.writeFileSync(D + '/feito.txt', c); }
  }, 100);
});
