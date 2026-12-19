adb logcat -c; adb install -r sonda.apk
echo "webview: $(adb shell dumpsys webviewupdate | grep -i 'current webview' )"
adb shell am start -W -n com.sonda/.Tela >/dev/null; sleep 100; adb logcat -d -s SONDA:* chromium:* > visivel.txt
adb shell am force-stop com.sonda; adb logcat -c
adb shell am start -W -n com.sonda/.Tela --es escondido 1 >/dev/null; sleep 100; adb logcat -d -s SONDA:* chromium:* > escondido.txt
adb shell dumpsys meminfo com.sonda | grep -E "TOTAL|Native Heap" | head -3; adb shell dumpsys meminfo | grep -iE "sandboxed|com.sonda" | head -6
echo ===VISIVEL; cut -c1-1100 visivel.txt | tail -60; echo ===ESCONDIDO; cut -c1-1100 escondido.txt | tail -40
