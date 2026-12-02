# 6. Cloudflare

```
本網站整個託管在 Cloudflare 上：伺服器的程式在 Cloudflare 的機器上執行，頁面、證明紀錄、連線紀錄和回饋也都存放在 Cloudflare 的機器上，沒有其他的主機。回饋的內容可能另外保存在我們的信箱（Gmail）、維護者的電腦和 Anthropic 的系統中，見下方「回饋」。

· Cloudflare 看得到所有連線。Cloudflare 的後台提供我們查閱的是抽樣的連線資料。Cloudflare 內部的紀錄，依照它的隱私權政策保存，保存多久，連維護者也無法控制。
· Cloudflare 的機房遍布世界各地，資料的存放位置可能在台灣以外。
```

「它的隱私權政策」連到 https://www.cloudflare.com/privacypolicy/ 。架構見 ADR-0023；儲存的位置不能固定在亞洲，見[整個後台放在 Cloudflare 上，有哪些元件可用、各有什麼限制](https://github.com/iamreal-tw/iamreal/issues/6)。
