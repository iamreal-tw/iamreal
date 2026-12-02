# 帶真的證明的水啦：後端測試的資料

給 `worker/test/likes-real.test.ts` 用：兩份廢止清冊、四聲水啦的請求，每一聲都帶真的證明；另外有一份不是水啦的證明，卡片簽的是宣告碼。發證金鑰和卡片金鑰都是當場產生的拋棄式金鑰，私鑰沒有留下；憑證和清冊是合成的。**沒有任何真實憑證或清冊的內容，也不是測試網站收到的水啦。** 兩把發證金鑰只在測試裡注入 Worker 的測試建置（`worker/test/build.ts`）；部署的 Worker 不認得它們。

| 檔案 | 內容 |
|---|---|
| `crl/` | 兩份清冊，測試由假的內政部伺服器提供給鏡像 |
| `issuer-G2.der`、`issuer-G3.der` | 兩把測試用發證金鑰的公鑰（SubjectPublicKeyInfo）。同一把金鑰簽卡片的憑證和清冊 |
| `likes.json` | 四聲水啦和一份簽了宣告碼的證明：後端的時鐘（台灣時間）、題目的 16 個亂數位元組、是哪一張卡片、哪一張卡面、卡片簽的是不是宣告碼（`declaration`）、送出的內容（`POST /api/v1/likes` 的請求，`docs/api/likes.md`） |
| `circuits-commit` | 產生測試資料時這個程式庫的提交 |
| `generate.go` | 產生上面這些檔案的程式 |

## 清冊

| 檔案 | 金鑰 | 清冊編號 | 清冊日期 |
|---|---|---|---|
| `A-G2.crl` | G2 | 2026121005 | 2026-12-10 |
| `B-G3.crl` | G3 | 2026121005 | 2026-12-10 |

資料裡有兩張卡片，每把發證金鑰各一張，兩張的序號都不在清冊裡。

## 水啦

題目由後端發：測試把後端的亂數來源換成 `likes.json` 裡的 16 個位元組，後端發出的題目就是證明當初用的那一個。

場合是測試的水啦場合，每張卡面一個（`spec/scope.md`「Like scopes」）：`iamreal-test:like-blue-magpie:0`、`iamreal-test:like-leopard-cat:0`。

| | 時間 | 卡片 | 卡面 |
|---|---|---|---|
| 1 | 2026-12-10 10:00 | G2 的卡 | `blue-magpie` |
| 2 | 2026-12-10 10:05 | G2 的卡 | `leopard-cat` |
| 3 | 2026-12-11 09:00 | G2 的卡 | `blue-magpie` |
| 4 | 2026-12-10 10:10 | G3 的卡 | `blue-magpie` |
| 5 | 2026-12-10 10:15 | G3 的卡 | `leopard-cat`，卡片簽的第二段字是空清單的宣告碼，不是水啦碼 |

G2 的卡對兩張卡面各喊一聲：第 1、2 聲是同一張卡片，匿名編號不同。第 3 聲是它隔天對第一張卡面再喊一次，匿名編號和第 1 聲相同。第 5 份證明用宣告碼當最後一個公開輸入時驗得過；當成水啦送出時，後端用自己算的水啦碼驗，回 `proof`。測試照自己要的順序送出，不照這張表的順序。

## 怎麼產生的

需要 `circuits/` 的測試程式（`tests/lib/`）和公布的電路檔（`web/circuits/`）、`bb` 6.0.0、放 2^18 個點 `bn254_g1.dat` 的通用參數目錄（`bb prove` 要用）。在程式庫的根目錄：

```
pnpm install
bb=$(circuits/find-bb.sh)
go run ./cmd/iamreal-verify/testdata/like-proofs/generate.go -bb "$bb" -crs <通用參數目錄>
```

證明由 `cmd/iamreal-verify/testdata/make-proofs.mjs` 做（同一支程式，見上一層的 `README.md`）：收到 `like` 是 `true` 的一筆時，它照 `spec/like.md` 算水啦碼，讓卡片簽那一筆自己的場合字串和水啦碼，不寫任何東西到 `circuits/`、`web/circuits/` 裡。`generate.go` 確認 `circuits/` 的參考樹和 `crl/` 算出的樹根相同。水啦碼對不對，由測試確認：後端自己從場合字串和題目算水啦碼，四聲水啦的證明都要用它才驗得過。產生全部五份證明約需 12 秒。

每次執行的金鑰、題目和證明都不同，測試照樣通過。
