# 管理後台的瀏覽器程式

在 `worker/` 執行 `node --experimental-strip-types scripts/admin-assets.ts`，把這裡的程式與樣式打包成 `src/admin/` 的 `*-assets.ts`，和來源一起提交。加上 `--check` 只比對結果。部署建置也會比對。

資源由驗過身分的管理路徑送出。放進 Static Assets 會讓其他網域也拿得到，且請求不經過 Worker。頁面寫的資源網址帶 `?v=` 和內容的雜湊（`src/admin/assets.ts`），瀏覽器一直留著，切頁時不再下載；內容改了網址就跟著改。其他版本回 400，不回目前的內容：舊頁面拿到新版的程式可能對不上它的 HTML，回 400 讓維護者重新整理就好（#1860）。HTML 照舊不留。共用導覽與樣式留在 `src/admin/frame.tsx`、`src/admin/style.ts`，設計師後台獨立打包這些檔案。

同一支程式也把這裡的頁面、外框和它們用到的共用元件（`design/ui/`）的 Tailwind class 編成 `src/admin/utilities.ts`，接在 `/admin/admin.css` 的後面；各頁的 `app.css` 只放頁面自己的樣式。
