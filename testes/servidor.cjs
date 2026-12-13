// entrega a versão candidata como se fosse a publicada (para testar a atualização ANTES de publicar)
const http = require('http'), fs = require('fs'), path = require('path'), D = process.argv[2];
http.createServer((q, r) => { const f = path.join(D, path.basename(q.url.split('?')[0])); fs.stat(f, (e, s) => { console.log(q.method, q.url, e ? 404 : 200); if (e) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Length', s.size); fs.createReadStream(f).pipe(r); }); }).listen(8099, '127.0.0.1');
