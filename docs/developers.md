# 給開發者：島民證明的公開資料

這份文件寫給想利用島民證明公開資料的開發者，例如製作瀏覽器外掛、統計頁、進行研究，或自己獨立驗證證明紀錄。內容包括：公開了哪些網址和檔案、哪些可以放心寫進程式、怎麼下載比較好、可以做什麼、呈現時的建議，以及這些資料說明不了的事。

對開發者的承諾只寫在這一份。其他文件的說法和這一份不同時，以這一份為準。

格式的細節寫在 [`spec/`](../spec/README.md)（英文）。下面的欄位、路徑和英文名稱照規格原樣寫，每一項都連到規格的章節。用詞照 [`GLOSSARY.md`](../GLOSSARY.md)。

## 公開了什麼

### 兩種網址

| 網址 | 內容 |
|---|---|
| `https://iamreal.tw/p/<短編號>`，例如 `https://iamreal.tw/p/7K2Q9FM4XD` | 一張卡片的島民證明：這張卡片現在宣告的帳號和上次過卡日。短編號是匿名編號（`scoped_id`）的前 10 個字元（[`spec/scoped-id.md`](../spec/scoped-id.md#short-id)「Short ID」，ADR-0020） |
| `https://iamreal.tw/threads/@<帳號名稱>`，例如 `https://iamreal.tw/threads/@alice` | 查詢頁：現在宣告了這個 Threads 帳號的卡片，每一張連到它的島民證明 |

這兩種都是給人看的頁面。承諾的是網址，不是頁面的 HTML 和文字（見[承諾](#承諾)）。

### 資料網域的檔案

公開的檔案存放在 `https://data.iamreal.tw/`。這個網域的請求直接由儲存桶回應，下載不經過網站的伺服器（[ADR-0027](adr/0027-public-files-on-data-subdomain.md)）。任何網站的頁面都可以在瀏覽器裡用 `GET` 讀取這些檔案，回應帶 `Access-Control-Allow-Origin: *`。

| 路徑 | 內容 | 規格 |
|---|---|---|
| `proof-log/0000000000000000.jsonl`、`proof-log/0000000000000100.jsonl`…… | 證明紀錄的紀錄檔。每行一筆，每 100 筆存成一個檔案。檔名以 16 位數字表示這個檔案之前的筆數。以 G3 為例，一筆紀錄約 151 KB，寫滿一個檔案約 15 MB，其中大部分是以 base64 編碼的 Spartan2 零知識證明 | [`spec/record.md`](../spec/record.md#fields)「Fields」「The published proof log」及[電路表](../spec/proof-verification.md#circuits-and-proving-system) |
| `proof-log/hashes/<同樣的檔名>.txt` | 雜湊清單：每一個紀錄檔一份，列出每筆紀錄的雜湊 | [`spec/record.md`](../spec/record.md#the-published-proof-log)「The published proof log」 |
| `proof-log/fingerprints.jsonl` | 指紋檔：公布證明紀錄的每一天一行，`date`、`count`（到那一刻的筆數）、`fingerprint`、`redactions`（這次固定的遮蔽紀錄行數，只計入與已公布紀錄相符的前綴）、`redactions_hash`（遮蔽紀錄前 `redactions` 行位元組的 SHA-256 雜湊） | 同上 |
| `proof-log/redactions.jsonl` | 遮蔽紀錄：每次遮蔽或恢復，受影響的紀錄各加一行。如果證明紀錄尚未公布，伺服器會在首次公布該筆紀錄時，一併寫入對應的遮蔽與恢復紀錄 | 同上 |
| `crl/index.jsonl`、`crl/<SHA-256>.crl` | 清冊存檔：清冊鏡像從內政部下載到的每一份廢止清冊的原始檔（包括簽章不對、不能用的），和它們的索引 | [`spec/revocation-tree.md`](../spec/revocation-tree.md#archive-index)「Archive index」 |
| `summary/latest.jsonl` | 最新的一份宣告總覽 | [`spec/declaration-summary.md`](../spec/declaration-summary.md) |
| `summary/<日期>.jsonl`，例如 `summary/2026-11-30.jsonl` | 每一天的宣告總覽。保存最新一份往前 7 天內的日期；未能產生的日子沒有檔案 | 同上 |
| `account-owner-settings.jsonl` | 帳號擁有者的現行顯示設定 | [帳號擁有者的設定](#帳號擁有者的設定) |
| `face-map.jsonl` | 卡面對照檔：網站會顯示帳號的每張島民證明，各自顯示哪一張卡面 | [Face map](api/card-proof/public-files.md#face-map) |
| `faces/index.jsonl` | 公開的卡面清單 | [Reading the face list](api/card-proof/public-files.md#reading-the-face-list) |

紀錄檔、雜湊清單、指紋檔和遮蔽紀錄怎麼核對，寫在 [`spec/record.md`](../spec/record.md#the-published-proof-log)；從紀錄算出每張卡片現況的規則，寫在 [`spec/record-rules.md`](../spec/record-rules.md)。

### 宣告總覽

宣告總覽從證明紀錄算出，每天公布一份：一張卡片一行 JSON，列出這張卡片各次宣告的帳號和起訖日期。帳號已遮蔽時仍會列出起訖日期。下載整份宣告總覽後，即可在自己的程式內查詢未遮蔽的帳號。

```
{"scoped_id":"7K2Q9FM4XDM9S346Q3D25VT4F5V37E3S3E28JT97KB6CQ643D800","first":"2026-11-02","last_card_proof":"2026-11-28","accounts":{"threads":[{"username":"alice","from":"2026-11-02","to":null}]},"switch_count":{"threads":0}}
```

| 欄位 | 內容 |
|---|---|
| `scoped_id` | 這張卡片的匿名編號，52 個字元。前 10 個字元是短編號。網站和 app 的畫面上把匿名編號叫做「島民編號」，只顯示開頭的短編號 |
| `first` | 這張卡片第一筆有效紀錄的日期 |
| `last_card_proof` | 上次過卡日：這張卡片最後一筆有效紀錄的日期 |
| `accounts` | 每個平台各列出一組宣告期間，依宣告順序排列。`username` 是帳號名稱（不含 `@`）。`username` 為 `null` 表示該期間的帳號已遮蔽。`from` 是開始宣告的日期，`to` 是拿掉該帳號（包括停用島民證明）或更換帳號的日期。`to` 為 `null` 表示這張卡片在該平台仍宣告該帳號，即使帳號名稱已遮蔽 |
| `switch_count` | 這張島民證明在各平台改成別的帳號的累計次數。`switch_count` 與 `accounts` 列出的平台代號相同。即使島民證明已停用，`switch_count` 仍會列出各平台的累計次數。在該平台從未改成別的帳號時，次數為 `0` |

- 每一行照這張卡片第一筆有效紀錄的順序排。後來才第一次過卡的卡片加在最後面。
- 已停用島民證明的卡片也有一行，只是沒有 `to` 為 `null` 的帳號。
- 每一份宣告總覽，是從證明紀錄算到同一天指紋檔那一行的筆數為止的結果（[`spec/declaration-summary.md`](../spec/declaration-summary.md#the-summary-of-a-date)「The summary of a date」）。
- 偶爾會缺某一天：伺服器在隔天指紋檔的那一行寫好之前，都未能產生當天的宣告總覽時，指紋檔照樣多一行，那一天沒有 `summary/<日期>.jsonl`，`summary/latest.jsonl` 維持前一份。要最新的一份，請讀 `summary/latest.jsonl`。

若要查詢這張島民證明在 Threads 改成別的帳號的次數，請讀取 `switch_count.threads`。若 `accounts` 列有 `threads`，卻缺少 `switch_count` 或其中的 `threads`，表示資料不完整，不能視為 `0`。

停用島民證明後再填回原帳號，次數不變。改成別的帳號再改回原帳號，則算兩次。遮蔽或恢復帳號名稱，以及變更帳號擁有者的顯示設定，都不影響次數。請勿根據宣告期間的段數推算改成別的帳號的次數。從 `switch_count.threads` 也無法判斷帳號改過幾次名稱，或持卡人是誰。

### 帳號擁有者的設定

`account-owner-settings.jsonl` 列出目前生效的設定，每個平台帳號各占一行。每次變更設定時，伺服器都會重寫整份檔案。依帳號擁有者的要求恢復顯示時，伺服器會移除該帳號對應的那一行。資料網域只提供目前生效的設定。設定在網站生效時會更新檔案，快取最多保留 60 秒。儲存服務寫入失敗時會重試，資料網域的更新可能比查詢頁晚。請重新下載檔案以取得最新版本。

```json
{"platform":"threads","username":"alice","only":"7K2Q9FM4XDM9S346Q3D25VT4F5V37E3S3E28JT97KB6CQ643D800","date":"2026-12-06"}
```

| 欄位 | 內容 |
|---|---|
| `platform` | 平台代號，與宣告總覽的 `accounts` 鍵相同 |
| `username` | 帳號名稱，此欄一律是字串。Threads 帳號以小寫、不含 `@` 的名稱表示 |
| `only` | `null` 表示不顯示任何一張。指定一張時，是與宣告總覽 `scoped_id` 相同格式的完整匿名編號（52 個字元）。短編號可能重複 |
| `date` | 查詢頁公布的設定日期，台灣時間的 `YYYY-MM-DD` |

檔案以 UTF-8 編碼，依 `platform` 再依 `username` 按 ASCII 字元排序。每行依上表的順序寫四個欄位，使用緊湊的 JSON，標點之間不加空白，每行以 LF 結尾。沒有生效的設定時，檔案是空的。

套用設定時，請留意：

- **設定適用於整個帳號。** 設定之前和之後的宣告都適用。如果要列出一張卡片以前宣告過的帳號，請分別套用每個帳號的設定。
- **指定的卡片不再宣告這個帳號時，不要改為顯示其他卡片。** 設定會保留到帳號擁有者變更或取消為止。
- **指定不是身分認證。** `only` 只決定顯示哪一張，不代表帳號擁有者就是那張卡片的持卡人。
- **設定和遮蔽不同。** 設定不會改變證明紀錄和宣告總覽。依法遮蔽針對一張卡片宣告的一個帳號，會從證明紀錄和宣告總覽移除該帳號名稱。

`account-owner-settings.jsonl` 來自本網站的顯示設定，獨立驗證不使用它。宣告總覽仍依證明紀錄計算。你可以搭配兩份檔案，在自己的程式中篩選要顯示的島民證明。

## 承諾

<!-- 維護者：清單只在這裡。原有承諾和界線都還成立時，補清單不用改 ADR-0027。改一個項目的分級時，先改 ADR-0027，同一個 PR 更新這份文件。 -->

下面的承諾從 2026-12-24（正式網站上線那天）起生效。

| 級別 | 項目 |
|---|---|
| 不會變 | 島民證明的網址 `iamreal.tw/p/<短編號>`（ADR-0020） |
| 不會變 | 紀錄的格式，包括帳號在完整和已遮蔽時各自的寫法。遮蔽紀錄每一行的寫法。帳號的承諾、紀錄的雜湊和指紋的算法（`iamreal-account-v1`、`iamreal-record-v1`、`iamreal-fingerprint-v1`）；場合字串、匿名編號的算法、短編號、平台代號 |
| 不會變 | 雜湊清單、指紋檔、遮蔽紀錄和清冊存檔永久保存，已公布的內容保持原樣（ADR-0027） |
| 不會變 | 證明紀錄永久保存。帳號名稱預設永久公開。依法必須停止提供時，我們會遮蔽該帳號名稱。每次遮蔽或恢復都會寫入公開的遮蔽紀錄。遮蔽或恢復只改受影響帳號的寫法，紀錄的順序、雜湊和其他內容維持原樣（ADR-0027） |
| 改了會轉址，或新舊並存至少 6 個月 | 查詢頁的網址 `iamreal.tw/threads/@<帳號名稱>`：改了由伺服器轉址。資料網域的路徑 `proof-log/`、`crl/`、`summary/`：要搬移時，新舊兩處都保留至少 6 個月。帳號擁有者的設定檔 `account-owner-settings.jsonl`：更改路徑時會轉址或保留舊路徑至少 6 個月。若格式有不相容的改動，舊格式會繼續提供至少 6 個月 |
| 改了會轉址，或新舊並存至少 6 個月 | 相容承諾涵蓋整份 `face-map.jsonl`、[mini 卡面](#mini-卡面)的圖檔網址和撤圖規則，以及 `faces/index.jsonl` 的卡面代號 `code`、圖檔雜湊 `sha256`、取景 `crop`、署名 `credit`、署名連結 `credit_url` 與授權 `licence`。搬移路徑時，我們會提供可跨來源讀取的轉址，或讓新舊路徑並存至少 6 個月。格式有不相容的改動時，新舊格式並存至少 6 個月 |
| 只增加 | 平台表、遮蔽的原因表；紀錄規則（已經寫入的紀錄算出的結果不變；結果會不同的新規則從生效日起適用，ADR-0031）；宣告總覽的欄位 |
| 不承諾 | 所有頁面的 HTML 和文字；`/api/v1/*`（我們自己的網頁和 app 用的介面）；卡片狀態檔（`proof-log/card-state/`）；`faces/` 下的其他檔案及清單的其他欄位、資料網域上 `connection-log/`、`count-events/`、`count-totals/`、`feedback/` 底下的檔案、`card-proof-pauses.jsonl` 和 `display-stops.jsonl`；測試網站和測試的證明紀錄 |

這份文件沒有列出的網址和檔案，都不在承諾裡。

**相容期限不保證個別卡面永久可用。** 卡面停止提供後，持卡人無法再選用這張卡面。原本使用這張卡面的島民證明仍可繼續顯示這張卡面。卡面從清單移除、被禁止使用或失去授權時，新舊介面都立即適用[撤圖規則](#mini-卡面)，不等相容期限屆滿。

**唯一的例外是證明本身不再可信。** 電路或證明系統有漏洞、內政部的發證金鑰外洩，有人能大量產生合法的證明時，紀錄可能整批作廢，或換新的場合字串重來。重來時每張卡片會有新的匿名編號和短編號，舊的島民證明網址對不到卡片（ADR-0031，[`spec/scope.md`](../spec/scope.md#starting-over)「Starting over」）。

### 什麼算不相容

已經承諾的項目，如果改動後會讓照這份文件寫的程式讀錯或讀不到，就算不相容：

- 移除一個欄位、改變一個欄位的意思或寫法
- 更改紀錄或遮蔽紀錄的格式、宣告總覽既有欄位的寫法，或帳號的承諾、紀錄的雜湊和指紋的算法
- 搬走一個網址或路徑
- 移除一個平台代號

除了上面的例外，「不會變」的項目不會有不相容的改動。其他承諾的項目真的要改時，照下面「[改動怎麼公布](#改動怎麼公布)」處理。證明紀錄、雜湊清單、指紋檔、遮蔽紀錄和清冊存檔永遠照常公布。

### 不另外通知的新增項目

下面這些改動不算不相容，我們不會另外預告，你的程式要能照常運作：

- 宣告總覽多一個欄位：它的唯一寫法跟著多一個欄位。請照欄位名稱讀，不要照位置讀
- 卡面對照檔或公開的卡面清單增加欄位
- 平台表多一個平台：紀錄的帳號清單和宣告總覽的 `accounts`、`switch_count` 會出現新的平台代號
- 資料網域多一個檔案或目錄

**請略過不認得的欄位和不認得的平台代號**，不要因為多了一個欄位就把整行當成錯誤。

新的紀錄規則也不算不相容：結果和舊規則相同時往回套用，結果會不同時從生效日起適用（ADR-0031）。紀錄規則每次改動，我們都會在島民證明 Discord 的[公告頻道](https://discord.gg/7w2YkEdpFg)發布消息；有生效日時，也會在網站上公告生效日。

## 改動怎麼公布

上線之後，對「不會變」以外的承諾項目做不相容的改動時：

- **轉址，或新舊並存至少 6 個月。** 查詢頁的網址改了由伺服器轉址。其他的新格式發布在新的路徑，或帶新的版本標記（例如 `-v2`）；舊的格式照常產生至少 6 個月。
- **事先在 Discord 預告。** 預告發布在島民證明 Discord 的[公告頻道](https://discord.gg/7w2YkEdpFg)，其他公告也發布在那裡。加入島民證明的 Discord 後，把這個頻道的通知設成「所有訊息」，就會收到預告。
- **寫進這份文件的改動紀錄。** 每一次修改承諾，我們都會在最下面的[改動紀錄](#改動紀錄)寫上日期和修改的內容。

## 怎麼下載

- **更新的時間。** 每天台灣時間午夜過後，伺服器公布到那一刻為止的證明紀錄：還沒寫滿的最後一個紀錄檔、它的雜湊清單、指紋檔的新一行，接著寫當天的宣告總覽。紀錄檔一寫滿 100 筆，伺服器就會公布該檔案。例行更新可在每天公布後下載。已公布的紀錄在遮蔽或恢復時更新。對尚未公布的紀錄，伺服器會在首次公布該筆紀錄時依序寫出每一次遮蔽和恢復。
- **下載宣告總覽。** 最新的正式資料在 [https://data.iamreal.tw/summary/latest.jsonl](https://data.iamreal.tw/summary/latest.jsonl)。
- **用 ETag。** 每個檔案都帶 `ETag`。再次下載時帶上 `If-None-Match`，內容沒有變時會收到 `304`，不必重新下載。以下用 curl 下載測試資料：

  ```sh
  curl -sS --etag-compare etag.txt --etag-save etag.txt \
    -o latest.jsonl https://test-data.iamreal.tw/summary/latest.jsonl
  ```

  第一次執行時下載整份檔案；之後內容沒有變時會收到 `304`，`latest.jsonl` 不會被改動。
- **快取的時間。** 每天會更新的檔案（最後一個紀錄檔、指紋檔、宣告總覽、清冊存檔的索引）快取 60 秒；寫滿的紀錄檔快取 1 小時。寫滿的雜湊清單和清冊的原始檔可以長期快取。
- **更新本機的紀錄。** 下載新增的紀錄檔，更新上次下載時還沒寫滿的紀錄檔。請同時重新下載遮蔽紀錄，依新增各行的 `seq` 更新受影響的紀錄檔。可依指紋檔最後一行的 `count` 判斷下載範圍（[`spec/record.md`](../spec/record.md#the-published-proof-log)「The published proof log」）。
- **請求太多時。** 同一個網路送出的請求太多時，本網站的頁面（島民證明、查詢頁）會回 `429`。收到 `429` 時，請等 `Retry-After` 標頭寫的秒數再送；沒有這個標頭時，至少等 10 秒。資料網域的 `proof-log/`、`crl/`、`summary/` 目前不在這個上限裡。
- **不用留聯絡方式。** 讀這些公開的檔案不需要登入或註冊，也不要求在 `User-Agent` 寫你的聯絡方式。
- **重新下載帳號擁有者的設定。** `account-owner-settings.jsonl` 隨設定變更而更新，快取 60 秒。需要最新設定時，請重新下載。
- **開發時用測試網站。** 測試網站的資料網域是 `https://test-data.iamreal.tw/`，檔案的路徑和正式網站相同；它的島民證明和查詢頁在 `https://test.iamreal.tw/`。測試的證明紀錄隨時可能整份清空，不要把測試網站的資料當成正式的資料。清空之後，`summary/latest.jsonl` 到下一個台灣午夜之前還是清空前的內容。

## 可以做什麼

### 瀏覽器外掛

最簡單的做法不必下載任何資料：在 Threads 的帳號旁邊放一個連結，連到查詢頁，例如 `https://iamreal.tw/threads/@alice`。

若要在帳號旁顯示上次過卡日，可以每天下載一次宣告總覽，再搭配帳號擁有者最新的設定，在自己的程式裡比對。查的是哪個帳號只在你的程式裡，伺服器不會知道。下面以測試網站為例，從最新一份宣告總覽中找出當時仍宣告 Threads 帳號 `@alice` 的島民證明，再依帳號擁有者的設定篩選，印出每張島民證明的網址、上次過卡日及在 Threads 改成別的帳號的累計次數。

```js
const container = globalThis.document?.getElementById("cards");
container?.replaceChildren();
const data = "https://test-data.iamreal.tw";
async function download(path) {
  const response = await fetch(`${data}/${path}`, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}
const [summary, ownerSettings] = await Promise.all([
  download("summary/latest.jsonl"),
  download("account-owner-settings.jsonl"),
]);

function cardsToDisplay(summary, ownerSettings, platform, username) {
  const owner = ownerSettings.split("\n").filter(Boolean).map((line) => JSON.parse(line))
    .find((row) => row.platform === platform && row.username === username);
  if (owner?.only === null) return [];

  return summary.split("\n").filter(Boolean).map((line) => JSON.parse(line))
    .filter((card) =>
      (owner === undefined || card.scoped_id === owner.only) &&
      (card.accounts[platform] ?? []).some((span) => span.username === username && span.to === null)
    );
}

const visible = cardsToDisplay(summary, ownerSettings, "threads", "alice");
for (const card of visible) {
  const shortId = card.scoped_id.slice(0, 10);
  const switches = card.switch_count?.threads;
  if (!Number.isSafeInteger(switches) || switches < 0) throw new Error("Invalid or missing switch_count.threads");
  console.log(`https://test.iamreal.tw/p/${shortId}`, card.last_card_proof, switches);
}
```

- 帳號名稱不含 `@`。宣告總覽裡 Threads 的帳號名稱一律是小寫，查之前先轉成小寫（[`spec/scope.md`](../spec/scope.md#the-username-format)「The `username` format」）。
- 用完整的 `scoped_id` 分辨卡片。短編號可能重複，只用在網址裡：短編號對到兩張以上的卡片時，島民證明的網址會列出全部。
- 帳號擁有者未設定時，可能有兩張以上的島民證明符合條件。請照實顯示每一張。

### mini 卡面

mini 卡面是卡面的一部分，縮小後不畫字和 logo，可以在 Threads 留言旁標示帳號有島民證明。

你可以一次下載整份卡面對照檔（`face-map.jsonl`），在本機用完整的 `scoped_id` 查出每張島民證明所用的卡面。檔案只列出產生當時網站會顯示帳號的島民證明。網站自行繪圖時，`face` 為 `null`。伺服器每天在台灣時間午夜過後嘗試寫入宣告總覽，接著另行更新對照檔。對照檔第一行的 `as_of` 是伺服器讀取資料以產生這份檔案的時間（UTC）。網站只提供最新一份。新檔未寫入時，網站仍提供前一份。寫入或核對失敗時，伺服器會重試。換卡面不會寫入證明紀錄，獨立驗證也不使用對照檔。

四份檔案各自更新。請先依最新的宣告總覽和帳號擁有者的設定決定哪些島民證明可以顯示，再依最新的對照檔和[卡面清單](https://data.iamreal.tw/faces/index.jsonl)選圖。每次更新都要以新檔整份取代舊檔，即使新檔是空的，或對照檔只有第一行。無法取得總覽或設定時，請暫停顯示個別島民證明。

以下範例接續上例，使用同一批資料為 `@alice` 建立連結。請在網頁中準備一個 `<div id="cards"></div>`，每次更新時依序執行兩段程式，開始下載前先清除上次的顯示結果。請等本次更新完成後再開始下一次更新。比對其他帳號時可重用這四份檔案。

```js
const site = "https://test.iamreal.tw";
const rows = text => text.split("\n").filter(Boolean).map(line => JSON.parse(line));
const [mapText, listText] = await Promise.all([
  download("face-map.jsonl").catch(() => ""),
  download("faces/index.jsonl").catch(() => ""),
]);
const [, ...entries] = rows(mapText);
const codes = new Map(entries.map(row => [row.scoped_id, row.face]));
const faces = new Map(rows(listText).map(face => [face.code, face]));

for (const card of visible) {
  const link = document.createElement("a");
  link.href = site + "/p/" + card.scoped_id.slice(0, 10);
  link.textContent = "上次用自然人憑證簽署：" + card.last_card_proof;
  container.append(link);
  const code = codes.get(card.scoped_id);
  const face = code && faces.get(code);
  if (!face || !["repository", "face-terms", "iamreal-only"].includes(face.licence)) continue;
  const crop = face.crop === undefined ? "" : "." + face.crop;
  const image = new Image();
  image.alt = "";
  image.referrerPolicy = "no-referrer";
  image.onload = () => link.append(image, " " + face.credit);
  image.src = site + "/face-img/" + face.sha256 + ".small" + crop + ".png";
}
```

請從提供島民證明頁面的網站下載 mini 卡面的圖檔。清單有 `crop` 時，網址以 `.small.<crop>.png` 結尾，省略這個欄位時才使用預設取景 `.small.png`。顯示設計師投稿的卡面時，請標示署名、連回該張島民證明，並遵守[卡面投稿及授權條款](../design/face-terms.md#外部服務)的用途限制。官方卡面適用 Apache License 2.0，不受這些條件限制，請見[官方卡面](../design/face-terms.md#官方卡面)。

- **只顯示文字的情形。** 對照檔沒有這張島民證明、`face` 為 `null`、清單沒有這個代號、授權不明，或暫時無法下載對照檔、清單或圖檔時，請保留文字連結。不要用舊圖或自行選圖。只有最新的對照檔和清單都列出可用的替代卡面時，才顯示替代圖。
- **撤圖。** 清單每張卡面一行。停止提供的卡面仍在清單上，禁止使用時立即移除。對照檔和清單快取 60 秒，mini 卡面的圖檔最多快取 1 天。清單移除卡面時，請立即停止顯示並刪除自行保存的圖檔，不必等隔天的對照檔。其他卡面仍使用相同圖檔時，本網站會保留共用圖檔，只有仍在清單上的卡面可依各自的取景和授權使用。圖檔仍能下載，不代表原卡面仍可顯示。官方卡面適用 Apache License 2.0，從清單移除後，仍適用這項授權。顯示島民證明時，官方卡面也請依上述規則撤圖；用於其他用途時，不受撤圖規則限制。

### 統計頁

宣告總覽和證明紀錄可以在任何網站的頁面裡直接讀，不需要自己的伺服器。一份宣告總覽與同一天指紋檔那一行的筆數一致，統計的數字可以註明是哪一天、到第幾筆為止。

### 獨立驗證

你可以下載公開的證明紀錄、遮蔽紀錄及清冊存檔，從第 1 筆紀錄起重算證明紀錄的指紋。請依[安裝說明](../cmd/iamreal-verify/README.md#安裝)建置 `iamreal-verify` 與 `spartan-verify` 並準備驗證金鑰。每筆紀錄的 `circuit` 欄位對應[電路表](../spec/proof-verification.md#circuits-and-proving-system)的一列，該列記錄可重建驗證金鑰的提交（commit）；即使程式庫目前的電路原始碼已與紀錄所使用的電路不同，仍可依該提交重建驗證金鑰。重建時需要完整的 clone，因為淺層 clone 缺少較早的提交。準備好驗證金鑰後，請依[下載與驗證說明](../cmd/iamreal-verify/README.md#下載)選擇正式或測試的證明紀錄。驗證工具會驗證廢止清冊的簽章、重建清冊索引、使用 Spartan2 驗證每筆紀錄的零知識證明，並依紀錄規則算出各張卡片的現況。

獨立驗證會回報每筆紀錄有效、無效（附代碼），或有效且某個平台的帳號已遮蔽。已遮蔽的名額種類取自遮蔽紀錄。遮蔽紀錄與紀錄檔不一致，或已公布的遮蔽紀錄雜湊與指紋檔不符時，驗證工具會回報 `redactions`。

若只要核對某一份清冊的樹根，請依[清冊索引的核對步驟](../crl/README.md#核對公布的清冊索引)下載原檔並重算。從資料網域完整驗證時，若對應日期的宣告總覽已公布，驗證工具也會[比對宣告總覽](../cmd/iamreal-verify/README.md#宣告總覽)。

## 呈現的建議

下面是建議，不是使用條款。照著做，你的程式就不會說得比證明紀錄多。

- **個別島民證明的顯示。** 請套用[帳號擁有者的設定](#帳號擁有者的設定)。帳號擁有者可以從自己的 Threads 帳號私訊 `@iamreal.tw`，請求不顯示任何一張，或只顯示指定的一張。若你的服務收到停止顯示的請求，請自行處理。
- **使用最新的公開資料。** 請以最新版本的公開資料為準。某張卡片的宣告已遮蔽時，請停止顯示該宣告的帳號名稱。
- **顯示上次過卡日。** 上次過卡是 12 天前還是 400 天前，差別很大。證明紀錄只有日期，看不出那張自然人憑證現在還有沒有效。
- **連到島民證明或查詢頁。** 讓看的人自己看事實和日期，也能檢查帳號的個人檔案上有沒有這張島民證明的連結。
- **不寫「已驗證」「真人」。** 證明紀錄說的是一張台灣國民的自然人憑證宣告了這個帳號，不是這個帳號背後是真人，也不是帳號擁有者就是持卡人。可以照實寫，例如「有自然人憑證持卡人宣告了 Threads 的 @alice」。
- **不合併日期。** 一個帳號被兩張以上的卡片宣告時，分別顯示每一張的上次過卡日，不要算出整個帳號的「最近一次過卡」：否則任何人拿一張卡片宣告這個帳號，就能讓它看起來很新。
- **不只看張數下判斷。** 本網站無法阻止有人宣告別人的帳號，張數不代表支持或連署。

理由：本網站的頁面提供事實和日期，判斷留給看的人（[`docs/design/principles.md`](design/principles.md)「不下結論」）。一旦畫面替看的人下了結論，被收買的名額也會得到同樣的標記。

## 限制

- **證明紀錄記載哪一張卡片在哪一天做出宣告。** 未遮蔽的帳號會列出名稱，從紀錄無法查出誰控制該帳號。本網站無法阻止有人宣告別人的帳號。
- **先前下載的紀錄仍保有帳號名稱。** 若在遮蔽前已下載受影響的完整紀錄，仍可使用其中的帳號名稱和 `salt` 核對原本的帳號。
- **帳號擁有者承不承認，要看連回。** 宣告是持卡人單方面的。帳號擁有者把島民證明的連結放在自己的個人檔案上，才表示他承認這張島民證明；本網站不確認這件事，請讓看的人自己檢查。
- **一張卡片宣告的帳號，不代表屬於同一個人。** 宣告只涵蓋列出的帳號，不延伸到其他平台上同名的帳號。
- **短編號可能重複。** 短編號只有 10 個字元，兩張卡片的短編號可能相同。分辨卡片請用完整的 `scoped_id`。

## 改動紀錄

| 日期 | 改了什麼 |
|---|---|
| 2026-11-30 | 第一版草稿 |
| 2026-12-24 | 定案，正式網站上線當天生效 |
