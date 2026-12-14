#!/bin/bash
# Teste do app Android num celular virtual (emulador). Uso: bash testes/android.sh <api> <apk>
API=$1; APK=$2; P=com.cardapioclub.app
VERSAO=${VERSAO:-1.1.0}; mkdir -p fotos; R=fotos/resultado-android-$API.md; : > $R
ok() { if [ "$2" = 1 ]; then echo "| ✅ | $1 | $3 |" | tee -a $R; else echo "| ❌ | $1 | $3 |" | tee -a $R; FALHOU=1; fi; }
foto() { adb exec-out screencap -p > "fotos/android$API-$1.png" 2>/dev/null; }
servico() { adb shell dumpsys activity services $P 2>/dev/null | grep -q "isForeground=true" && echo 1 || echo 0; }
cdp() { # conversa com a página do app (só no APK de teste)
  PID=$(adb shell pidof $P | tr -d '\r'); adb forward --remove-all >/dev/null 2>&1
  adb forward tcp:9333 localabstract:webview_devtools_remote_$PID >/dev/null 2>&1
  CDP_PORTA=9333 node testes/cdp-android.mjs "$@" 2>&1 | tail -1
}
FALHOU=0
adb() { case "$1" in install|wait-for-device|reboot) timeout 240 "$(type -P adb)" "$@";; *) timeout 60 "$(type -P adb)" "$@";; esac; }   # nada espera para sempre
# mesma tela do celular do dono: 720x1600, com os 3 botões embaixo (falha vista em 12/12/2026: cortava a direita e ficava atrás das barras)
adb shell wm density 320 >/dev/null 2>&1
read -r LT AT <<< "$(adb shell wm size | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')"; echo "tela: $LT x $AT"
if [ "$API" -ge 29 ]; then adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton >/dev/null 2>&1; sleep 40; adb shell input keyevent KEYCODE_HOME; sleep 10; fi   # a tela inicial reinicia: espera
adb shell settings put global hide_error_dialogs 1 >/dev/null 2>&1   # "Pixel Launcher não responde" (do emulador) cobria a tela
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null 2>&1; sleep 5
fimutil() { # onde começa a barra de baixo, segundo o próprio Android
  local n; n=$(adb shell dumpsys window 2>/dev/null | grep -oE "(type=navigationBars|ITYPE_NAVIGATION_BAR|mType=navigationBars)[^]]*frame=\[[0-9]+,[0-9]+" | grep -oE '[0-9]+$' | sort -n | tail -1)
  [ "${n:-0}" -gt 800 ] && echo "$n" || echo $((AT - 80)); }
moldura() { # limites do WebView na tela: "esq cima dir baixo"
  for k in 1 2 3; do adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1 && break; sleep 3; done
  adb shell cat /sdcard/u.xml 2>/dev/null | grep -o 'class="android.webkit.WebView"[^>]*bounds="[^"]*"' | head -1 | grep -o 'bounds="[^"]*"' | grep -oE '[0-9]+' | tr '\n' ' '; }
