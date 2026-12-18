# 6. Cloudflare

```
Cloudflare 代管本網站及設計師後台，看得到所有連線，資料可能存放在台灣以外。Cloudflare 依它的隱私權政策保存內部紀錄，期限由 Cloudflare 決定。Cloudflare 後台供我們查閱的是抽樣資料。

我們透過 GitHub Actions 將公開的證明紀錄、帳號顯示設定檔和廢止清冊存檔複製至 Amazon Web Services（AWS）。正式網站的副本自上線起保存。回饋的其他保存位置見下方「送回饋時，誰會看到我提供的資料？」。
```

「它的隱私權政策」連到 https://www.cloudflare.com/privacypolicy/ 。架構見 ADR-0023；儲存的位置不能固定在亞洲，見[整個後台放在 Cloudflare 上，有哪些元件可用、各有什麼限制](https://github.com/iamreal-tw/iamreal/issues/6)。

依據：[公開資料的異地副本（ADR-0033）](../../../docs/adr/0033-off-site-copy-of-proof-log-and-crl-archive.md)、[副本的 AWS](../../../worker/docs/offsite-copy.md)。
