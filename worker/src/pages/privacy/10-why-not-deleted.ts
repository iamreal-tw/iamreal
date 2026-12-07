// design/copy/privacy/10-why-not-deleted.md, section 10.
import type { Section } from "./section.ts";

export const WHY_NOT_DELETED: Section = {
  heading: "證明紀錄的保留與帳號名稱的遮蔽",
  paragraphs: [
    "證明紀錄持續新增。已公布的每筆紀錄，其雜湊和順序都固定，供任何人獨立核對。依法必須停止提供某張卡片的紀錄所列的一個帳號名稱時，我們會在公開資料中遮蔽該名稱。每次遮蔽或恢復提供該名稱，我們都會在公開的遮蔽紀錄中為每筆受影響的紀錄新增一行。遮蔽前已下載完整紀錄的人仍保有其中的帳號名稱。",
    "持卡人可以再用自然人憑證簽署一次，停用島民證明。停用立即生效，伺服器也會將這次停用寫入證明紀錄。原本的紀錄仍會保留。",
  ],
};
