#!/bin/bash
# iFood dentro do app (Ifood.java, 1.4.0) num celular virtual, com o iFood de mentira (ifood-falso.html). Uso: bash ifood.sh <api> <apk>
API=$1; APK=$2; P=com.cardapioclub.app; mkdir -p fotos; FALHOU=0
adb() { timeout 60 "$(type -P adb)" "$@"; }
ok() { if [ "$2" = 1 ]; then echo "✅ $1 $3"; else echo "❌ $1 $3"; FALHOU=1; fi; }
tem() { echo "$1" | grep -qE -- "$2" && echo 1 || echo 0; }
foto() { adb exec-out screencap -p > "fotos/ifood$API-$1.png" 2>/dev/null; }
cdp() { local pid; pid=$(adb shell pidof $P | tr -d '\r'); adb forward --remove-all >/dev/null 2>&1; adb forward tcp:9333 localabstract:webview_devtools_remote_$pid >/dev/null 2>&1; node zap.mjs "$@" 2>&1 | tail -1; }
frente() { adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity|ResumedActivity" | head -1 | tr -d '\r'; }
espera() { local k; for k in $(seq 1 "$1"); do R=$(cdp painel "__z('ifoodEstado')"); [ "$(tem "$R" "$2")" = 1 ] && return 0; sleep 3; done; return 1; }
FALSO=$(base64 -w0 ifood-falso.html)
abre() { adb shell am start -n $P/.MainActivity "$@" >/dev/null; }
A=11111111-1111-4111-8111-111111111111; B=22222222-2222-4222-8222-222222222222
adb shell wm size 720x1600; adb shell wm density 320; adb shell settings put global hide_error_dialogs 1; adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard
timeout 200 "$(type -P adb)" install -r "$APK" | tail -1; [ "$API" -ge 33 ] && adb shell pm grant $P android.permission.POST_NOTIFICATIONS
abre --es cc_ifood "$FALSO"; sleep 15; abre; sleep 3
R=$(cdp painel "__z('ifoodEstado')"); ok "antes: não conectado" "$(tem "$R" '"entrou":false,"logado":false')" "$R"
R=$(cdp painel "[CardapioAndroid.ifoodAqui(), typeof CardapioApp.ifoodAceitar]"); ok "o painel vê o iFood do app" "$(tem "$R" 'true,"function"')" "$R"
cdp painel "__z('ifoodEntrar')" >/dev/null; sleep 7; foto 1-entrar; ok "Entrar abre a tela do iFood" "$(tem "$(frente)" IfoodTela)" "$(frente)"
R=$(cdp ifood "({ua:navigator.userAgent, ponte: typeof CardapioAndroid, larg: innerWidth, senha: !!document.querySelector('#senha')})")
ok "página sem a ponte, nome de Chrome de computador, na largura 768 (a menor que o iFood aceita)" "$(tem "$R" 'X11; Linux x86_64.*"ponte":"undefined","larg":768,"senha":true')" "$R"
cdp ifood "(document.querySelector('#entrar').click(), 1)" >/dev/null
espera 12 '"logado":true'; ok "entrou: conectado" $((1 - $?)) "$R"; sleep 3; foto 2-entrou; ok "a tela fecha sozinha e volta ao painel" "$(tem "$(frente)" MainActivity)" "$(frente)"
R=$(cdp ifood "innerWidth"); ok "escondida: largura de computador" "$(tem "$R" '^1280$')" "$R"
cdp ifood "(novo('$A','1234','Ana'), novo('$B','5678','Bia'), 1)" >/dev/null; sleep 8
R=$(cdp painel "__z('ifoodPedidos').then(l=>l.map(p=>p.details.shortReference+':'+p.status).sort().join())"); ok "lê os pedidos do iFood" "$(tem "$R" '1234:PLACED,5678:PLACED')" "$R"
R=$(cdp painel "window.__ni||0"); ok "o painel foi avisado" "$(tem "$R" '^[1-9]')" "$R"
R=$(cdp painel "(async()=>{const t=Date.now(),r=await __z('ifoodAceitar',{id:'$A',numero:'1234'});return {...r,ms:Date.now()-t}})()"); ok "Aceitar: aceita sozinho no iFood" "$(tem "$R" '"ok":true,"status":"CONFIRMED"')" "$R"
R=$(cdp ifood "[JSON.parse(localStorage['order/$A']).history.lastStatusEventCode, JSON.parse(localStorage['order/$B']).history.lastStatusEventCode]"); ok "só o pedido certo foi aceito" "$(tem "$R" 'CONFIRMED","PLACED')" "$R"
R=$(cdp painel "__z('ifoodAceitar',{id:'$A',numero:'1234'})"); ok "já aceito: não toca de novo" "$(tem "$R" '"ok":true')" "$R"
cdp ifood "(localStorage.semBotao=1, 1)" >/dev/null
R=$(cdp painel "__z('ifoodAceitar',{id:'$B',numero:'5678'})"); ok "sem o botão do iFood: avisa (o painel abre a tela)" "$(tem "$R" '"ok":false')" "$R"
R=$(cdp ifood "(delete localStorage.semBotao, JSON.parse(localStorage['order/$B']).history.lastStatusEventCode)"); ok "e não aceitou nada" "$(tem "$R" 'PLACED')" "$R"
R=$(cdp painel "__z('ifoodAceitar',{id:'$B',numero:'9999'})"); ok "número diferente na tela: não toca" "$(tem "$R" '"ok":false')" "$R"
sleep 4; R=$(cdp painel "__z('ifoodPedidos').then(l=>l.map(p=>p.details.shortReference+':'+p.status).sort().join())"); ok "a lista já mostra o aceito" "$(tem "$R" '1234:CONFIRMED,5678:PLACED')" "$R"
cdp painel "__z('ifoodAbrir',{id:'$B'})" >/dev/null; sleep 6; foto 3-pedido; ok "Abrir no iFood (sem o app do iFood): mostra o pedido" "$(tem "$(frente)" IfoodTela)" "$(frente)"
R=$(cdp ifood "[innerWidth, document.body.innerText.includes('5678')]"); ok "o pedido na tela, largura 768" "$(tem "$R" '768,true')" "$R"
adb shell input keyevent KEYCODE_BACK; sleep 2; adb shell input keyevent KEYCODE_BACK; sleep 2; ok "voltar fecha a tela" "$(tem "$(frente)" MainActivity)" "$(frente)"
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell input keyevent KEYCODE_SLEEP; sleep 8
R=$(cdp painel "__z('ifoodAceitar',{id:'$B',numero:'5678'})"); ok "tela apagada: aceita igual" "$(tem "$R" '"ok":true')" "$R"
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard
adb shell am force-stop $P; sleep 2; abre; sleep 16; espera 14 '"logado":true'; ok "fechou e abriu o app: conecta sozinho" $((1 - $?)) "$R"; foto 4-voltou
ok "sem mostrar a tela do iFood" "$(tem "$(frente)" MainActivity)" "$(frente)"
cdp painel "__z('ifoodAjustes',{ligado:false,som:false})" >/dev/null; sleep 2; R=$(cdp painel "__z('ifoodPedidos').then(l=>l.length)"); ok "desligado: sem pedidos" "$(tem "$R" '^0$')" "$R"
cdp painel "__z('ifoodAjustes',{ligado:true,som:false})" >/dev/null; sleep 8; R=$(cdp painel "__z('ifoodPedidos').then(l=>l.length)"); ok "ligado de novo: voltam" "$(tem "$R" '^2$')" "$R"
cdp painel "(localStorage.setItem('marca','fica'), 1)" >/dev/null
cdp painel "__z('ifoodSair')" >/dev/null; sleep 5; R=$(cdp painel "__z('ifoodEstado')"); ok "Sair da conta" "$(tem "$R" '"entrou":false,"logado":false')" "$R"
R=$(cdp painel "localStorage.getItem('marca')"); ok "o painel não perdeu o que guardava" "$(tem "$R" fica)" "$R"
cdp painel "__z('ifoodEntrar')" >/dev/null; sleep 7; R=$(cdp ifood "[localStorage.logado||null, !!document.querySelector('#senha')]"); ok "login apagado: pede para entrar de novo" "$(tem "$R" 'null,true')" "$R"
adb shell input keyevent KEYCODE_BACK; sleep 2; ok "voltar fecha a tela e o painel segue" "$(tem "$(frente)" MainActivity)" "$(frente)"
ok "o app não caiu" "$(tem "$(adb logcat -d -s AndroidRuntime:E | grep -c 'FATAL.*\|Process: com.cardapioclub')" '^0$')" "$(adb logcat -d -s AndroidRuntime:E | head -5)"
echo "ACABOU $FALHOU"; exit $FALHOU
