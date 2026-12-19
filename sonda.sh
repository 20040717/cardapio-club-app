a() { timeout 40 adb "$@"; }
a logcat -c; a install -r sonda.apk
echo "webview: $(a shell dumpsys webviewupdate | grep -iE 'current webview package' | tr -d '\r')"
a shell input keyevent KEYCODE_WAKEUP; a shell wm dismiss-keyguard
rodada() { a shell am force-stop com.sonda; a logcat -c; a shell am start -n com.sonda/.Tela $2 $3 $4; sleep 98; a logcat -d -s SONDA:* chromium:* AndroidRuntime:E > $1.txt; echo "===$1"; cut -c1-1100 $1.txt | tail -60; a shell dumpsys meminfo com.sonda | grep -E "TOTAL" | head -2; }
rodada visivel; rodada escondido --es escondido 1
echo ACABOU
