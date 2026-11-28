# .claude

用 Claude Code 在這個程式庫工作的 agent 共用的設定。

- `skills/`：project skills，每個 agent 都拿到同一套。`iamreal-writing` 在寫或改對外的文字時載入；`iamreal-writing-review` 審查改過的對外文字：改完對外的文字之後，agent 自己叫，人也可以打 `/iamreal-writing-review`（它只讀檔、提出建議，不改檔；新的字仍要維護者看過 diff 才算數）
- `agents/`：`iamreal-writing-review` 開的兩個只讀的審查者：`iamreal-editorial` 看語體和搭配，不帶 `CLAUDE.md`；`iamreal-fact-review` 看技術事實和隱私承諾，帶著 `CLAUDE.md`

`settings.local.json` 是各人自己的設定，不進程式庫（`.gitignore`）。
