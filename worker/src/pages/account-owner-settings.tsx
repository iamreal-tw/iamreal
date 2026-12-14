// Preparing a Threads message to the project (design/copy/account-owner-settings.md):
// React written on the server (./react.ts), with the shared text box and
// button (design/ui). The choices are native radio buttons and the box a
// native text box: the copy buttons' script (/copy.js, site/copy.js) shows
// them and writes the message from them. Without the script, every message
// is on the page, to be selected.
import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { Button } from "iamreal-ui/button.tsx";
import { InputGroup, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { threadsProfileUrl } from "../face-list.ts";
import { DENY, ONLY, RESTORE } from "../owner-messages.ts";
import type { CardsOfAccount } from "../page-data.ts";
import { noCards } from "./account.tsx";
import { OFFICIAL_THREADS_ACCOUNT, OWNER_SETTINGS_TITLE } from "./display-stops.ts";
import { publicSiteRoot, type Document, type Site } from "./layout.ts";
import { type Faces, prefixes } from "./proof.ts";
import { proofCard } from "./proof-card.ts";
import { fromReact, raw } from "./react.ts";

/** Only visible candidates are listed. A known link stays in the browser. */
export async function accountOwnerSettingsPage(site: Site, account: string, { cards, owner }: CardsOfAccount, faces: Faces): Promise<Document> {
  const ids = prefixes(cards.map(({ scopedId }) => scopedId));
  const root = publicSiteRoot(site);
  const candidates = cards.map((card, i) => {
    const path = `/p/${shortId(card.scopedId)}`;
    return { card, labelId: ids[i]!, path, message: ONLY.replace("（連結）", new URL(path, root).href) };
  });
  const hasCandidates = candidates.length > 0;
  const linkLabel = hasCandidates ? "島民證明的連結或島民編號" : "貼上你要顯示的那張島民證明的網址";
  const linkDescription = hasCandidates ? "owner-link-hint owner-link-error" : "owner-link-error";

  const content = await fromReact(
    <>
      <h1 className="title" id="owner-settings-title">{OWNER_SETTINGS_TITLE}</h1>
      <p className="settings-account">{`@${account}`}</p>
      <div data-owner-settings="">
        {hasCandidates ? null : noCards(owner)}
        <div data-owner-choices="" hidden>
          <fieldset className="settings-scope" aria-labelledby="owner-settings-title">
            <label><input type="radio" name="scope" value="none" /> <span>不讓任何一張顯示我的帳號</span></label>
            <label><input type="radio" name="scope" value="only" /> <span>只讓這一張顯示我的帳號</span></label>
            {owner === undefined ? null : <label><input type="radio" name="scope" value="clear" /> <span>恢復顯示我的帳號</span></label>}
          </fieldset>
          <fieldset className="settings-proofs" data-owner-proofs="" hidden>
            {hasCandidates ? (
              <>
                <legend>選擇你自己簽署的那張島民證明</legend>
                <ul>
                  {candidates.map(({ card, labelId, path, message }) => (
                    <li key={card.scopedId}>
                      {card.ordinal === undefined ? null : raw(proofCard({ account, checkedOn: card.lastCardProof, ordinal: card.ordinal }, { heading: "h2", face: faces.get(card.scopedId), lazy: true }))}
                      <label>
                        <input type="radio" name="proof" value={labelId} data-message={message} />{" "}
                        <span>島民編號 <b className="id">{labelId}</b> 開頭<br /><span className="small">上次用自然人憑證簽署：<time>{formatDay(card.lastCardProof)}</time></span></span>
                      </label>
                      <p><a href={path} aria-label={`查看這張島民證明（${labelId}）`}>查看這張島民證明</a></p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <label className="settings-link">
              {linkLabel}
              <InputGroup>
                <InputGroupInput type="text" data-owner-link="" data-prefix={`${root}p/`} data-message={ONLY} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby={linkDescription} />
              </InputGroup>
            </label>
            {hasCandidates ? <p className="small" id="owner-link-hint">找不到你簽署的那一張？即使帳號已經隱去，也可以貼上那張島民證明的網址。</p> : null}
            <p className="small" id="owner-link-error" role="status" hidden>請輸入本網站的島民證明連結或島民編號。</p>
          </fieldset>
        </div>
        <div className="settings-result" data-owner-result="">
          <div data-owner-fallback="">
            <blockquote className="settings-message" data-owner-deny="">{DENY}</blockquote>
            {candidates.map(({ card, message }) => <blockquote key={card.scopedId} className="settings-message">{message}</blockquote>)}
            <blockquote className="settings-message">{ONLY}</blockquote>
            {owner === undefined ? null : <blockquote className="settings-message" data-owner-clear="">{RESTORE}</blockquote>}
          </div>
          <div className="settings-copy">
            <blockquote className="settings-message" data-owner-message="" hidden></blockquote>
            <div className="settings-copy-actions">
              <Button type="button" size="lg" data-owner-copy="" data-copied="已複製" hidden>複製私訊文字</Button>
              <span className="settings-status" data-owner-status="" role="status"></span>
            </div>
          </div>
          <p className="settings-confirmation">請用你的 Threads 帳號送出這段私訊，我們會確認訊息來自你的帳號後再設定。</p>
          <p><a href={threadsProfileUrl(OFFICIAL_THREADS_ACCOUNT)} rel="noreferrer">{`到 Threads 私訊 @${OFFICIAL_THREADS_ACCOUNT}`}</a></p>
        </div>
      </div>
    </>,
  );
  return { title: OWNER_SETTINGS_TITLE, kind: "account-owner-settings", noindex: true, script: true, content };
}
