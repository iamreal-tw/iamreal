## 「感應卡片」的示範

第一次取得的第 1 步「感應卡片」，和每一次等卡片的時候，有一段會動的示範（[#374](https://github.com/iamreal-tw/iamreal/issues/374)，`design/copy/card-proof.md`「示範」），取代原本的示意圖和圖說：手機正面朝著持卡人、全程不動，紅色的卡片從右邊滑到手機後面，上下慢慢找兩次，停在比中間高一點的地方，那一刻一個紅圈。被手機擋住的部分用紅色的虛線透出來。不畫手，不轉手機。每一支 Android 感應的位置不同，所以畫的是怎麼找，畫面上標著「2」的那一句說明，也寫怎麼移動卡片（`app_sign.card_step_2_android`）。

- **時間表是 `design/motion/sense.json`**（`raw/sense_motion.json`）的 `variants.android`；算法 `ui/demo/SenseMotion.kt` 的 `senseStateAt` 是純函式，`SenseMotionTest` 讀 `spec/vectors/teaching-animation.json` 感應位置的每一個答案
- **畫面**是一個 `Canvas`（`ui/demo/SenseDemo.kt`），計時和第 6 步的示範共用（`ui/demo/DemoPlayer.kt`）
- **什麼時候播**：進到「感應卡片」就開始，播三輪後停在卡片貼好的那一格。右下角的小字「停止播放」「再看一次」，點示範本身也一樣（`ui/Widgets.kt` 的 `DemoFrame`）。按了感應的按鈕、等卡片的時候，示範在面板上面（`ui/Screens.kt` 的 `WaitsForCard`），沒有小字；感應到卡片就換成清單
- 系統關掉動畫時照樣播，對報讀器是一個元素、唸 `app_demo.sense_android`，和第 6 步的示範相同
- **按下感應的按鈕之前沒有清單**：停下來之後清單在上、按鈕在下；面板被取消時，回到按下之前的畫面（`design/copy/card-proof.md`「app：每個畫面」，`ui/Model.kt` 的 `tapCard`）
- 模擬器上的過卡測試檢查：示範給報讀器的那一句、說明、右下角小字的兩個字樣和 `design/copy/` 逐字相同；進到這一步時小字是「停止播放」，按了變成「再看一次」，按示範本身也能再播、再停；「開始感應」在示範上面、不捲動就看得到，畫面上沒有清單。加上 `IAMREAL_RECORD_SENSE=<檔名>.webm` 時另外錄一段
