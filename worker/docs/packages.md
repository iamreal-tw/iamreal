## 套件

都釘精確版本。

Worker 執行時使用工作區的 `iamreal-protocol`。

開發用的套件：

- `typescript`、`@types/node`：型別檢查，版本和 `protocol/`、`web/` 相同

wrangler 執行時對外送的東西：使用統計關掉了（設定檔的 `send_metrics`，指令再加 `WRANGLER_SEND_METRICS=false`）。它印開頭那一行時會問 npm 有沒有新版，測試和部署的指令用 `WRANGLER_HIDE_BANNER=true` 關掉那一行；設定檔有警告或 wrangler 自己出錯時，它還是會問。