adb shell settings put global package_verifier_enable 0 >/dev/null 2>&1
adb install -r "$APK" > /tmp/inst.txt 2>&1; ok "instala (Android API $API)" $(grep -q Success /tmp/inst.txt && echo 1 || echo 0) "$(tail -1 /tmp/inst.txt)"
[ "$API" -ge 33 ] && adb shell pm grant $P android.permission.POST_NOTIFICATIONS
adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 30
adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 5   # garante o app na frente
adb logcat -d -s CardapioClub:* > fotos/android$API-logcat.txt
ok "abre o cardapioclub.com" $(grep -q "pagina: https://cardapioclub.com" fotos/android$API-logcat.txt && echo 1 || echo 0) "$(grep -o 'pagina: [^ ]*' fotos/android$API-logcat.txt | tail -1)"
foto 1-abriu
ok "fica ligado (aviso fixo Recebendo pedidos)" $(servico) ""
ok "aviso fixo é serviço em primeiro plano" $(adb shell dumpsys activity services $P | grep -q "isForeground=true" && echo 1 || echo 0) ""
E=$(cdp estado); echo "estado: $E"
ok "página conversa com o app (CardapioAndroid)" $(echo "$E" | grep -q '"ponte":"object"' && echo 1 || echo 0) "$(echo "$E" | cut -c1-220)"
ok "versão do app pela página" $(echo "$E" | grep -q '"versao":"1\.' && echo 1 || echo 0) "$(echo "$E" | grep -o '"versao":"[^"]*"')"
# painel fixado pelo navegador: o app acha e abre a remoção; o cardápio que um cliente fixou fica
ok "sem painel fixado: não pergunta" $(echo "$E" | grep -q '"fixado":false' && echo 1 || echo 0) ""
texto() { for k in 1 2 3; do adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1 && break; sleep 3; done; adb shell cat /sdcard/u.xml 2>/dev/null; }
tocar() { local b; b=$(texto | grep -oiE "text=\"($1)\"[^>]*bounds=\"[^\"]*\"" | tail -1 | grep -oE '[0-9]+' | tail -4 | tr '\n' ' '); set -- $b; [ -n "$4" ] && adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )); }
adb install apk/outro.apk >/dev/null 2>&1; sleep 2
ok "cardápio fixado por um cliente: não é confundido" $(cdp estado | grep -q '"fixado":false' && echo 1 || echo 0) ""
adb install apk/fixado.apk >/dev/null 2>&1; adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 9
ok "painel fixado: o app pergunta" $(texto | grep -q "Remover o painel antigo" && echo 1 || echo 0) "$(cdp estado | grep -o '"fixado":[a-z]*')"; foto fixado-1
tocar Remover; sleep 5; foto fixado-2; tocar 'OK|Uninstall|Desinstalar'; sleep 6; foto fixado-3
L=$(adb shell pm list packages org.chromium.webapk | tr -d '\r' | tr '\n' ' ')
ok "painel fixado: removido (o do cliente ficou)" $(echo "$L" | grep -q 'webapk.cliente' && ! echo "$L" | grep -q 'webapk.teste' && echo 1 || echo 0) "$L"
adb uninstall org.chromium.webapk.cliente >/dev/null 2>&1; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 3
# a tela cabe no celular
read -r ME MC MD MB <<< "$(moldura)"; echo "moldura: $ME $MC $MD $MB · barra de baixo em $(fimutil)"; adb shell dumpsys window 2>/dev/null | grep -i "navigationBars\|NAVIGATION_BAR" | head -4 | cut -c1-200
ok "tela: não fica atrás da barra de cima nem dos botões de baixo" $( [ "${MC:-0}" -ge $([ "$API" -le 32 ] && echo 24 || echo 40) ] && [ "${MB:-9999}" -le "$(fimutil)" ] && [ "${MD:-0}" = "$LT" ] && [ "${ME:-9}" = 0 ] && echo 1 || echo 0) "$ME,$MC a $MD,$MB de ${LT}x$AT"
for pg in login termos garcom?loja=teste impressora; do   # (a index animada derruba o emulador sem placa de vídeo; o app não a usa)
  T=$(cdp tela "https://cardapioclub.com/$pg"); foto "tela-${pg%%\?*}"
  ok "tela: $pg cabe na largura" $(echo "$T" | grep -q '"cabe":true' && echo 1 || echo 0) "$T"
done
if [ "$API" -ge 31 ]; then sleep 3; texto | grep -qi "nearby devices" && { echo "a página da impressora pediu o Bluetooth sem código"; tocar "Don.t allow"; sleep 2; }
  adb shell pm clear-permission-flags $P android.permission.BLUETOOTH_CONNECT user-set user-fixed >/dev/null 2>&1; fi
