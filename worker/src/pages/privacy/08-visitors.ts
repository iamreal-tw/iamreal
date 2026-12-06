// design/copy/privacy/08-visitors.md, section 8.
import type { Section } from "./section.ts";

export const VISITORS: Section = {
  heading: "訪客：瀏覽島民證明時",
  paragraphs: [
    "島民證明頁顯示帳號時，會直接向 Threads 載入帳號的個人檔案，讓你查看帳號主人有沒有放上島民證明的連結。因此 Threads 知道你的 IP 位址，也知道你瀏覽了哪個帳號的個人檔案。若瀏覽器在載入時一併傳送 Threads 的登入資料，Threads 也可能知道你以哪個帳號瀏覽。",
    "頁面不載入 Threads 的程式，也不會向 Threads 傳送你正在瀏覽的本網站頁面網址。　了解更多",
  ],
  links: { 了解更多: "/faq#threads-knows" },
};
