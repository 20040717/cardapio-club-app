#!/bin/bash
# Etapa "limite" num Linux de verdade (runner do GitHub; o computador da loja é Linux). 21/12/2026, dono: em 20/12 o computador ficou sem memória,
# o painel travou e os pedidos pararam de sair; "isso não pode ocorrer, mesmo com o computador no limite". A memória fica quase toda ocupada,
# o painel trava (escondido na bandeja, ninguém mexe) e cai, e a impressão tem que continuar. Uso: bash testes/limite.sh (com baixado/CardapioClub.deb)
set -u; FALHA=0; D=/tmp/cc; mkdir -p $D/rede fotos; RES=()
ok() { if [ "$2" = 1 ]; then echo "✅ $1 · $3"; RES+=("| ✅ | $1 | $3 |"); else echo "❌ $1 · $3"; RES+=("| ❌ | $1 | $3 |"); FALHA=1; fi; }
js() { CC_JS="$1" timeout 110 node testes/cdp.mjs js 2>/dev/null | tail -1; }
estado() { timeout 110 node testes/cdp.mjs estado 2>/dev/null | tail -1; }
volta() { local t0=$SECONDS; while [ $((SECONDS - t0)) -lt "$1" ]; do sleep 5; estado | grep -q '"ponte":"object"' && { echo $((SECONDS - t0)); return 0; }; done; echo $((SECONDS - t0)); return 1; }
papeis() { node -e "try{console.log(require('$D/rede/papeis.json').length)}catch(e){console.log(0)}"; }
sudo apt-get install -y ./baixado/CardapioClub.deb > /dev/null 2>&1
EXE=$(dpkg -L $(dpkg-deb -f baixado/CardapioClub.deb Package) 2>/dev/null | grep -m1 -E '^/opt/[^/]+/cardapio-club$'); ok 'instalou o .deb' "$([ -x "$EXE" ] && echo 1)" "$EXE"
export CC_REDE_TESTE=1 CC_PORTA_REDE=9190 CC_DIR=$D
node testes/falsa.cjs $D/rede > $D/falsa.log 2>&1 &
Xvfb :99 -screen 0 1366x768x24 > /dev/null 2>&1 & export DISPLAY=:99; sleep 2
"$EXE" --no-sandbox --remote-debugging-port=9222 > $D/programa.log 2>&1 & sleep 25
NR=$(js "CardapioApp.procurar(true).then(r=>((r&&r.impressoras||[]).find(x=>/^rede:127\.0\.0\.50/.test(x.nome))||{}).nome||'')" | tr -d '"')
ok 'acha a impressora da rede' "$([ -n "$NR" ] && echo 1)" "$NR"; [ -n "$NR" ] || { cat $D/falsa.log; exit 1; }
CUP="'<!doctype html><html><head><style>@page{size:80mm auto;margin:3mm}body{font:15px monospace}</style></head><body><h2>Pedido N</h2><p>1x Pizza</p></body></html>'"
imprime() { local a; a=$(papeis); local r; r=$(js "(async()=>{let n=0;for(let i=0;i<$1;i++){const x=await CardapioApp.imprimir($CUP.replace('Pedido N','Pedido $2'+i),{impressora:'$NR'});if(x&&x.ok)n++}return n})()"); sleep 3; echo "$r $(( $(papeis) - a ))"; }
node testes/comer.cjs 500 > $D/comer.log 2>&1 & HOG=$!
for k in $(seq 120); do [ -f $D/comeu.txt ] && break; sleep 2; done
LIVRE=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
ok 'memória do computador quase toda ocupada' "$([ "$LIVRE" -lt 1500 ] && echo 1)" "livre $LIVRE MB · $(cat $D/comeu.txt 2>/dev/null)"
read r p <<< "$(imprime 20 L)"; ok '20 pedidos seguidos saem, 1 vez cada' "$([ "$r" = 20 ] && [ "$p" = 20 ] && echo 1)" "ok=$r papéis=$p"
timeout 30 node testes/cdp.mjs fechar > /dev/null 2>&1; sleep 2                      # X = esconder na bandeja, como na loja
js "setTimeout(()=>{for(;;){}},300),1" > /dev/null
s=$(volta 180); v=$?; ok 'painel travado e escondido volta sozinho' "$([ $v = 0 ] && echo 1)" "$s s"
read r p <<< "$(imprime 5 T)"; ok 'depois de travar, imprime de novo' "$([ "$r" = 5 ] && [ "$p" = 5 ] && echo 1)" "ok=$r papéis=$p"
timeout 30 node testes/cdp.mjs cair > /dev/null 2>&1
s=$(volta 90); v=$?; ok 'painel derrubado (falta de memória) volta sozinho' "$([ $v = 0 ] && echo 1)" "$s s"
read r p <<< "$(imprime 5 C)"; ok 'depois de cair, imprime de novo' "$([ "$r" = 5 ] && [ "$p" = 5 ] && echo 1)" "ok=$r papéis=$p"
tudo=1; for i in 1 2 3; do js "setTimeout(()=>{for(;;){}},300),1" > /dev/null; volta 180 > /dev/null || tudo=0; read r p <<< "$(imprime 3 R$i)"; [ "$p" = 3 ] || tudo=0; done
ok 'travou 3 vezes seguidas e voltou todas, imprimindo' $tudo ''
n=$(pgrep -f "$EXE" | while read x; do tr '\0' ' ' < /proc/$x/cmdline | grep -q -- '--type=' || echo $x; done | wc -l)
ok 'programa aberto, 1 só (não morreu sem memória)' "$([ "$n" = 1 ] && echo 1)" "$n"
kill $HOG 2>/dev/null
L=$(ls ~/.config/*/atualizacao.log 2>/dev/null | head -1)
if [ -n "$L" ]; then cp "$L" fotos/atualizacao-limite-linux.log; ok 'o registro conta o que houve' "$(grep -q 'painel ficou 45 s sem responder\|painel seguiu travado' "$L" && grep -q 'o painel caiu' "$L" && echo 1)" ''; tail -30 "$L"; fi
cp $D/*.log fotos/ 2>/dev/null
{ echo "### Linux $(lsb_release -ds) — etapa limite"; echo; echo '| | Teste | Detalhe |'; echo '|---|---|---|'; printf '%s\n' "${RES[@]}"; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit $FALHA