cdp ir https://cardapioclub.com/login > /dev/null; A1=$(cdp tela | grep -o '"altura":[0-9]*' | grep -oE '[0-9]+')
O=$(cdp onde 'input[type=email]'); X=$(echo "$O" | grep -o '"x":[0-9]*' | grep -oE '[0-9]+'); Y=$(echo "$O" | grep -o '"y":[0-9]*' | grep -oE '[0-9]+')
adb shell input tap ${X:-300} $(( ${Y:-900} + ${MC:-48} )); sleep 6; foto tela-teclado
A2=$(cdp tela | grep -o '"altura":[0-9]*' | grep -oE '[0-9]+')
ok "tela: o teclado não cobre a página" $( [ -n "$A2" ] && [ "${A2:-9999}" -lt $(( ${A1:-0} - 100 )) ] && echo 1 || echo 0) "altura $A1 → $A2 · $O"
adb shell input keyevent KEYCODE_BACK; sleep 2
# a página cai (falta de memória): o app não fecha e abre outra
PA=$(adb shell pidof $P | tr -d '\r'); cdp cair > /dev/null; sleep 12; PB=$(adb shell pidof $P | tr -d '\r'); E4=$(cdp estado)
ok "página caiu: o app continua e abre outra" $( [ -n "$PA" ] && [ "$PA" = "$PB" ] && echo "$E4" | grep -q '"ponte":"object"' && echo 1 || echo 0) "$PA → $PB · $(echo "$E4" | grep -o '"url":"[^"]*"')"
foto tela-depois-da-queda
# aviso de pedido novo (com som do canal)
adb shell am start -n $P/.MainActivity --es cc_teste aviso > /dev/null; sleep 4
N=$(adb shell dumpsys notification --noredact 2>/dev/null)
ok "aviso de pedido novo aparece" $(echo "$N" | grep -q "Novo pedido nº 999" && echo 1 || echo 0) ""
ok "aviso usa o canal com o som do pedido" $(echo "$N" | grep -q "pedido_v1_cristal" && echo 1 || echo 0) ""
C=$(echo "$N" | grep -o "pedido_v1_[a-z]*" | sort -u | wc -l); ok "canais dos 6 sons criados" $( [ "$C" -ge 6 ] && echo 1 || echo 0) "$C canais"
adb shell cmd statusbar expand-notifications >/dev/null 2>&1; sleep 2; foto 2-aviso; adb shell cmd statusbar collapse >/dev/null 2>&1
# segundo plano: botão Início, espera, continua vivo e a página continua rodando
adb shell input keyevent KEYCODE_HOME; sleep 40
ok "em segundo plano: continua ligado (40 s)" $(servico) ""
E2=$(cdp estado); ok "em segundo plano: página continua respondendo" $(echo "$E2" | grep -q '"ponte":"object"' && echo 1 || echo 0) "$(echo "$E2" | grep -o '"visivel":"[a-z]*"')"
# tela apagada
adb shell input keyevent KEYCODE_SLEEP; sleep 30
ok "tela apagada: continua ligado" $(servico) ""
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard >/dev/null 2>&1
# voltar (botão de voltar na 1ª página) não desliga
adb shell am start -n $P/.MainActivity > /dev/null; sleep 3; adb shell input keyevent KEYCODE_BACK; sleep 3
ok "botão voltar: não desliga" $(servico) ""
# fechar pelos recentes (simulado: a tela é destruída, o app continua)
adb shell am start -n $P/.MainActivity > /dev/null; sleep 3
adb shell am stack list >/dev/null 2>&1
TASK=$(adb shell dumpsys activity recents | grep -o "Recent #0.*$P" | head -1)
adb shell input keyevent KEYCODE_APP_SWITCH; sleep 2; adb shell input swipe 540 1200 540 100 300; sleep 2; adb shell input keyevent KEYCODE_HOME; sleep 15
ok "tirou dos recentes: continua ligado" $(servico) ""
# IMPRESSORA AUTOMÁTICA (13/12/2026)
adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 4
timeout 900 node testes/impressora-android.mjs $API "$PWD/fotos" 2>&1 | tee fotos/impressora-$API.txt; [ "${PIPESTATUS[0]}" = 0 ] || FALHOU=1
adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 5; adb shell input keyevent KEYCODE_HOME; sleep 3
# celular reiniciou DE VERDADE (com o app ligado, como na loja)
adb reboot; sleep 10; adb wait-for-device
for k in $(seq 1 90); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard >/dev/null 2>&1; sleep 45
ok "celular reiniciou: o app liga sozinho" $(servico) "$(adb logcat -d | grep -E 'FGS.*cardapioclub|não ligou sozinho' | tail -2 | cut -c1-160 | tr '\n' ' ')"
E3=$(cdp estado); ok "celular reiniciou: página aberta sem abrir a tela" $(echo "$E3" | grep -q '"ponte":"object"' && echo 1 || echo 0) "$(echo "$E3" | grep -o '"url":"[^"]*"')"
adb shell am force-stop $P; sleep 2
ok "parado à força: desligou" $( [ "$(servico)" = 0 ] && echo 1 || echo 0) ""
adb shell am start -n $P/.MainActivity > /dev/null; sleep 6; foto 3-reabriu
# ATUALIZAÇÃO SOZINHA (14/12/2026): o app de teste acha a versão 9.9.9 no projeto de testes e troca a si mesmo, sem ninguém tocar
ver() { adb shell dumpsys package $P | grep -o 'versionName=[0-9.]*' | head -1; }
NOVA=https://github.com/20040717/cardapio-club-app/releases/download/teste-android-$VERSAO/novidade.json; V0=$(ver)
adb shell am start -W -n $P/.MainActivity --es cc_versao "$NOVA" >/dev/null; sleep 30; H=$(adb shell date +%H | tr -d '\r')
[ "$H" -ge 2 ] && [ "$H" -lt 5 ] || ok "atualização: com o app na frente, espera" $( [ "$(ver)" = "$V0" ] && echo 1 || echo 0) "$(ver)"
adb shell input keyevent KEYCODE_HOME
if [ "$API" -ge 31 ]; then
  # instalado pelo navegador: "Permitir desta fonte" ainda desligado para o app. Avisa, não tenta, e pergunta uma vez
  sleep 20; ok "atualização: sem liberar, só avisa" $( [ "$(ver)" = "$V0" ] && adb shell dumpsys notification --noredact 2>/dev/null | grep -q "Toque para atualizar" && echo 1 || echo 0) "$(ver)"
  adb shell am start -W -n $P/.MainActivity --es cc_teste liberar >/dev/null; sleep 5; foto liberar-1
  tocar 'PERMITIR|Permitir'; sleep 5; foto liberar-2
  ok "atualização: pergunta e abre a chave certa" $(adb shell dumpsys activity activities | grep -E "ResumedActivity" | grep -qi "settings" && echo 1 || echo 0) "$(adb shell dumpsys activity activities | grep -E 'ResumedActivity' | head -1 | cut -c1-120)"
  tocar 'Allow from this source|Permitir desta fonte' || adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; sleep 3; foto liberar-3
  adb shell appops get $P REQUEST_INSTALL_PACKAGES | grep -q allow || { echo "a chave não ligou pelo toque: ligando por comando"; adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; }
  adb shell input keyevent KEYCODE_BACK; sleep 3; adb shell am start -W -n $P/.MainActivity --es cc_versao "$NOVA" >/dev/null; sleep 15
  ok "atualização: liberou e segue ligado" $(servico) ""
  adb shell input keyevent KEYCODE_HOME
  for k in $(seq 1 20); do [ "$(ver)" = versionName=9.9.9 ] && break; sleep 4; done; sleep 25; foto atualizou
  ok "atualização: trocou sozinho, sem perguntar" $( [ "$(ver)" = versionName=9.9.9 ] && echo 1 || echo 0) "$V0 → $(ver) · $(adb logcat -d -s CardapioClub:* | grep -E 'atualização|trocando|trocou' | tail -3 | cut -c30-150 | tr '\n' ' ')"
  ok "atualização: voltou a receber pedidos sozinho" $(servico) ""
  E5=$(cdp estado); ok "atualização: a página abriu sem ninguém tocar" $(echo "$E5" | grep -q '"ponte":"object"' && echo 1 || echo 0) "$(echo "$E5" | grep -o '"versao":"[^"]*"')"
else
  sleep 20; ok "atualização: Android antigo avisa (a troca pede um toque)" $(adb shell dumpsys notification --noredact 2>/dev/null | grep -q "Toque para atualizar" && echo 1 || echo 0) "$(ver)"
fi
adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 6
# desligar pelo aviso fixo: confere só se o app ainda responde depois de tudo
ok "app sem travar (sem 'não está respondendo')" $(adb logcat -d | grep -q "ANR in $P" && echo 0 || echo 1) ""
ok "app sem fechar sozinho (sem erro fatal)" $(adb logcat -d | grep -q "FATAL EXCEPTION" && echo 0 || echo 1) "$(adb logcat -d | grep -A3 'FATAL EXCEPTION' | head -4 | tr '\n' ' ' | cut -c1-200)"
adb logcat -d > fotos/android$API-logcat-completo.txt
# o APK ASSINADO (o que as lojas baixam): instala limpo, abre e liga
if [ -f apk/assinado.apk ]; then
  adb uninstall $P >/dev/null 2>&1
  if [ -f apk/antigo.apk ]; then   # quem já tem o app publicado atualiza por cima
    adb install apk/antigo.apk >/dev/null 2>&1; V1=$(adb shell dumpsys package $P | grep -o 'versionName=[0-9.]*' | head -1)
    adb install -r apk/assinado.apk > /tmp/inst3.txt 2>&1; V2=$(adb shell dumpsys package $P | grep -o 'versionName=[0-9.]*' | head -1)
    ok "APK assinado: atualiza o publicado por cima" $(grep -q Success /tmp/inst3.txt && [ "$V1" != "$V2" ] && [ "$V2" = "versionName=$VERSAO" ] && echo 1 || echo 0) "$V1 → $V2"
    adb uninstall $P >/dev/null 2>&1
  fi
  adb install apk/assinado.apk > /tmp/inst2.txt 2>&1; ok "APK assinado: instala" $(grep -q Success /tmp/inst2.txt && echo 1 || echo 0) "$(tail -1 /tmp/inst2.txt)"
  [ "$API" -ge 33 ] && adb shell pm grant $P android.permission.POST_NOTIFICATIONS
  adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 25
  ok "APK assinado: abre e fica ligado" $(servico) ""
  ok "APK assinado: abre o site" $(adb logcat -d -s CardapioClub:* | grep -q "pagina: https://cardapioclub.com" && echo 1 || echo 0) ""
  foto 4-assinado
  if [ "$API" -le 32 ]; then   # navegador velho de fábrica: tem que avisar (e dar para fechar)
    adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1
    ok "APK assinado: avisa navegador antigo" $(adb shell cat /sdcard/u.xml | grep -q "Atualize o navegador" && echo 1 || echo 0) ""
    adb shell input keyevent KEYCODE_BACK; sleep 2
  fi
  read -r ME MC MD MB <<< "$(moldura)"
  ok "APK assinado: não fica atrás das barras" $( [ "${MC:-0}" -ge $([ "$API" -le 32 ] && echo 24 || echo 40) ] && [ "${MB:-9999}" -le "$(fimutil)" ] && echo 1 || echo 0) "$ME,$MC a $MD,$MB"
fi
adb shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:$P >/dev/null 2>&1; sleep 5; foto 5-icone
{ echo "### Android API $API"; echo; echo "| | Teste | Detalhe |"; echo "|---|---|---|"; cat $R; } >> "$GITHUB_STEP_SUMMARY"
exit $FALHOU
