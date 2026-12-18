/* impressora de cupom de mentira (ESC/POS na porta 9100): responde ao estado (DLE EOT), guarda o que "saiu" e sabe virar imagem */
const net = require('net');
exports.ligar = (ip, porta, op = {}) => new Promise(ok => {
  const imp = { ip, papeis: [], estado: op.estado || 'ok', muda: !!op.muda, travar: false, conexoes: 0 };
  const srv = net.createServer(s => {
    imp.conexoes++; let b = Buffer.alloc(0); s.on('error', () => {});
    s.on('data', d => {
      if (op.ocupada && d.length > 100 && !imp.quieta) { imp.quieta = true; setTimeout(() => { imp.quieta = false; }, op.ocupada); }
      if (imp.travar && d.length > 100) { s.destroy(); return; }
      while (d.length >= 3 && d[d.length - 3] === 0x10 && d[d.length - 2] === 0x04 && d[d.length - 1] >= 1 && d[d.length - 1] <= 4) {      /* perguntas de estado, no fim do pacote */
        const n = d[d.length - 1]; d = d.subarray(0, d.length - 3); if (imp.muda || imp.quieta) continue;
        let r = 0x12; if (n === 1 && imp.estado !== 'ok') r |= 0x08; if (n === 2 && imp.estado === 'tampa') r |= 0x04; if (n === 2 && imp.estado === 'papel') r |= 0x20; if (n === 2 && imp.estado === 'parada') r |= 0x40; if (n === 4 && imp.estado === 'papel') r |= 0x60;
        s.write(Buffer.from([r]));
      }
      b = Buffer.concat([b, d]);
      const f = b.indexOf(Buffer.from([0x1d, 0x56, 0x42, 0x00])); if (f >= 0) { imp.papeis.push(b.subarray(0, f + 4)); b = b.subarray(f + 4); if (op.aoSair) op.aoSair(imp); }
    });
  });
  imp.desligar = () => new Promise(k => { srv.close(k); srv.closeAllConnections && srv.closeAllConnections(); });
  imp.religar = () => new Promise(k => srv.listen(porta, ip, k));
  srv.listen(porta, ip, () => ok(imp));
});
/* papel → { w, h, linhas (1 = preto), texto } */
exports.imagem = dados => {
  let i = 0, w = 0, texto = ''; const linhas = [];
  while (i < dados.length) {
    if (dados[i] === 0x1d && dados[i + 1] === 0x76) { const lb = dados[i + 4] | dados[i + 5] << 8, h = dados[i + 6] | dados[i + 7] << 8; i += 8; w = lb * 8; for (let y = 0; y < h; y++) { const l = []; for (let x = 0; x < w; x++) l.push(dados[i + (x >> 3)] >> (7 - (x & 7)) & 1); linhas.push(l); i += lb; } }
    else if (dados[i] === 0x1b && dados[i + 1] === 0x40) i += 2; else if (dados[i] === 0x1b) i += 3;
    else if (dados[i] === 0x1d && dados[i + 1] === 0x21) i += 3; else if (dados[i] === 0x1d) i += 4;   /* GS ! n (tamanho da letra) tem 3 bytes; GS V B 0 (corte) tem 4 */
    else if (dados[i] === 0x0a || (dados[i] >= 0x20 && dados[i] < 0x7f)) texto += String.fromCharCode(dados[i++]);   /* cupom em TEXTO (app 1.2.5+) */
    else throw new Error('byte perdido ' + dados[i] + ' em ' + i);
  }
  return { w, h: linhas.length, linhas, texto };
};
exports.pbm = im => Buffer.from(`P1\n${im.w} ${im.h}\n` + im.linhas.map(l => l.join(' ')).join('\n') + '\n');
