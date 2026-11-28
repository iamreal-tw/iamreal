# 寫作 skill 的評測

`iamreal-writing` 改了，或它引用的 `docs/design/principles.md`「文字的寫法」、`docs/design/writing-reference.md`、`GLOSSARY.md` 改了，就照這份跑一次，看改寫是不是往「比較自然的寫法」的方向走。結果和比較的表貼在那個 PR 上。

不進 CI：模型每次的輸出不同，跑一次要花錢，判準由維護者下。

- `inputs.md`：9 題，每題是一句原文和它所在的整段，取自固定的 commit。交給改寫的 agent 的只有這一份
- `expected.md`：維護者給的比較自然的寫法，跑完才拿出來比

## 怎麼跑

1. 開一個不帶 `.git` 的副本，拿掉 `evals/` 和研究筆記（它開頭的對照表就是答案），改寫的 agent 就讀不到答案。用 `git worktree` 開的副本共用 `.git`，`git show` 讀得到答案，所以用 `git archive`：

   ```sh
   mkdir ../iamreal-writing-eval
   git archive HEAD | tar -x -C ../iamreal-writing-eval
   rm -r ../iamreal-writing-eval/.claude/skills/iamreal-writing/evals
   rm ../iamreal-writing-eval/docs/research/writing-framework-2026-11-28.md
   ```

2. 在副本裡開一個新的 Claude Code，貼上下面的提示，後面接 `inputs.md` 的全文：

   > 用 `iamreal-writing` 這個 skill，改寫下面每一題的原文。這些段落是 `design/copy/privacy.md` 舊版的文字，事實照現在的程式和 ADR 核對。每一題回覆兩樣：原文改成的句子，和改寫後的整段。只回覆，不改任何檔案。

3. 把每一題改成的句子和 `expected.md` 並排，逐題看方向：用詞和搭配有沒有往右欄走；有沒有改過頭，比右欄更硬、更像公文；事實和承諾有沒有變。不要求逐字相同。

4. 刪掉副本：`rm -r ../iamreal-writing-eval`。
