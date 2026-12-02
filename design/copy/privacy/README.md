# 隱私權說明

「隱私權說明」那一頁，網址 `iamreal.tw/privacy`。每一頁的頁尾連到這裡（`home.md`「頁尾」）。原則在 `docs/design/principles.md`，尤其是第 3 條「不說得比實際多」：只寫做得到的事，做不到的照實寫。

- 隱私權說明是對外的承諾。後端記什麼、留多久、用到哪些業者改了，隱私權說明在同一個 PR 裡改
- 稱呼用「你」；主詞照 `docs/design/principles.md`「文字的寫法」：系統自動做的事寫「本網站」「網站與 App」「伺服器」，經營的人做的承諾寫「我們」，連經營的人也做不到的事寫「維護者」
- 「蒐集」「處理」「利用」「當事人」照個資法第 2 條的定義用（同一節）
- 一律寫「自然人憑證」，不簡稱「憑證」
- 每一段的小標（檔案的第一行，編號除外）是頁面上的小標，程式碼區塊是那一段的文字；空一行是分段，「·」開頭是條列

例子裡的 `@alice` 是會換掉的值，其餘是固定的文字。

## 改哪一段，就只改那個檔

一段一個檔，檔名是段的編號和主題。頁面的程式也是一段一個檔，檔名相同：`worker/src/pages/privacy/`。改一段的字，改這裡的檔和那裡同名的檔，再改「最後修改」的日期（下一節）；別段的檔不動。改不同段的兩個 PR，共同的只有日期那一行。其他文件寫「`privacy/` 第 5 段」，指的是編號 05 的檔。

要加一段、刪一段或換順序，後面各段的編號都會變，一起改的有：

- 這裡和 `worker/src/pages/privacy/` 的檔名、檔案第一行的編號，下面的「順序」和六個告知事項的段號
- `worker/src/pages/privacy.ts` 的順序，`worker/test/privacy-page.test.ts` 裡的段數和段號
- 其他文件和程式的註解裡寫的「第 N 段」

「你的權利，和本說明的修改」的「修改紀錄」連到這個目錄在 GitHub 上的紀錄。拆成一段一個檔（2026-12-02，[#858](https://github.com/iamreal-tw/iamreal/issues/858)）以前的紀錄，在[原本那一個檔的紀錄](https://github.com/iamreal-tw/iamreal/commits/main/design/copy/privacy.md)。

## 最後修改

```
最後修改：2026-12-02
```

這個目錄最後一次合併進 `main` 的日期。在這個目錄裡，日期只寫在這一行，`01-opening.md` 寫 `〈最後修改〉` 的地方就是放這一行。改日期時，`worker/src/pages/privacy.ts` 的 `UPDATED` 一起改。兩個 PR 改成不同的日期而衝突時，留比較晚的那一個。

## 順序

第 1 到 16 段的順序就是頁面由上到下的順序：

1. [開頭](01-opening.md)
2. [重點摘要](02-summary.md)
3. [持卡人：保存在你裝置上的資料](03-on-your-device.md)
4. [持卡人：送出並公開的資料](04-sent-and-public.md)
5. [連線紀錄](05-connection-log.md)
6. [Cloudflare](06-cloudflare.md)
7. [Cookie 和使用統計](07-cookies-and-counts.md)
8. [訪客：瀏覽島民證明時](08-visitors.md)
9. [帳號主人：如果有人宣告了你的帳號](09-account-owners.md)
10. [為什麼無法刪除宣告](10-why-not-deleted.md)
11. [我們不蒐集的資料](11-not-collected.md)
12. [回饋](12-feedback.md)
13. [其他看得到資料的對象](13-others-who-see.md)
14. [保存期限](14-retention.md)
15. [你的權利，和本說明的修改](15-your-rights.md)
16. [設計師的帳號](16-designers.md)

個資法第 8 條第 1 項的六個告知事項（`docs/design/writing-reference.md`）在這幾段：名稱在第 1 段；蒐集之目的在第 1、5、7、12、16 段；個人資料之類別在第 3、4、5、7、11、12、16 段；利用之期間、地區、對象及方式在第 4 到 8 段、第 12 到 14 段、第 16 段；權利和行使的方式、不提供的影響在第 15 段。
