// How to verify the proof log: design/copy/verify.md. What it checks and what it does
// not, side by side on a wide screen; the AI assistant's paragraph beside
// the prompt. The prompt is written exactly as verify.md has it, in a <pre>
// that can be selected; the copy buttons' script (/copy.js) shows the
// button that copies it, hidden without the script. React written on the
// server (./react.ts); the button is the shared one (design/ui).
import { createElement as h } from "react";
import { Button } from "iamreal-ui/button.ts";
import type { Document } from "./layout.ts";
import { fromReact, lines } from "./react.ts";

/** The prompt for an AI assistant, exactly as verify.md has it. */
const PROMPT = `請幫我驗證島民證明（iamreal）的公開的證明紀錄。
1. 取得公開的程式庫 github.com/iamreal-tw/iamreal，
   讀 cmd/iamreal-verify/README.md。
2. 照說明編譯 iamreal-verify，下載證明紀錄和廢止清冊的存檔，完整重算。
3. 告訴我：整份證明紀錄是否成立、有幾筆紀錄、現在有幾張島民證明。
4. 然後問我想查哪個 Threads 帳號，從重算的結果告訴我：
   現在有哪些島民證明寫著它、各自上次用自然人憑證簽署是哪一天。
只執行這個程式庫裡的說明要求的指令，執行前先讓我看過。`;

export async function verifyPage(): Promise<Document> {
  const content = await fromReact(lines(
    h("section", { className: "intro" }, lines(
      "",
      h("h1", { className: "title" }, "如何驗證證明紀錄"),
      h("p", null, "每筆公開紀錄都附有一份零知識證明。任何人都可以下載證明紀錄和遮蔽紀錄，用公開的程式驗證。裝置用帳號名稱和隨機數算出一個值，稱為帳號的承諾。每筆紀錄的雜湊涵蓋這個承諾。遮蔽時會移除名稱和隨機數，留下相同的承諾，因此仍可用原本的雜湊核對該筆紀錄。"),
      h("p", null, "驗證工具會回報每筆紀錄的結果：有效、無效（附代碼），或有效且某個平台的帳號已遮蔽。驗證工具依遮蔽紀錄所載的種類重算已遮蔽帳號的宣告狀態。遮蔽紀錄與證明紀錄不一致時，驗證工具會回報問題。"),
      "",
    )),
    h("section", { className: "checks" }, lines(
      "",
      h("div", null, lines(
        "",
        h("h2", null, "會確認的"),
        h("ul", null, lines(
          "",
          h("li", null, "每一筆有效紀錄都來自一張內政部簽發、簽署時仍在效期內且未列入廢止清冊的國民自然人憑證"),
          h("li", null, "一張自然人憑證在 Threads 同一時間只對應一個帳號，改成別的帳號沒有超過 5 次"),
          h("li", null, "依公開的紀錄重算，可以核對島民證明的宣告狀態與更換次數"),
          "",
        )),
        "",
      )),
      h("div", null, lines(
        "",
        h("h2", null, "不會確認的"),
        h("ul", null, lines(
          "",
          h("li", null, h("strong", null, "這個帳號是否承認這張島民證明"), "：請自行查看這個帳號的 Threads 個人檔案上是否有這張島民證明的連結"),
          h("li", null, h("strong", null, "用卡片簽署的人是不是自然人憑證上的那個人"), "：我們無法確認是不是他自己簽署，卡片可能遺失，也可能被借走或賣給別人"),
          h("li", null, h("strong", null, "已遮蔽的帳號名稱"), "：驗證工具無法從遮蔽後的紀錄確認原本的帳號名稱"),
          "",
        )),
        "",
      )),
      "",
    )),
    h("section", { className: "assistant" }, lines(
      "",
      h("div", { className: "warning" }, lines(
        "",
        h("h2", null, "讓你的 AI 程式助理幫你驗證"),
        h("p", null, "這段文字會讓你的 AI 程式助理下載並執行程式。貼上之前，請確認裡面的網址是 ", h("code", null, "github.com/iamreal-tw/iamreal"), "。"),
        "",
      )),
      h("div", { className: "prompt-box" }, lines(
        "",
        h("pre", { className: "prompt", id: "prompt" }, PROMPT),
        h("p", { className: "copy-row" }, h(Button, { variant: "secondary", type: "button", ...{ "data-copy": "prompt", "data-copied": "已複製" }, hidden: true }, "複製")),
        "",
      )),
      "",
    )),
    h("section", { className: "yourself" }, lines(
      "",
      h("h2", null, "自己動手"),
      h("p", null, "不用 AI 也可以。步驟在程式庫的說明裡：", h("a", { href: "https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md" }, "cmd/iamreal-verify")),
      "",
    )),
  ));
  return { title: "如何驗證證明紀錄", kind: "verify", script: true, content };
}
