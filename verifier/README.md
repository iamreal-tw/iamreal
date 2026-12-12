# 驗證一筆紀錄

獨立驗證者可以用本目錄核對 [紀錄的格式、雜湊及公開輸入](../spec/record.md)，以及 [電路表所列的證明](../spec/proof-verification.md)。驗證整份公布的紀錄，見 [iamreal-verify](../cmd/iamreal-verify/README.md)。

## 怎麼單獨執行

請在程式庫根目錄執行下列指令。

```sh
CGO_ENABLED=0 go build ./verifier ./prooflog
go test ./verifier
```

要重驗 G2、G3 的證明與反例，先依 [iamreal-verify 的安裝步驟](../cmd/iamreal-verify/README.md#安裝)設定 `spartan` 和 `keys`，再執行下列測試。

```sh
IAMREAL_SPARTAN_VERIFY="$spartan" IAMREAL_SPARTAN_KEY_DIR="$keys" \
  go test -count=1 -v -tags iamrealtest ./verifier ./prooflog ./cmd/iamreal-verify
```

Go 程式在第一次驗證該電路時啟動一個 `spartan-verify` 行程。同一個驗證器所驗的其他證明若指定同一份金鑰，會交給同一個行程。呼叫 `Verifier.Close` 會結束這些行程。讀不到金鑰、摘要不符或程式無法啟動時，獨立驗證會中止，結果為無法檢查。證明驗證逾時或子行程在檢查途中失敗，該筆回報 `proof`。後續紀錄需要同一份金鑰時，會啟動新行程。

## 發證金鑰和測試金鑰

一般建置使用 [規格列出的兩把發證金鑰](../spec/issuers.md)。測試可以用 `NewWithIssuers` 取代它們，這個入口只在 Go 測試或帶有 `iamrealtest` 的建置中提供。
