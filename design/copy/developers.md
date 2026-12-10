# 給開發者

「給開發者」那一頁，網址 `iamreal.tw/developers`，給想拿島民證明的公開資料做東西的開發者。每一頁的頁尾（`home.md`「頁尾」）連到這裡；導覽列不連。原則在 `docs/design/principles.md`：這是事實頁。

- 這一頁只講事實：公開了什麼、可以做什麼。對開發者的承諾只寫在 GitHub 上的開發者文件（`docs/developers.md`），這一頁不列承諾，連過去
- 稱呼用「你」
- 網址照正式網站寫（`iamreal.tw`、`data.iamreal.tw`）：這一頁講的是正式網站公開的東西，測試網站上也一樣。開發時用測試網站的資料網域，寫在開發者文件

下面第 1 到 4 段的順序就是頁面由上到下的順序。

## 出處

- 公開了什麼、可以做什麼：`docs/developers.md`「公開了什麼」「怎麼下載」「可以做什麼」「限制」
- 任何網站的頁面都讀得到資料網域的檔：ADR-0027（CORS 是 `Access-Control-Allow-Origin: *`）
- 島民證明的網址：ADR-0020；查詢頁：`docs/design/principles.md`「查詢頁」

## 1. 開頭

```
給開發者

證明紀錄、廢止清冊的存檔和宣告總覽都是公開的。任何人都可以用這些資料製作瀏覽器外掛、統計頁，或自己驗證證明紀錄，不需要申請或登入。
```

第一行是頁面的標題。

## 2. 公開了什麼

```
公開了什麼

島民證明
iamreal.tw/p/7K2Q9FM4XD
一張卡片現在宣告的帳號和上次過卡日。

查詢頁
iamreal.tw/threads/@alice
現在宣告了這個 Threads 帳號的卡片。

證明紀錄
data.iamreal.tw/proof-log/
每一次過卡寫入的紀錄和它的零知識證明，以及用來檢查紀錄有沒有被改過的雜湊清單和指紋檔。

廢止清冊的存檔
data.iamreal.tw/crl/
從內政部下載的每一份廢止清冊的原始檔。

宣告總覽
data.iamreal.tw/summary/
每天從證明紀錄算出一份，列出每張卡片宣告過的帳號和起訖日期，以及上次過卡日。

資料網域 data.iamreal.tw 的檔案，任何網站的頁面都可以在瀏覽器裡直接讀取。

證明紀錄和宣告總覽記錄的是一張卡片（以匿名編號區分）在哪一天宣告了哪一個帳號，不說明誰控制那個帳號。

證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 circuit 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 spec/record.md；每一份電路檢查的項目，列在 spec/proof-verification.md。你寫的程式讀取資料或重新驗證時，只接受能辨識的 circuit；遇到不能辨識的 circuit，不要把這一筆紀錄的證明當成已經驗證過。
```

- 每一項三行：名稱、網址、內容。網址用等寬字，不是連結（`/p/` 和 `/threads/` 是例子，資料網域的是目錄）
- 倒數第二段是開發者最容易誤會的事（原則 2），放在這一段：外掛顯示的東西不能說得比它多。完整的說法在開發者文件的「限制」
- 最後一段是寫死了就會算錯的事：拿公開資料做東西的程式容易假設每一筆紀錄都是同一種檢查。出處：`spec/record.md`「Fields」「Accepted circuits」、`spec/proof-verification.md`「Circuits and proving system」「What a proof guarantees」。只講現在的規則，不寫之後會加哪一種電路（#711）
- 「circuit」是欄位名稱，用等寬字
- 「spec/record.md」是連結，連到 `https://github.com/iamreal-tw/iamreal/blob/main/spec/record.md`
- 「spec/proof-verification.md」是連結，連到 `https://github.com/iamreal-tw/iamreal/blob/main/spec/proof-verification.md`

## 3. 可以做什麼

```
可以做什麼

瀏覽器外掛
最簡單的做法是在 Threads 的帳號旁邊放一個連結，連到查詢頁，不必下載任何資料。要直接顯示上次過卡日，可以每天下載一次宣告總覽，在自己的程式裡查；伺服器不會知道你查的是哪一個帳號。

統計頁
在自己網站的頁面裡直接讀取宣告總覽和證明紀錄，不需要架設伺服器。

獨立驗證
不想相信本網站算出的結果時，可以從證明紀錄自己重算。做法在「如何驗證證明紀錄」。
```

- 三項各有一個小標，寬的畫面上三欄並排
- 「如何驗證證明紀錄」是連結，連到 `/verify`

## 4. 開發者文件

```
開發者文件

對開發者的承諾、改動怎麼公布、下載和呈現時的建議，以及這些資料說明不了的事，都寫在 GitHub 上的開發者文件：docs/developers.md
```

- 「docs/developers.md」是連結，連到 `https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md`

## 連結被貼出去時的預覽

```
標題：給開發者
網站：島民證明 iamreal.tw
```

- 不寫摘要
- 分頁的標題是預覽的標題後面加「｜島民證明」：`給開發者｜島民證明`

## llms.txt

`iamreal.tw/llms.txt`，給 AI 程式助理讀的索引，格式照 https://llmstxt.org/ 。內容逐字照下面這一段，測試網站上也一樣。

```
# 島民證明 iamreal.tw

> 島民證明讓自然人憑證的持卡人，把一張卡片在 Threads 的名額公開宣告給一個帳號。任何人都能獨立驗證零知識證明，無須取得自然人憑證、公鑰或簽章。以現在的加密技術，從島民編號連不回卡片，靠的是卡片的 RSA 金鑰。證明紀錄、廢止清冊的存檔和每天的宣告總覽都公開在 data.iamreal.tw，任何人都可以下載這些檔案，自己重算每張卡片的現況。

證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 `circuit` 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 [spec/record.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/record.md)；每一份電路檢查的項目，列在 [spec/proof-verification.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/proof-verification.md)。你寫的程式讀取資料或重新驗證時，只接受能辨識的 `circuit`；遇到不能辨識的 `circuit`，不要把這一筆紀錄的證明當成已經驗證過。

## 給開發者

- [給開發者](https://iamreal.tw/developers)：網站上的介紹，公開了什麼、可以做什麼
- [開發者文件](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/docs/developers.md)：公開的網址和檔案、對開發者的承諾、怎麼下載、呈現時的建議、這些資料說明不了的事（繁體中文，Markdown）
- [規格](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/README.md)：紀錄的格式、紀錄規則、宣告總覽的唯一寫法（英文，Markdown）
```

- 開頭的摘要後面一段講 `circuit` 欄位，和頁面第 2 段最後一段同一件事：讀這個檔寫程式的 AI 程式助理，最容易寫死每一筆紀錄都是同一種檢查
- GitHub 上的文件連到原始的 Markdown（`raw.githubusercontent.com`），AI 程式助理不用解析 HTML
- 不做 OpenAPI、JSON Schema，介紹頁也不做 Markdown 版（#663）
