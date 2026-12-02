// design/copy/privacy/08-visitors.md, section 8.
import type { Section } from "./section.ts";

export const VISITORS: Section = {
  heading: "訪客：瀏覽島民證明時",
  paragraphs: [
    "打開一張島民證明時，頁面會直接向 Threads 載入那個帳號的個人檔案，讓你當場確認帳號主人有沒有放上這張島民證明的連結。因此 Threads 知道有人從你的 IP 位址瀏覽了這個帳號的個人檔案；如果這個瀏覽器已登入 Threads，Threads 很可能也知道是哪個帳號在瀏覽。",
    "頁面上沒有 Threads 的程式，也不會把你瀏覽的是哪一頁告訴 Threads。　了解更多",
  ],
  links: { 了解更多: "/faq#threads-knows" },
};
