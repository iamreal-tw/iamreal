## 第 6 步的示範

第 6 步有一段會動的示範，教怎麼把連結貼到 Threads（[#373](https://github.com/iamreal-tw/iamreal/issues/373)，`design/copy/card-proof.md`「示範」）：五個示意畫面排成一列，鏡頭從按「複製連結」一路帶到個人檔案多出來的那一行，帳號和網址是這張島民證明自己的。和網頁 `/hang/<短編號>`、iOS 播的是同一段。

- **時間表是 `design/motion/hang.json`**，建置時原樣包進安裝檔（`raw/hang_motion.json`），app 不另外抄一份。Android 播的是回程按左上角 ✕ 的那一版（`variants.android`）
- **算法是純函式**（`ui/demo/HangMotion.kt` 的 `hangStateAt`）：給時間表和秒數，算出那一刻鏡頭在哪、哪個框被標出來、哪一顆被按著、六個畫面變化各走了幾成、現在是四步裡的哪一步。不計時、不碰畫面。`HangMotionTest` 讀 `spec/vectors/teaching-animation.json` 的每一個答案，和網頁、iOS 對的是同一份
- **畫面**（`ui/demo/HangDemo.kt`）用 Compose 自己的元件畫，不加程式庫：整列一個 `graphicsLayer`（位移加縮放），計時用系統給的每一格（`withFrameNanos`，`ui/demo/DemoPlayer.kt`）。五個畫面上的每個框都回報過位置之後才算鏡頭，在那之前整列看不見。示意畫面裡的長度和字級是固定的 dp，不跟系統的字級：帳號最長 30 個字時留在一行，放不下的在尾端截掉
- **什麼時候播**：示範不會自己開始，而是停在第一格，上面蓋一層半透明的淺灰，中間有一顆「播放教學」按鈕，整張第一格都按得到；按了之後，示範才從頭播一次，停在最後一格（`ui/Widgets.kt` 的 `DemoFrame`、`DemoStart`，和網頁 `/hang` 相同，[#882](https://github.com/iamreal-tw/iamreal/issues/882)）。按了之後右下角才有一行小字，播的時候是「停止播放」（直接到最後一格），停了或播完是「再看一次」，點示範本身也一樣。app 切到背景的那段時間不算，回來接著播。示範下面一行字跟著示範的畫面換（`card-proof.md` 第 6 步 app 段的表），對報讀器隱藏
- **系統關掉動畫時照樣播**（[#369](https://github.com/iamreal-tw/iamreal/issues/369) 維護者 2026-11-26 的留言）：這段動畫是自己照每一格的時間算的，系統的那個設定本來就管不到它，app 也不去問；看的人用「停止播放」停下來
- **對報讀器**整段示範是一個元素，唸 `app_demo.hang` 那一句（完整的步驟）；裡面畫的字和下面那一行不唸
- **兩顆按鈕在示範上面**（[#1000](https://github.com/iamreal-tw/iamreal/issues/1000)）：連結下面是「複製連結」和「打開 Threads」，左右並排，位置和示範的第一格相同；字放大到放不下一行時上下排。示範第一格的兩顆和它們同一份外觀（`ui/Widgets.kt` 的 `buttonLook`、`buttonWords`）、同高、一樣寬、間距相同，按鈕的樣式改了，示範跟著變；只有字是固定的大小，不跟系統的字級（[#1803](https://github.com/iamreal-tw/iamreal/issues/1803)）。「打開 Threads」照舊打開這個帳號的個人檔案；對報讀器唸完整的「打開 @alice 的 Threads 個人檔案」。最下面是主要按鈕「完成」，按了之後回到主畫面
- 模擬器上的過卡測試檢查：示範給報讀器的那一句、「播放教學」和右下角小字的兩個字樣和 `design/copy/` 逐字相同，示範在畫面上等一秒也不會自己開始（這時拍一張第一格），按「播放教學」才播，按「停止播放」後變成「再看一次」，「複製連結」和「打開 Threads」在同一行、一樣寬、在示範上面，「打開 Threads」給報讀器的是帶帳號的那一句，示範下面那一行不唸；改帳號之後也是同一個畫面，按「完成」回到主畫面。加上 `IAMREAL_RECORD=<檔名>.webm` 時，另外把示範從頭播一次、用模擬器主機這一側的錄影存下來（模擬器裡的 `screenrecord` 讀不到畫面）
