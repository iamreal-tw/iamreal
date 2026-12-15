// What a designer reads of a maintainer's ban of their face
// (design/copy/studio-hold.md, 設計師查看禁止使用): the reason the
// maintainer wrote for them, and where to ask for it to be looked at again.
import { type Html, html } from "../../worker/src/pages/html.ts";
import type { CurrentListing } from "../../worker/src/studio-listing.ts";
import type { StudioSetting } from "./setting.ts";

/** A work's state on the wall and its page while its face is banned. */
export const BANNED = "這件作品禁止使用。";

/** The notice of a ban; nothing for a face that is not banned. The reason is the maintainer's words, escaped. */
export function banNotice(current: CurrentListing, setting?: Pick<StudioSetting, "site">): Html {
  if (current.state !== "banned") return html``;
  const privacy = setting ? html`<a href="https://${setting.site}/privacy">隱私權說明</a>` : "隱私權說明";
  return html`<section><h2>禁止使用</h2>
${current.reason ? html`<p>${current.reason}</p>` : ""}
<p>你可以寫信到${privacy}上的聯絡信箱，請我們重新查核。</p></section>`;
}
