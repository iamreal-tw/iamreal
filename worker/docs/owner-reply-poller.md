# Threads 回覆排程

用本機替身檢查後端依回覆者的帳號套用設定、公開處置紀錄、權杖換新及隱藏回覆：

```sh
cd worker
node --experimental-strip-types --test --test-concurrency=1 test/owner-reply-poller.test.ts
```

## 啟用

在要啟用的 Worker 的「Variables and Secrets」把下列名稱設為 Secret。貼文編號、網址和隱藏模式是一般設定值，也用 Secret 類型保存，讓 Wrangler 重新部署時保留。 [Cloudflare 的部署設定](https://developers.cloudflare.com/workers/wrangler/configuration/#source-of-truth)

- `THREADS_OWNER_POST_IDS` 是官方帳號指定貼文的編號。多則用逗號分隔。
- `THREADS_OWNER_POST_URL` 是官網入口要連到的置頂貼文網址，格式為 `https://www.threads.com/@iamreal.tw/post/<代碼>`。設定時確認網址與輪詢的貼文編號指向同一則。
- `THREADS_OWNER_TOKEN` 是 Worker 的密鑰，內容為 JSON，包含 `access_token`（官方帳號的長期存取權杖）和 `expires_at`（到期的 ISO 8601 時間，含時區）。權杖至少需有 `threads_basic`、`threads_read_replies`。[Meta 的權杖文件](https://developers.facebook.com/documentation/threads/get-started/long-lived-tokens)
- `THREADS_OWNER_HIDE_REPLIES` 可設為 `none`（不隱藏）、`applied`（只隱藏已套用的回覆）或 `all`（隱藏所有已讀取的回覆，預設）。隱藏功能需 `threads_manage_replies`。 [Meta 的隱藏回覆文件](https://www.postman.com/meta/threads/request/34203612-b819fb2c-8315-461f-8f30-365f7a32d1b1)
- 貼文編號與權杖都設定後才會開始輪詢。測試網站省略這兩項。啟用前先核對官方貼文及權杖權限，並確認該環境的維護者通知信綁定已設定。

## 通知

權杖剩 30 天時開始嘗試換新，同一把權杖每小時最多嘗試一次。輪詢換新失敗、權杖剩不到 7 天、連續 3 輪讀取失敗或設定寫入失敗時，沿用寄給維護者的通知信綁定。相同狀況持續時每小時最多通知一次。若通知信無法寄出，可從 Worker 的 `threads_owner_reply_poll` 和 `threads_owner_reply_schedule_failed` 查到異常。隱藏失敗會記在 `threads_owner_reply_hide_failed`，下輪讀到仍未隱藏的回覆時重試。這些紀錄只含事件、異常種類或筆數。

若權杖到期或遭撤銷，由維護者重新授權，將新權杖及其到期時間寫入密鑰。下一輪排程會採用新權杖。
