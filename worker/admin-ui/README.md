# 管理後台的瀏覽器程式

在 `worker/` 執行 `node --experimental-strip-types scripts/admin-assets.ts`，把這裡的程式與樣式打包成 `src/admin/account-assets.ts`、`src/admin/face-assets.ts` 與 `src/admin/arrangement-assets.ts`，和來源一起提交。加上 `--check` 只比對結果。部署建置也會比對。

資源由驗過身分的管理路徑送出。放進 Static Assets 會讓其他網域也拿得到，且請求不經過 Worker。共用導覽與樣式留在 `src/admin/frame.ts`、`src/admin/style.ts`，設計師後台獨立打包那兩個檔案。
