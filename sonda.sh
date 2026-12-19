a() { timeout 40 adb "$@"; }
a logcat -c; a install -r sonda.apk; a shell wm size 1080x2340; a shell wm density 420
echo "webview: $(a shell dumpsys webviewupdate | grep -iE 'current webview package' | tr -d '\r')"
a shell input keyevent KEYCODE_WAKEUP; a shell wm dismiss-keyguard; mkdir -p fotos
rodada() { a shell am force-stop com.sonda; a logcat -c; a shell am start -n com.sonda/.Tela $2 $3 $4; sleep 22; a exec-out screencap -p > fotos/$1-1.png; sleep 32; a exec-out screencap -p > fotos/$1-2.png; a logcat -d -s SONDA:* AndroidRuntime:E > $1.txt; echo "===$1"; cut -c1-1300 $1.txt | tail -20; }
rodada visivel; rodada escondido --es escondido 1
echo ACABOU
