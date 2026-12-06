# 審核件數

要檢查兩個 Worker 的界線，可在 `studio/` 執行 `node --experimental-strip-types --test --test-concurrency=1 test/review.test.ts`。這個測試透過本機的 Worker 送表單，檢查上報的欄位、件數和上報失敗時的原本回應。

上報共用上架的 `BACK_END` 綁定。待審件數與提醒信有沒有寄過無關。相容欄位 `registrations` 固定是 0，`works` 是待審作品總量。後端記收到的時間；上報失敗時，總覽保留先前收到的件數，下一次成功才覆寫。

撤回和停用帳號不觸發上報。這些變動反映在下一次成功送出的件數。
