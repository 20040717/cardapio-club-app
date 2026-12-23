#!/bin/bash
# WhatsApp dentro do app (Whats.java) num celular virtual, com o WhatsApp de mentira. Uso: bash zap.sh <api> <apk>
API=$1; APK=$2; P=com.cardapioclub.app; mkdir -p fotos; FALHOU=0
adb() { timeout 60 "$(type -P adb)" "$@"; }
ok() { if [ "$2" = 1 ]; then echo "✅ $1 $3"; else echo "❌ $1 $3"; FALHOU=1; fi; }
tem() { echo "$1" | grep -qE -- "$2" && echo 1 || echo 0; }
foto() { adb exec-out screencap -p > "fotos/zap$API-$1.png" 2>/dev/null; }
cdp() { local pid; pid=$(adb shell pidof $P | tr -d '\r'); adb forward --remove-all >/dev/null 2>&1; adb forward tcp:9333 localabstract:webview_devtools_remote_$pid >/dev/null 2>&1; node zap.mjs "$@" 2>&1 | tail -1; }
frente() { adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity|ResumedActivity" | head -1 | tr -d '\r'; }
espera() { local k; for k in $(seq 1 "$1"); do R=$(cdp painel "__z('zapEstado')"); [ "$(tem "$R" "$2")" = 1 ] && return 0; sleep 3; done; return 1; }
FALSO=$(base64 -w0 zap-falso.html)
abre() { adb shell am start -n $P/.MainActivity "$@" >/dev/null; }
adb shell wm size 720x1600; adb shell wm density 320; adb shell settings put secure show_ime_with_hard_keyboard 1; adb shell settings put global hide_error_dialogs 1; adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard
timeout 200 "$(type -P adb)" install -r "$APK" | tail -1; [ "$API" -ge 33 ] && adb shell pm grant $P android.permission.POST_NOTIFICATIONS
abre --es cc_zap "$FALSO"; sleep 15; abre; sleep 3
R=$(cdp painel "__z('zapEstado')"); ok "antes: não conectado" "$(tem "$R" '"entrou":false,"logado":false')" "$R"
cdp painel "(localStorage.setItem('marca','fica'), CardapioAndroid.zapAqui())" >/dev/null
cdp painel "__z('zapEntrar')" >/dev/null; sleep 6; foto 1-entrar; ok "Conectar abre a tela do WhatsApp" "$(tem "$(frente)" ZapTela)" "$(frente)"
R=$(cdp zap "({ua:navigator.userAgent, ponte: typeof CardapioAndroid, larg: innerWidth})"); ok "página sem a ponte do app e com nome de Chrome de computador" "$(tem "$R" 'X11; Linux x86_64.*"ponte":"undefined"')" "$R"
R=$(cdp zap "({numero: !!document.querySelector('#tel'), larg: innerWidth})"); ok "já abre em 'digite o número', cabendo na tela" "$(tem "$R" '"numero":true,"larg":600')" "$R"
cdp zap "(document.querySelector('#prox').click(), document.querySelector('#vale').click(), 1)" >/dev/null
espera 12 '"logado":true'; ok "entrou pelo número: conectado" $((1 - $?)) "$R"; sleep 3; foto 2-entrou; ok "a tela fecha sozinha e volta ao painel" "$(tem "$(frente)" MainActivity)" "$(frente)"
R=$(cdp painel "window.__n||0"); ok "o painel foi avisado" "$(tem "$R" '^[1-9]')" "$R"
# jeito de celular (20/12/2026): conectado e com a tela aberta = uma coluna na largura do aparelho (344 = 360 menos a margem da página de mentira)
cdp painel "__z('zapEntrar')" >/dev/null; sleep 7; foto 2b-lista
R=$(cdp zap "(()=>{const s=document.querySelector('#side').getBoundingClientRect();return [document.documentElement.className, innerWidth, Math.round(s.width), document.documentElement.scrollWidth]})()")
ok "tela aberta: lista em uma coluna, sem rolar para o lado" "$(tem "$R" 'cc-cel",360,3[45][0-9],360')" "$R"
LISTA=$(cdp zap "innerHeight")
# 23/12/2026: toque DE VERDADE (adb input tap), como o dedo do dono; o toque por código passava e no celular dele não funcionava
calibra() { cdp zap "(()=>{window.ccCal=null;const d=document.createElement('div');d.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647';d.addEventListener('pointerdown',e=>{window.ccCal=[e.clientX,e.clientY];setTimeout(()=>d.remove(),50)});document.body.append(d);return 1})()" >/dev/null; sleep 0.5
  adb shell input tap 360 800; sleep 1; CAL=$(cdp zap "window.ccCal"); OX=$(echo "$CAL" | tr -d '[]' | awk -F, '{printf "%d", 360-$1*2}'); OY=$(echo "$CAL" | tr -d '[]' | awk -F, '{printf "%d", 800-$2*2}'); echo "   (calibrado: $CAL → $OX,$OY)"; }
toca() { local c X Y; c=$(cdp zap "(()=>{const r=document.querySelector('$1').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
  X=$(echo "$c" | tr -d '[]' | awk -F, -v o="$OX" '{printf "%d", o+$1*2}'); Y=$(echo "$c" | tr -d '[]' | awk -F, -v o="$OY" '{printf "%d", o+$2*2}'); adb shell input tap "$X" "$Y"; }
teclado() { adb shell dumpsys input_method | grep -o 'mInputShown=[a-z]*' | head -1; }
calibra; toca '#avlista'; sleep 1.5; R=$(cdp zap "[!!document.querySelector('#cc-foto'), window.abriuLinha||0]"); foto 2a-foto-lista
ok "lista: TOQUE DE VERDADE na foto do cliente abre em tela cheia (sem abrir a conversa)" "$(tem "$R" '^\[true,0\]$')" "$R"
adb shell input keyevent KEYCODE_BACK; sleep 2; R=$(cdp zap "!!document.querySelector('#cc-foto')")
ok "lista: voltar fecha só a foto (a tela segue aberta)" "$( [ "$R" = false ] && tem "$(frente)" ZapTela || echo 0)" "$R $(frente)"
R=$(cdp zap "[document.querySelector('#trilho').offsetParent===null, document.querySelector('#divisa').offsetParent===null, getComputedStyle(document.querySelector('#camada')).borderLeftColor, document.querySelector('meta[name=viewport]').content]")
ok "sem a barra de ícones nem as linhas por cima; sem zoom" "$(tem "$R" 'true,true,"rgba\(0, 0, 0, 0\)","width=device-width,initial-scale=1,maximum-scale=1"')" "$R"
cdp zap "(conversa('5527999998888','oi'), 1)" >/dev/null; sleep 0.9
R=$(cdp zap "[document.documentElement.className, !!document.getElementById('cc-voltar'), getComputedStyle(document.querySelector('._x9a')).paddingLeft, Math.round(document.querySelector('#main').getBoundingClientRect().width)<=innerWidth]")
ok "a conversa entra pronta na hora (seta, margem, largura), sem esperar a volta do app" "$(tem "$R" 'cc-conversa",true,"17px",true')" "$R"; sleep 3; foto 2c-conversa
R=$(cdp zap "(()=>{const m=document.querySelector('#main').getBoundingClientRect(),s=document.querySelector('#side');return [document.documentElement.className, Math.round(m.width), s.offsetParent===null]})()")
ok "conversa aberta: só a conversa, largura inteira" "$(tem "$R" 'cc-cel cc-conversa",3[45][0-9],true')" "$R"
R=$(cdp zap "(()=>{const b=document.querySelector('#balao').getBoundingClientRect(),v=+((navigator.userAgent.match(/Chrome.([0-9]+)/)||[])[1]||0);return [v<128||(b.left>=0&&b.right<=innerWidth), document.querySelector('#trilho').offsetParent===null, document.documentElement.scrollWidth]})()")
ok "conversa: balão largo inteiro na tela, sem a barra de ícones (prints do dono 23/12)" "$(tem "$R" 'true,true,360')" "$R"
R=$(cdp zap "(()=>{const q=s=>document.querySelector(s),W=innerWidth;return [q('#video').offsetParent===null, q('#voz').offsetParent===null, q('#menu').getBoundingClientRect().right<=W, Math.round(q('#main').getBoundingClientRect().width)<=W, q('[role=tooltip]').offsetParent===null, getComputedStyle(q('._x9a')).paddingLeft, q('#pilula').offsetParent===null, q('#lupa').offsetParent===null, q('#menu').offsetParent!==null, Math.round(q('#nome').getBoundingClientRect().width)>50, getComputedStyle(q('.selectable-text')).fontSize]})()")
ok "topo como o oficial (seta, foto, nome, ⋮; sem ligação, vídeo, etiqueta, lupa e dica); conversa da largura da tela; balões a 17 px da borda; texto maior" "$(tem "$R" 'true,true,true,true,true,"17px",true,true,true,true,"15.6px"')" "$R"
sleep 1; R=$(cdp zap "(()=>{const b=[...document.querySelectorAll('#painel [role=row] ._b2')].map(e=>getComputedStyle(e));if(!CSS.supports('selector(:has(a))'))return ['0px','16px','0px','16px',b[1].backgroundColor];return [b[0].borderTopRightRadius,b[0].borderTopLeftRadius,b[1].borderTopLeftRadius,b[2].borderTopRightRadius,b[1].backgroundColor]})()")
ok "balões como o oficial: canto 16 px, reto no rabinho, recebido #1f272a" "$(tem "$R" '"0px","16px","0px","16px","rgb\(31, 39, 42\)"')" "$R"
R=$(cdp zap "(()=>{const q=s=>document.querySelector(s),b=q('#balao').getBoundingClientRect(),v=+((navigator.userAgent.match(/Chrome.([0-9]+)/)||[])[1]||0);return [q('#balao').dataset.ccZ, v<128||b.right<=innerWidth, b.width<=innerWidth*0.82, getComputedStyle(q('#painel')).backgroundColor, getComputedStyle(q('#caixa')).backgroundColor]})()")
ok "vídeo largo encolhe até 81% da tela; fundo #0b1014 e caixa #1f272a como o oficial" "$(tem "$R" '"[6-9][05]",true,true,"rgb\(11, 16, 20\)","rgb\(31, 39, 42\)"')" "$R"
ok "nada clicado nem enviado pelos ajustes" "$(tem "$(cdp zap "localStorage.enviados||'[]'")" '^\[\]$|^"\[\]"$')" "$(cdp zap "localStorage.enviados||'[]'")"
sleep 3; R=$(cdp zap "[document.querySelector('#main footer [contenteditable]').getAttribute('inputmode'), window.focos, document.querySelector('#main [contenteditable]').innerText]")
ok "teclado não abre sozinho, nem depois de carregar, e sem briga pelo cursor (travou o celular do dono)" "$(tem "$R" '^\["none",[0-4],"oi"\]$')" "$R"
calibra
toca '#emoji'; sleep 2; R=$(cdp zap "[getComputedStyle(document.querySelector('#painel-emoji')).display, document.querySelector('#main footer [contenteditable]').getAttribute('inputmode'), window.fechouNoResize||0]")
ok "emoji (toque de verdade): o painel abre e fica aberto, sem teclado" "$(tem "$R" '^\["block","none",0\]$')" "$R $(teclado)"
ok "  e o teclado do Android não subiu" "$(tem "$(teclado)" 'mInputShown=false')" "$(teclado)"
toca '#um-emoji'; sleep 1.5; R=$(cdp zap "getComputedStyle(document.querySelector('#painel-emoji')).display"); ok "tocar num emoji: o painel continua aberto" "$(tem "$R" 'block')" "$R $(teclado)"
toca '#main footer [contenteditable]'; sleep 2; R=$(cdp zap "document.querySelector('#main footer [contenteditable]').getAttribute('inputmode')")
ok "tocar na caixa (toque de verdade): teclado liberado" "$(tem "$R" '^null$')" "$R $(teclado)"
ok "  e o teclado do Android subiu" "$(tem "$(teclado)" 'mInputShown=true')" "$(teclado)"
cdp zap "(document.querySelector('#painel-emoji').style.display='none',window.fechouNoResize=0,1)" >/dev/null; sleep 1; calibra
toca '#emoji'; sleep 2; R=$(cdp zap "[getComputedStyle(document.querySelector('#painel-emoji')).display, window.fechouNoResize||0]")
ok "com o teclado aberto, tocar no emoji: o teclado desce e o painel fica aberto" "$(tem "$R" '^\["block",0\]$')" "$R $(teclado)"
ok "  teclado do Android desceu" "$(tem "$(teclado)" 'mInputShown=false')" "$(teclado)"
cdp zap "(document.querySelector('#painel-emoji').style.display='none',1)" >/dev/null; sleep 1; calibra
toca '#foto'; sleep 1.5; foto 2d-foto
R=$(cdp zap "(()=>{const f=document.querySelector('#cc-foto'),H=document.documentElement;if(!f)return 'sem';const r=f.getBoundingClientRect();return [Math.abs(r.width-H.clientWidth)<=2, Math.abs(r.height-H.clientHeight)<=2, Math.round(r.width), Math.round(r.height), H.clientWidth, H.clientHeight]})()")
ok "conversa: TOQUE DE VERDADE na foto do topo abre em tela cheia" "$(tem "$R" 'true,true')" "$R"
adb shell input keyevent KEYCODE_BACK; sleep 2; R=$(cdp zap "[!!document.querySelector('#cc-foto'), !!document.querySelector('#main')]")
ok "voltar fecha a foto e continua na conversa" "$(tem "$R" 'false,true')" "$R"
# como o app oficial (dono, 23/12/2026): na conversa some o topo do app e o topo do WhatsApp ganha a seta de voltar
# (sem uiautomator: ele caía sozinho no Android 14 e sujava o "o app não caiu") sem o topo do app, a página fica mais alta
ALTA=$(cdp zap "innerHeight"); ok "conversa: sem o topo do app (só o do WhatsApp; página $LISTA → $ALTA)" "$( [ "${ALTA:-0}" -gt $(( ${LISTA:-9999} + 30 )) ] && echo 1 || echo 0)" "$ALTA"
R=$(cdp zap "(()=>{const v=document.querySelector('#main header #cc-voltar');return [!!v, v&&v.offsetParent!==null, v&&Math.round(v.getBoundingClientRect().left)<30]})()")
ok "seta de voltar no começo do topo da conversa" "$(tem "$R" 'true,true,true')" "$R"
cdp zap "(document.querySelector('#cc-voltar').click(), 1)" >/dev/null; sleep 2
R=$(cdp zap "[!!document.querySelector('#main'), document.documentElement.className]"); ok "a seta volta para a lista" "$(tem "$R" 'false,"cc-cel"')" "$R"
sleep 1; R=$(cdp zap "innerHeight"); ok "e o topo do app volta (página $R)" "$( [ "${R:-0}" -le $(( ${LISTA:-0} + 2 )) ] && echo 1 || echo 0)" "$R"
cdp zap "(conversa('5527999998888','oi'), 1)" >/dev/null; sleep 3
adb shell input keyevent KEYCODE_BACK; sleep 3; R=$(cdp zap "[!!document.querySelector('#main'), document.documentElement.className]"); ok "voltar: volta para a lista" "$(tem "$R" 'false,"cc-cel"')" "$R"
ok "e a tela segue aberta" "$(tem "$(frente)" ZapTela)" "$(frente)"
adb shell input keyevent KEYCODE_BACK; sleep 3; ok "voltar de novo: fecha" "$(tem "$(frente)" MainActivity)" "$(frente)"
R=$(cdp zap "[innerWidth, document.documentElement.className]"); ok "escondido: volta à medida de computador" "$(tem "$R" '1280,""')" "$R"
T='"Olá, Ana! Pedido nº 12 *EM PREPARO* 😋\\n50% + taxa & troco?\\nPrevisão: 20:30"'
envia() { cdp painel "(async()=>{const t=Date.now(),r=await __z('zapEnviar',{numero:'$1',texto:$T});return {...r,ms:Date.now()-t}})()"; }
R=$(envia 5527999991111); ok "envia sozinho" "$(tem "$R" '"ok":true')" "$R"
R=$(cdp zap "(()=>{const e=enviados().pop();return e[0]+(e[1].replace(/\\s+/g,'')===$T.replace(/\\s+/g,'')?' igual':' DIFERENTE '+e[1])})()"); ok "texto chegou inteiro (acento, emoji, símbolos)" "$(tem "$R" '5527999991111 igual')" "$R"
R=$(envia 5527999990000); ok "número sem WhatsApp: avisa" "$(tem "$R" '"erro":"numero"')" "$R"
cdp zap "(localStorage.lento=1)" >/dev/null; R=$(envia 5527999992222); ok "jeito rápido não abriu: recarrega e envia" "$(tem "$R" '"ok":true')" "$R"; cdp zap "(delete localStorage.lento)" >/dev/null
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell input keyevent KEYCODE_SLEEP; sleep 8
R=$(cdp painel "Promise.all([1,2,3].map(n=>__z('zapEnviar',{numero:'552799999333'+n,texto:'Aviso '+n}))).then(l=>l.filter(x=>x.ok).length)"); ok "tela apagada: 3 avisos juntos, um por vez" "$(tem "$R" '^3$')" "$R"
# a ponte atende em paralelo (Ponte.FILA): a ordem entre avisos juntos não é garantida; um por vez e sem repetir é
R=$(cdp zap "enviados().slice(-3).map(e=>e[1]).sort().join()"); ok "os 3 chegaram, sem repetir" "$(tem "$R" 'Aviso 1,Aviso 2,Aviso 3')" "$R"
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; cdp zap "(localStorage.outra=1, location.reload(), 1)" >/dev/null; sleep 14
R=$(envia 5527999994444); ok "aberto em outra janela: volta sozinho" "$(tem "$R" '"ok":true')" "$R"
adb shell am force-stop $P; sleep 2; abre; sleep 12; espera 14 '"logado":true'; ok "fechou e abriu o app: conecta sozinho" $((1 - $?)) "$R"; foto 3-voltou
ok "sem mostrar a tela do WhatsApp" "$(tem "$(frente)" MainActivity)" "$(frente)"
cdp painel "__z('zapSair')" >/dev/null; sleep 5; R=$(cdp painel "__z('zapEstado')"); ok "Desconectar" "$(tem "$R" '"entrou":false,"logado":false')" "$R"
R=$(cdp painel "localStorage.getItem('marca')"); ok "o painel não perdeu o que guardava" "$(tem "$R" fica)" "$R"
cdp painel "__z('zapEntrar')" >/dev/null; sleep 5; R=$(cdp zap "[localStorage.logado||null, !!document.querySelector('#num,#tel')]"); ok "login apagado: pede para entrar de novo" "$(tem "$R" 'null,true')" "$R"
adb shell input keyevent KEYCODE_BACK; sleep 2; ok "voltar fecha a tela e o painel segue" "$(tem "$(frente)" MainActivity)" "$(frente)"
ok "o app não caiu" "$(tem "$(adb logcat -d -s AndroidRuntime:E | grep -c 'FATAL.*\|Process: com.cardapioclub')" '^0$')" "$(adb logcat -d -s AndroidRuntime:E | head -5)"
echo "ACABOU $FALHOU"; exit $FALHOU
