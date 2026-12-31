# 重跑雙金鑰的 Linux 容器量測

每輪在同一個新 cgroup 啟動兩個驗證子行程。量測程式直接收送管線封包，使用兩份已提交的[假卡向量](../../../../spec/vectors/spartan-verify/README.md)。

映像用到的檔已經拿掉（#2069），先取出 `bb964c7f5`，再從程式庫根目錄執行。將 `rebuilt` 設成[重建電路](../../../../circuits/card-proof/README.md)的輸出目錄，內有 `2048/verifying.key` 和 `4096/verifying.key`。建置腳本會核對兩把金鑰的摘要。本機的重型工作用 `heavy-lock` 排隊。

```sh
bench=docs/research/scratch/verifier-two-keys-memory
heavy-lock run -- bash "$bench/build.sh" "$rebuilt" linux/arm64 verifier-two-keys:arm64
heavy-lock run -- bash "$bench/run.sh" verifier-two-keys:arm64 linux/arm64 /tmp/verifier-arm64.jsonl
```

換成 `linux/amd64` 與另一個標籤、輸出路徑可重跑 amd64。要補跑一輪，在 `run.sh` 的輸出路徑後加輪次和 MiB 上限，另存新檔。每個 JSONL 列記一次容器執行。原始資料以 `attempt: 2` 標記補跑，未列 `load_timeout_s` 的輪次使用 180 秒。記憶體欄位為位元組，耗時及取樣間隔為秒。階段內取樣最大值放在 `phases`，各階段結束時的 cgroup 計數與行程狀態放在 `boundaries`。其中 `VmHWM` 是行程啟動以來的最高值。
