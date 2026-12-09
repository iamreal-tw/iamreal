# 驗證一筆紀錄

獨立驗證者可以用本目錄核對 [紀錄的格式、雜湊及公開輸入](../spec/record.md)，以及 [電路表所列的證明](../spec/proof-verification.md)。驗證整份公布的紀錄，見 [iamreal-verify](../cmd/iamreal-verify/README.md)。

## 怎麼單獨執行

請在程式庫根目錄執行下列指令。

```sh
CGO_ENABLED=0 go build ./verifier ./prooflog
go test ./verifier
```

要驗證 [真的 G2 證明和三組反例](../spec/vectors/spartan-verify/README.md)，先依 [spartan-verify 說明](spartan-verify/README.md) 建置指令及重建金鑰，再執行下列測試。

```sh
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
export IAMREAL_SPARTAN_KEY_DIR="$PWD/card-proof-build/vk"
go test ./verifier -run TestSpartanProofVectors
go test -tags iamrealtest ./cmd/iamreal-verify -run TestSpartanCommand
```

Go 程式在第一次驗證該電路時啟動一個 `spartan-verify` 行程。同一個驗證器所驗的其他證明若指定同一份金鑰，會交給同一個行程。呼叫 `Verifier.Close` 會結束這些行程。讀不到金鑰、摘要不符或程式無法啟動時，獨立驗證會中止，結果為無法檢查。證明驗證逾時或子行程在檢查途中失敗，該筆回報 `proof`。後續紀錄需要同一份金鑰時，會啟動新行程。

## 發證金鑰和測試金鑰

一般建置使用 [規格列出的兩把發證金鑰](../spec/issuers.md)。測試可以用 `NewWithIssuers` 取代它們，這個入口只在 Go 測試或帶有 `iamrealtest` 的建置中提供。

用 `iamrealnoir` 標籤執行遷移期間的 Noir 測試。這些測試包含還在用原格式的 Worker 和裝置端資料。需要原生 `bb` 時，將 `IAMREAL_BB` 指向 `@aztec-foundation/bb.js` 6.0.0 套件所附的執行檔。這個版本及執行檔的摘要見 [凍結的 Noir 電路](../circuits/comparison/README.md)。

```sh
go test -tags iamrealnoir ./verifier
IAMREAL_BB=/path/to/bb go test -tags iamrealtest,iamrealnoir ./...
```
