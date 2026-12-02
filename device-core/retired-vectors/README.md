# device-core/retired-vectors/

`ballot.json`、`ballot-inputs.json`、`vote-scopes.json`：每月卡面票選的標準答案。票選換成對卡面喊水啦（ADR-0042，`spec/like.md`）之後，它們不再是 `spec/vectors/` 的一部分；`device-core/` 還留著選票的實作，`checks/tests/ballot.rs` 和 `prover/tests/ballot.rs` 讀這裡的這一份。

這個目錄讓人檢查的事：在 `device-core/` 改成水啦之前（[#797](https://github.com/iamreal-tw/iamreal/issues/797)），選票的程式仍然對得上它原本的標準答案。沒有可以單獨執行的東西；`device-core/` 改成水啦時連同選票的程式一起刪掉。
