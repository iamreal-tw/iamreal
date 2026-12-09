# 證明亂數的提醒

以下說明適用於以 `iamrealnoir` 建置的 Noir 對照指令。Spartan2 的亂數提醒由 [#1341](https://github.com/iamreal-tw/iamreal/issues/1341) 追蹤。

證明紀錄的格式正確時，指令會在本次驗證的範圍內，逐筆比對證明中只由亂數決定的三個欄位。若同一欄位在多筆紀錄中的值相同，指令會在標準錯誤列出欄位名稱及這些紀錄的序號。

```text
iamreal-verify: warning: repeated proof randomness: Gemini in records 1, 3, 4
```

提醒不影響紀錄的有效性、指令的結束碼或 JSON 輸出。指令只在發現重複時輸出提醒。未發現重複也不代表亂數的品質良好。
