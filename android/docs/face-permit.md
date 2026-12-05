## 換卡面的許可

送出成功時，伺服器給一份換卡面的許可和它的到期時刻（`face_permit`、`face_permit_expires`，`docs/api/card-proof.md`）。app 不讀許可的內容，把它和到期時刻跟島民證明公開的內容存在一起（ADR-0016「app 在手機上留下什麼」；#900、#902），之後從主畫面的「換一張卡面」選一張、按「換成這一張」就換好，不用卡片和 PIN 碼。

- **存在哪裡**：`home/KeptProofs.kt` 的 `KeptPermit`，經 `home/StoredProof.kt` 寫進 app 自己的偏好設定檔 `island_proof`（`face_permit`、`face_permit_expires` 兩個鍵）。這個檔在 app 私有的資料夾，`AndroidManifest.xml` 設了不進系統的備份和換機的傳輸；沒有放進任何會同步的地方。只存一份；app 不存匿名編號，用存著的許可換卡面時，請求只有許可和卡面的代號（`backend/Backend.kt` 的 `cardFace`）
- **什麼時候刪**：再做完一次流程（換成新的；回應沒有到期時刻或沒有許可時就沒有）、停用島民證明、設定裡讓手機忘記這張島民證明、往下拉時伺服器說沒有這一張、到期時刻過了（照手機的時鐘；到期之後下一次打開卡面頁時刪，`KeptProofs.permit`）、拿它換卡面而伺服器不收（`permit_unknown`，或只帶許可的請求被回 `malformed`；`KeptProofs.dropPermit`）。伺服器回 `permit_expired` 而手機的時鐘還沒到到期時刻時不刪：那是政治類的卡面（每次都要卡片在場）或時鐘慢了，這一頁改成「更新島民證明後換上」
- **沒有設簽許可密鑰的網站**：許可是 30 分鐘的那一種，到期時刻也照伺服器給的存；它只能和匿名編號一起送，所以從主畫面用它換卡面時伺服器回 `malformed`，app 把它刪掉，卡面頁改成「更新島民證明後換上」。回應沒有到期時刻時，許可不存，只放在記憶體（`faces/FaceChoice.kt` 的 `Permit`），當成從收到起 29 分鐘內有效
- **不進 log、crash 報告、使用統計和意見回饋**：app 不寫任何 log，也沒有回報 crash 的套件；使用統計（`flow/Counts.kt`）和意見回饋（`feedback/`）的程式沒有碰許可；許可不顯示在任何畫面上，所以截圖裡也沒有。`SourcesCopyTest` 檢查原始碼沒有寫 log 的呼叫、這兩處的程式沒有出現 permit；`KeptProofsTest` 檢查 `KeptPermit` 和帶著它的 `Got` 轉成文字時沒有許可的內容。要自己查，在 `app/src/main/kotlin` 搜尋 `permit`，碰到它的只有 `flow/CardProof.kt`（讀回應）、`home/KeptProofs.kt`（存）、`faces/FaceChoice.kt` 和 `backend/Backend.kt`（送）、`ui/Model.kt`（接起來）；`ui/FacesView.kt` 只用「許可還有沒有效」的真假值，`ui/Route.kt` 只在註解裡提到
- **拿到解鎖手機的人**能用它換這張島民證明的卡面，直到許可到期或持卡人再過一次卡；改不了帳號和日期。許可被複製走時，讓手機忘記沒有用，要再過一次卡（ADR-0016）
