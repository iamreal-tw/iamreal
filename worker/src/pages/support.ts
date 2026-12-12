// The fixed explanation linked from the site and apps (design/copy/support.md).
import { html } from "./html.ts";
import type { Document } from "./layout.ts";

export const SUPPORT_PATH = "/support";
export const SUPPORT_TITLE = "支持島民證明";

export function supportPage(): Document {
  return {
    title: SUPPORT_TITLE,
    kind: "support",
    content: html`<section class="intro">
<h1 class="title">${SUPPORT_TITLE}</h1>
<p>取得、更新與停用島民證明皆不收費。</p>
<p>你可以在 app 內購買支持者卡面。支持者卡面的收入歸開發者個人。</p>
<p>購買支持者卡面後，你只會取得使用該卡面的資格。你可以用相同的方式檢查島民證明。證明所列的帳號、簽署日期與可信度都不受卡面影響。</p>
<p>我們不接受政府、政黨或公司的贊助。</p>
</section>`,
  };
}
