## 怎麼用線裝到手機

裝的是開發用 build（`debug`，識別碼 `tw.iamreal.app.dev`），簽的是這台電腦上 Android 開發用的金鑰，不是 Google Play 的。它和從 Google Play 裝的正式 app、測試 app 識別碼不同，三個可以同時留在手機上（ADR-0040）。

1. 手機：設定裡打開「開發人員選項」和「USB 偵錯」，接上線，在手機上允許這台電腦
2. `$ANDROID_HOME/platform-tools/adb devices` 看得到手機
3. 安裝並打開：

   ```
   ./gradlew assembleDebug
   $ANDROID_HOME/platform-tools/adb install -r app/build/outputs/apk/debug/app-debug.apk
   $ANDROID_HOME/platform-tools/adb shell am start -n tw.iamreal.app.dev/tw.iamreal.app.MainActivity
   ```

打開 app 是主畫面。真卡片怎麼測，見[真卡片的測試清單](card-reading.md#真卡片的測試清單)。

同時接著手機、開著模擬器時，`adb` 要用 `-s <序號>` 指定裝到哪一個。

### 模擬器

```
sdkmanager "emulator" "system-images;android-29;default;arm64-v8a"    # x86-64 的電腦用 x86_64
avdmanager create avd -n iamreal-api29 -k "system-images;android-29;default;arm64-v8a"
$ANDROID_HOME/emulator/emulator -avd iamreal-api29 -skin 1080x2280
```

模擬器的時區要是 `Asia/Taipei`（不是的話在模擬器的設定裡改）：過卡測試把模擬器的時鐘撥到提醒的晚上 9:00，用的是台灣的時間，時區不對時測試一開始就停。

`-skin 1080x2280` 不能省。`avdmanager` 建的 AVD 預設螢幕是 320x640、密度 160；`test/card-proof.ts` 把密度設成手機常見的 420 之後，「感應卡片」的畫面只放得下標題和一段說明，「感應卡片」在畫面外，捲也捲不到，測試就停在那裡。`adb shell wm size` 只能放大到實體螢幕的兩倍，補不回來，所以要在啟動時給螢幕的大小。

之後和手機相同，`adb -s emulator-5554 install …`。要在模擬器上看 release 的建置，先用一把隨便產生的金鑰簽它（`apksigner sign`），沒有簽章的安裝檔裝不上去。

要同時跑兩份過卡測試時，開第二台。一個 AVD 同時只能開一台，所以另外建一個 AVD，複製第一台的設定檔 `config.ini`，資料從頭開始（不複製第一台的磁碟：第一台開著時，複製到的檔案可能只寫了一半）：

```
A=~/.android/avd
mkdir $A/iamreal-api29-2.avd
cp $A/iamreal-api29.avd/config.ini $A/iamreal-api29-2.avd/
printf 'avd.ini.encoding=UTF-8\npath=%s\npath.rel=avd/iamreal-api29-2.avd\ntarget=android-29\n' "$A/iamreal-api29-2.avd" > $A/iamreal-api29-2.ini
$ANDROID_HOME/emulator/emulator -avd iamreal-api29-2 -port 5556 -skin 1080x2280 -timezone Asia/Taipei -no-window &
```

它的序號是 `emulator-5556`（`-port` 指定的埠），跑測試時設 `ANDROID_SERIAL=emulator-5556`。`-timezone Asia/Taipei` 讓它開機就是台灣的時區，不必再到設定裡修改。開著兩台時，沒有指定模擬器的測試會停下來，不會自己挑一台。
