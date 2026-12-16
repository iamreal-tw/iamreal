# 用島民證明開發服務

`/developers` 從每一頁的頁尾進入。先讓開發者看有哪些應用，再提供查詢和下載的網址。對開發者的承諾只寫在 `docs/developers.md`。這是事實頁，原則見 `docs/design/principles.md`。測試網站也列正式網站的網址。

## 1. 開頭

```
用島民證明開發服務

島民證明的資料是公開的，任何人都可以下載、分析，或用來開發自己的服務。不需要申請 API Key，也不需要註冊或登入。
```

## 2. 你可以做什麼？

```
你可以做什麼？

瀏覽器外掛
瀏覽 Threads 的貼文和留言時，在帳號旁邊顯示島民證明的連結，以及上次用自然人憑證簽署的日期。

留言區分析工具
輸入一則 Threads 貼文的網址，分析參與討論的帳號中，有多少個有島民證明、占多少比例。你也可以比較不同貼文的留言區。留言資料需要由你另外取得。

統計網站
追蹤每天新增的島民證明數量、定期更新島民證明的比例，以及長期的變化趨勢。

獨立驗證服務
自行下載並驗證每一筆證明紀錄，建立獨立的查詢網站，讓使用者不必依賴本網站提供的查詢結果。
```

桌機兩欄兩列，手機一欄。每一項是開發者可以做的服務。資料的來源和限制見 `docs/developers.md`「可以做什麼」「呈現的建議」「限制」。

## 3. 如何取得資料？

```
如何取得資料？

直接連到查詢頁
如果只需要提供查詢功能，不必下載任何資料。把 Threads 帳號放在下面的網址中即可。
https://iamreal.tw/threads/@alice

下載宣告總覽
本網站通常每天更新一次宣告總覽。你可以查到每張卡片曾經對應的帳號、各帳號的起訖日期，以及上次用自然人憑證簽署的日期。已遮蔽的帳號只列出起訖日期。
開發時可以先下載測試資料。測試資料隨時可能清空。
https://test-data.iamreal.tw/summary/latest.jsonl
正式資料網址（公布後可下載）
https://data.iamreal.tw/summary/latest.jsonl
下載後就能在自己的程式裡查詢，不必為每個帳號向本網站發送請求。如果要顯示個別帳號的島民證明，請一併套用帳號擁有者的顯示設定。

下載完整的證明紀錄
如果你想自行驗證島民證明，也可以下載完整的證明紀錄、零知識證明和自然人憑證廢止清冊的存檔。
如何驗證證明紀錄
```

- 查詢頁網址是例子，用等寬字。測試資料直接連到檔案，正式資料網址用純文字。資料格式和顯示設定見 `docs/developers.md`「公開了什麼」。
- 「如何驗證證明紀錄」是連結，連到 `/verify`

## 4. 開始開發

```
開始開發

完整的資料格式、下載方式、程式範例及我們對開發者的承諾，請見開發者文件。

如果你使用 AI 程式開發工具，也可以複製下面的提示詞，再告訴它你想做什麼。

請先閱讀 https://iamreal.tw/llms.txt 和其中的開發者文件，了解島民證明的公開資料、使用方式及注意事項，再協助我開發以下服務：

複製提示詞
```

- 「開發者文件」是連結，連到 `https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md`
- 全頁只有這一個複製按鈕，複製上面一整段提示詞。按了之後按鈕寫「已複製」。瀏覽器未提供剪貼簿 API 或未執行程式時不顯示按鈕，仍可選取提示詞。

## 連結被貼出去時的預覽

```
標題：用島民證明開發服務
網站：島民證明 iamreal.tw
```

- 不寫摘要
- 分頁的標題是預覽的標題後面加「｜島民證明」：`用島民證明開發服務｜島民證明`

## llms.txt

`iamreal.tw/llms.txt`，給 AI 程式助理讀的索引，格式照 https://llmstxt.org/ 。內容逐字照下面這一段，測試網站上也一樣。

```
# 島民證明 iamreal.tw

> 島民證明讓自然人憑證的持卡人，把一張卡片在 Threads 的名額公開宣告給一個帳號，並用零知識證明保護持卡人的身分。證明紀錄、廢止清冊的存檔和每天的宣告總覽都公開在 data.iamreal.tw，任何人都可以下載這些檔案，自己重算每張卡片的現況。

證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 `circuit` 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 [spec/record.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/record.md)；每一份電路檢查的項目，列在 [spec/proof-verification.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/proof-verification.md)。你寫的程式讀取資料或重新驗證時，只接受能辨識的 `circuit`；遇到不能辨識的 `circuit`，不要把這一筆紀錄的證明當成已經驗證過。

## 給開發者

- [給開發者](https://iamreal.tw/developers)：網站上的介紹，公開了什麼、可以做什麼
- [開發者文件](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/docs/developers.md)：公開的網址和檔案、對開發者的承諾、怎麼下載、呈現時的建議、這些資料說明不了的事（繁體中文，Markdown）
- [規格](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/README.md)：紀錄的格式、紀錄規則、宣告總覽的唯一寫法（英文，Markdown）
```

- 開頭的摘要後面一段講 `circuit` 欄位：讀這個檔寫程式的 AI 程式助理，最容易寫死每一筆紀錄都是同一種檢查
- GitHub 上的文件連到原始的 Markdown（`raw.githubusercontent.com`），AI 程式助理不用解析 HTML
- 不做 OpenAPI、JSON Schema，介紹頁也不做 Markdown 版（#663）
