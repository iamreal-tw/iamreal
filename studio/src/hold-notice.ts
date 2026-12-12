import { type Html, html } from "../../worker/src/pages/html.ts";
import type { CurrentListing } from "../../worker/src/studio-listing.ts";
import type { StudioSetting } from "./setting.ts";

type Restriction = NonNullable<Extract<CurrentListing, { state: "unlisted" }>["restriction"]>;

const reasons: Record<Exclude<Restriction, "released">, string> = {
  account_control: "我們需要確認 Threads 帳號的控制權。",
  copyright: "作品涉及著作權爭議。",
  legal: "我們因法律要求限制這件作品重新上架。",
  other_content: "我們需要進一步查核作品內容。",
};

/** Only render fixed labels, independently of who first removed the work. */
export function holdNotice(current: CurrentListing, setting?: Pick<StudioSetting, "site">): Html {
  if (current.state !== "unlisted" || current.restriction === undefined) return html``;
  const { restriction } = current;
  if (restriction === "released") return html`<section><h2>已解除限制</h2>
<p>解除限制不會自動恢復授權或上架。重新上架須重新授權。</p></section>`;
  if (!Object.hasOwn(reasons, restriction)) return html``;
  const privacy = setting ? html`<a href="https://${setting.site}/privacy">隱私權說明</a>` : "隱私權說明";
  return html`<section><h2>暫時無法重新上架</h2>
<p>${reasons[restriction]}</p>
<p>你可以寫信到${privacy}上的聯絡信箱，請我們重新查核並處理恢復上架的申請。</p></section>`;
}
