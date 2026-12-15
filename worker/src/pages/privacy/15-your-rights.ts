// design/copy/privacy/15-your-rights.md, section 15.
import { CONTACT } from "./contact.ts";
import type { Section } from "./section.ts";

export const YOUR_RIGHTS: Section = {
  heading: "你的權利，和本說明的修改",
  paragraphs: [
    `依《個人資料保護法》，你可以就自己的個人資料查詢或請求閱覽、請求製給複製本、請求補充或更正、請求停止蒐集、處理或利用，以及請求刪除。要行使權利、查閱與你有關的連線紀錄或提早刪除回饋，請寫信到 ${CONTACT}，我們會個別處理。有關公開資料中的帳號名稱如何處理，請見上方「證明紀錄的保留與帳號名稱的遮蔽」。`,
    "用自然人憑證簽署時，必須送出證明並提供連線 IP 位址。臨時裝置編號和使用統計無法關閉。回饋的電子郵件地址可不填，未填時我們無法回覆。註冊設計師帳號則須提供電子郵件地址，以及有效島民證明上列出的 Threads 帳號。",
    "歷次修改的日期和內容都保存在公開的程式庫。　修改紀錄",
  ],
  links: { 修改紀錄: "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/privacy" },
};
