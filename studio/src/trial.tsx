// Public trial. The only pictures in this page come from local blobs. The
// page is written on the server with the shared components (work-editor.tsx);
// trial.js fills it in the browser and sends nothing.
import type { ReactNode } from "react";
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, checkWords } from "../../worker/src/face-check.ts";
import { FACE_HEIGHT, FACE_WIDTH } from "../../worker/src/face-list.ts";
import { html } from "../../worker/src/pages/html.ts";
import { proofCard } from "../../worker/src/pages/proof-card.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import { BLOCKS } from "./contrast.ts";
import { page } from "./pages.ts";
import { faceOf } from "./picture.ts";
import type { StudioSetting } from "./setting.ts";
import { SOURCE_IMAGE_COPY, SOURCE_IMAGE_TYPES } from "./source-image-script.ts";
import { TRIAL_APPEARANCE } from "./trial-script.ts";
import { LiveProblem, PreviewAccountField, Tool, appearanceName, markedPreview } from "./work-editor.tsx";
import { APPEARANCES, wordsForAppearance } from "./work.ts";

const [short, long] = CHECK_ACCOUNTS;
const contexts = [
  ["standard", "標準卡"], ["desktop", "網頁桌機"], ["phone", "網頁手機"],
  ["link", "連結預覽圖"], ["small", "選卡縮圖"], ["comment", "留言小卡"],
] as const;

/** A native radio button and its words, in one label. */
const Choice = ({ name, value, checked = false, children }: { name: string; value: string; checked?: boolean; children: ReactNode }) =>
  <label><input name={name} type="radio" value={value} autoComplete="off" defaultChecked={checked} />{children}</label>;

// Inert until the browser fills every image with a local URL.
function Cards() {
  return <template id="cards">
    <div className="controls">
      <fieldset id="preview-account-choice">
        <legend>預覽用的帳號</legend>
        <Choice name="preview" value={short} checked>{`短的帳號（@${short}）`}</Choice>
        <Choice name="preview" value={long}>{` ${long.length} 個字元的帳號（Threads 帳號的長度上限）`}</Choice>
        <Choice name="preview" value="custom">自己輸入</Choice>
        <PreviewAccountField />
      </fieldset>
      <fieldset>
        <legend>預覽情境</legend>
        <div className="preview-context-options">
          {contexts.map(([value, label]) => <Choice key={value} name="context" value={value} checked={value === "standard"}>{label}</Choice>)}
        </div>
      </fieldset>
    </div>
    <div id="stage" data-preview-part="standard">
      <div className="preview-card-window">
        <div className="preview-card-stage">
          <div id="current"></div>
          <p className="preview-face-credit">{`卡面：試作卡面　繪：@${short}`}</p>
        </div>
      </div>
      <div className="preview-thumbnails" hidden>{raw(markedPreview(html`<img alt="選卡縮圖">`, "preview-thumbnail"))}</div>
      <div className="comment" hidden>{raw(markedPreview(html`<img alt="留言小卡">`, "preview-comment-face"))}</div>
    </div>
    <fieldset>
      <legend>字色和漸層</legend>
      <div className="appearance-options">
        {APPEARANCES.map(appearance => {
          const name = appearanceName(appearance);
          const face = faceOf(wordsForAppearance(appearance));
          return <div key={appearance} className="appearance-option">
            <div aria-hidden="true">{raw(markedPreview(proofCard(checkWords(short), { face, picturePath: "" }), "live-card"))}</div>
            <Choice name="appearance" value={appearance} checked={appearance === TRIAL_APPEARANCE}><span className="appearance-name">{name}</span></Choice>
            <span className="appearance-result note"></span>
          </div>;
        })}
      </div>
    </fieldset>
    <div id="contrast" className="note">
      <p role="status"></p>
      <details hidden>
        <summary></summary>
        <table>
          <caption>{`各區最低對比（門檻 ${CONTRAST_LEAST}:1）`}</caption>
          <thead><tr><th scope="col">區域</th><th scope="col">短帳號</th><th scope="col">30 個字元</th></tr></thead>
          <tbody>{WORD_BLOCKS.map(block => <tr key={block}>
            <th scope="row">{BLOCKS[block]}</th>
            {CHECK_ACCOUNTS.map(account => <td key={account} data-account={account} data-block={block}></td>)}
          </tr>)}</tbody>
        </table>
      </details>
      <p>{`試作和投稿都用 @${short} 和 @${long} 檢查對比。`}</p>
    </div>
  </template>;
}

function Trial() {
  return <div className="trial">
    <aside>
      <p>試作的圖檔、轉檔結果、自訂帳號和設定只在這個瀏覽器中使用，不會傳送到伺服器。</p>
      <p><strong>離開試作頁後不會留下草稿。</strong></p>
      <p>試作不會用掉上傳次數。</p>
      <p>投稿前，請先完成 Threads 帳號確認。要投稿，請另行上傳圖檔。</p>
      <div id="return">
        <a id="login" href="/login#trial-entry">返回</a>
        <a id="signup" href="/signup#trial-entry">返回</a>
        <a id="waiting" href="/#trial-entry">返回</a>
        <a id="guidelines" href="/guidelines#trial-entry">返回</a>
      </div>
    </aside>
    <div id="canvas">
      <noscript>啟用 JavaScript 後才能試作卡面。</noscript>
      <div className="file-settings">
        <div id="drop">
          <strong>把圖檔拖到這裡</strong>
          <Tool id="choose" aria-describedby="formats" data-replace="換圖" disabled>選擇圖檔</Tool>
          <input id="picture" type="file" accept={SOURCE_IMAGE_TYPES} autoComplete="off" hidden />
          <p className="note" id="formats">{SOURCE_IMAGE_COPY.note}<br />{`寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，或長寬比相同的較大尺寸。`}</p>
        </div>
        <p id="status" role="status" className="note"></p>
        <LiveProblem id="error" />
      </div>
      <Cards />
      <div id="preview"></div>
    </div>
  </div>;
}

export async function trialPage(setting: StudioSetting): Promise<string> {
  return page(setting, "試作卡面", await fromReact(<Trial />), { trial: true });
}
