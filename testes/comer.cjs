// Ocupa a memória do computador de teste até sobrar só <livre> MB (padrão 500), como o PC da loja em 20/12/2026, e fica mexendo nela
// (a memória ocupada não vai toda para o disco). Escreve C:\cc\comeu.txt quando chegou. Uso: node testes/comer.cjs 500
const os = require('os'), fs = require('fs'), livre = (Number(process.argv[2]) || 500) * 1048576, blocos = [];
const B = 128 * 1048576, F = require('path').join(process.env.CC_DIR || 'C:\\cc', 'comeu.txt');
while (os.freemem() - B > livre) { const b = Buffer.allocUnsafe(B); for (let i = 0; i < B; i += 4096) b[i] = 1; blocos.push(b); }
fs.writeFileSync(F, `ocupou ${blocos.length * 128} MB, livre ${Math.round(os.freemem() / 1048576)} MB`);
console.log(fs.readFileSync(F, 'utf8'));
let k = 0; setInterval(() => { const b = blocos[k++ % blocos.length]; for (let i = 0; i < B; i += 4096) b[i]++; }, 50);
