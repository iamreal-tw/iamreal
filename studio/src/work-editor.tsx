// The controls of the trial, the upload form and a work's editor, drawn with
// the three sites' shared components (design/ui) on the server. The pages'
// own scripts (trial.js, editor.js) run them as before: they find each
// control by its id or data attribute, so these keep every one. Radio
// buttons and checkboxes stay native: the scripts and a form without script
// read them (account-forms.tsx keeps a native checkbox for the same reason).
// The words are design/copy/studio.md's and studio-trial.md's, line for line
// (test/copy.test.ts, test/trial.test.ts).
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button, buttonVariants } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";
import { InputGroup, InputGroupAddon, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { Label } from "iamreal-ui/label.tsx";
import type { ComponentProps, ReactNode } from "react";
import { CHECK_ACCOUNTS, checkWords } from "../../worker/src/face-check.ts";
import { SHADE_LEVELS } from "../../worker/src/face-shade.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, threadsFormat } from "../../worker/src/face-list.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "../../worker/src/pages/card-image.ts";
import { type Html, html } from "../../worker/src/pages/html.ts";
import { CARD_VIEW, proofCard } from "../../worker/src/pages/proof-card.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import { BATCH_UPLOAD_COPY as BATCH } from "./batch-upload-copy.ts";
import { PREVIEW_FACES } from "./guidelines-picture.ts";
import { GUIDELINES_LINK, HOME_MARK } from "./pages.ts";
import { faceOf, previewFrames } from "./picture.ts";
import { SOURCE_IMAGE_COPY } from "./source-image-script.ts";
import { APPEARANCES, type Appearance, type Work, appearanceOf, wordsForAppearance } from "./work.ts";

/** The most a picture may be, in MiB. */
export const MAX_MIB = FACE_MOST_BYTES / (1024 * 1024);

/** A button of a tool: the main one raspberry red, a quiet one a thin grey frame (the admin's and the review page's). */
export function Tool({ quiet = false, className, type = "button", ...props }: ComponentProps<"button"> & { quiet?: boolean }) {
  return <Button type={type} size="sm" variant={quiet ? "outline" : "default"} className={cn("text-[length:inherit]", className)} {...props} />;
}

/**
 * The buttons in the contrast checks, which are written with `html`: the
 * editor's script puts the checks of each save in the page as they are
 * (work-pages.ts, savedPreview). The shared button's classes (buttonVariants),
 * with its data-slot, so that the studio's own rules for buttons skip them.
 */
export const CHECK_BUTTONS = {
  /** A ratio under the threshold: shows its frame in the preview. */
  jump: cn(buttonVariants({ variant: "link", size: "text" }), "min-h-0 text-[length:inherit] text-primary"),
  /** Uses the first appearance whose contrast is enough. */
  apply: cn(buttonVariants({ variant: "default", size: "sm" }), "text-[length:inherit]"),
} as const;

/**
 * What went wrong, as a page's script writes it: the shared Alert, with the
 * words in the description that has the id, so that the script can replace
 * them. Hidden while it says nothing (style.ts, `[data-live-problem]`).
 */
export function LiveProblem({ id, className, children, ...data }: { id: string; className?: string; children?: ReactNode } & Record<`data-${string}`, string>) {
  return <Alert data-live-problem="" className={cn("bg-background", className)}>
    <AlertDescription id={id} className="text-[length:inherit] text-foreground font-bold" {...data}>{children}</AlertDescription>
  </Alert>;
}

/** A Threads account to preview with, typed by the designer: never sent anywhere (trial.js, editor.js check it). */
export function PreviewAccountField({ count = "" }: { count?: string }) {
  return <div id="preview-custom-field" hidden>
    <Label htmlFor="preview-account" className="mb-1.5 block text-[length:inherit] leading-[inherit] text-foreground">Threads 帳號</Label>
    <div className="preview-account-row">
      <InputGroup className="min-h-9 max-w-[290px] px-2 max-narrow:min-h-(--min-target)">
        <InputGroupAddon aria-hidden="true" className="text-[length:inherit]">@</InputGroupAddon>
        <InputGroupInput id="preview-account" type="text" pattern={threadsFormat.text} autoComplete="off" autoCapitalize="off" spellCheck={false}
          aria-describedby="preview-account-count preview-account-error" className="py-1 text-[length:inherit]" />
      </InputGroup>
      <span className="note" id="preview-account-count">{count}</span>
    </div>
    <p className="note" id="preview-account-error" role="status" data-empty="請輸入帳號。" data-long={`帳號最多 ${threadsFormat.max} 個字元。`} data-format="帳號只能用小寫英文字母、數字、句點和底線。"></p>
  </div>;
}

/** Inert until a source needs framing. The card and mark never enter the bitmap. */
export function CropTemplate({ comment = false }: { comment?: boolean }) {
  const face = { name: "crop", ink: "light", art: html`` } as const;
  return <template data-crop={comment ? "comment" : ""}>
    <dialog className="picture-crop" aria-labelledby="crop-title">
      <h2 id="crop-title">調整取景</h2>
      <p id="crop-help">{comment ? "拖曳圖片或用方向鍵移動。" : `拖曳圖片或用方向鍵移動。框內的圖片會轉成 ${FACE_WIDTH}×${FACE_HEIGHT} 像素的 PNG。`}</p>
      <div className="crop-stage">
        <canvas tabIndex={0} aria-labelledby="crop-title" aria-describedby="crop-help" />
        <div className="crop-frame" aria-hidden="true">
          {comment ? raw(markedPreview(html``, "live-card")) : raw(markedPreview(proofCard(checkWords(CHECK_ACCOUNTS[0]), { face }), "live-card"))}
        </div>
      </div>
      {comment && <Marked classes="preview-comment-face" content={html`<img alt="留言小卡">`} />}
      <div className="tool-row">
        <label>縮放<input type="range" min="0" max="100" defaultValue="0" /></label>
        <Tool quiet data-crop-reset="">重設</Tool>
        <Tool quiet data-crop-cancel="">{SOURCE_IMAGE_COPY.cancel}</Tool>
        <Tool data-crop-confirm="">確認取景</Tool>
      </div>
    </dialog>
  </template>;
}

/** The field that takes a picture. `id` tells two of a page apart. */
export function PictureField({ id }: { id: string }) {
  return <>
    <CropTemplate />
    <Label htmlFor={id} className="mb-1.5 block text-[length:inherit] leading-[inherit] text-foreground">圖檔</Label>
    <input id={id} name="picture" type="file" accept="image/png" required aria-describedby={`${id}-note`} />
    <p className="note" id={`${id}-fallback`} hidden>{SOURCE_IMAGE_COPY.unsupported}</p>
    <p className="note" id={`${id}-note`}>{`PNG，寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，最大 ${MAX_MIB} MiB，建議使用 sRGB。圖檔不含卡上的字和記號，也不切圓角。`}</p>
  </>;
}

/** A picture the browser converted, shown before it is sent (source-image-script.ts fills it). */
export function ConvertedPicture({ id, confirm }: { id: string; confirm: string }) {
  return <div id={id} className="converted-picture" hidden>
    <figure>
      <img alt="" width={FACE_WIDTH} height={FACE_HEIGHT} />
      <figcaption role="status"></figcaption>
    </figure>
    <div className="tool-row">
      <Tool data-picture-confirm="">{confirm}</Tool>
      <Tool quiet data-picture-cancel="">{SOURCE_IMAGE_COPY.cancel}</Tool>
    </div>
  </div>;
}

/**
 * The form that uploads a work: one picture, or with `batch` (the wall's)
 * several, each a row the script adds from the template. `full`: no form,
 * as the designer has as many works not yet listed as the most.
 * `fullProblem`: what the batch says when the studio is full, as the page
 * writes it (work-pages.ts).
 */
export function UploadForm({ full, batch = false, fullProblem }: { full: boolean; batch?: boolean; fullProblem?: Html }) {
  return <>
    <p>上傳之後，你會看到卡面配上字的預覽，以及卡上的字是否讀得清楚的檢查結果。</p>
    {full ? null : <form id="new-picture-form" method="post" action="/works" encType="multipart/form-data">
      {batch ? <div className="upload-drop" data-upload-drop="">
        <PictureField id="picture" />
        <p className="note" data-upload-hint="" hidden>{BATCH.drop}</p>
      </div> : <PictureField id="picture" />}
      <div data-single-upload="">
        <Tool type="submit" className="mt-3">上傳</Tool>
        <p className="note picture-message" id="new-picture-status" role="status"></p>
        <LiveProblem id="new-picture-error" className="picture-message" />
        <ConvertedPicture id="new-picture-preview" confirm={SOURCE_IMAGE_COPY.upload} />
      </div>
      {batch ? <div data-batch-upload="" hidden>
        <div className="upload-actions">
          <p className="note" data-upload-quota="" role="status" tabIndex={-1}></p>
          <Tool type="submit" data-upload-submit="" disabled>{BATCH.submit}</Tool>
        </div>
        <p className="problem" data-upload-warning="" role="status" tabIndex={-1}></p>
        <p data-upload-summary="" role="status" tabIndex={-1}></p>
        <ol className="upload-queue"></ol>
        <template id="upload-full-problem">{fullProblem ? raw(fullProblem) : null}</template>
        <template id="upload-row">
          <li>
            <div className="upload-thumbnail"><img alt="" hidden /></div>
            <div className="upload-info">
              <label><input type="checkbox" disabled /><span data-filename=""></span></label>
              <p className="note" data-size=""></p>
              <p data-result="" role="status"></p>
            </div>
            <div className="upload-row-actions">
              <Tool quiet data-confirm-conversion="" hidden>{BATCH.confirm}</Tool>
              <a data-open-draft="" hidden>{BATCH.open}</a>
              <Tool quiet data-remove-upload="">{BATCH.remove}</Tool>
            </div>
          </li>
        </template>
      </div> : null}
    </form>}
    <p>已有圖片？可以先<a href="/trial">試作卡面</a>。從頭創作時，可以<a href="/guidelines#template-downloads">依工具選用 PSD、SVG 或透明 PNG 疊圖</a>。</p>
  </>;
}

/** The mark belongs to the displayed crop, outside the picture, card and contrast frames. */
export function markedPreview(content: Html, classes: string): Html {
  return html`<div class="marked-preview ${classes}">${content}<span class="preview-band"><span class="preview-mark">預覽</span></span></div>`;
}

const CANVAS_CONTEXTS = [
  ["standard", "完整卡"],
  ["small", "選卡縮圖"],
  ["comment", "留言小卡"],
] as const;

const LISTED_CONTEXTS = [
  ["standard", "標準卡"],
  ["desktop", "網頁桌機"],
  ["phone", "網頁手機"],
  ["link", "連結預覽圖"],
  ["small", "選卡面的小卡"],
] as const;

/** What a work is called while it has no name. */
export const nameOf = (work: Pick<Work, "name">): string => (work.name === "" ? "還沒有名稱的作品" : work.name);

/** A piece written with `html`, with the preview mark (markedPreview). */
const Marked = ({ content, classes }: { content: Html; classes: string }) => raw(markedPreview(content, classes));

function SmallCardPreview({ work, at }: { work: Work; at: string }) {
  const thumb = (path: string, name: string, current = false) =>
    <Marked key={path} classes="preview-thumbnail" content={html`<img src="${path}" alt="${name}" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}" loading="lazy"${current ? html` class="current-face"` : ""}>`} />;
  const comment = <>
    <p className="note">網頁的留言旁會顯示這種裁切後的小卡。</p>
    <Marked classes="preview-comment-face" content={html`<img data-crop-value="${work.crop ?? ""}" src="${at}/copy.png?picture=${work.pictureVersion}" alt="${nameOf(work)}" loading="lazy">`} />
  </>;
  return <>
    <div data-preview-part="small" hidden>
      <p className="note">選卡面的清單裡，你的卡面會和其他卡面並排，大約這麼大</p>
      <div className="preview-thumbnails">
        {PREVIEW_FACES.map(({ code, name }) => thumb(`/guidelines/lily.png?artwork=${code}`, name))}
        {thumb(`${at}/thumbnail.png?picture=${work.pictureVersion}`, nameOf(work), true)}
      </div>
      {work.listed ? comment : null}
    </div>
    {work.listed ? null : <div data-preview-part="comment" hidden>
      {comment}
      <Tool quiet data-comment-crop="">調整取景</Tool>
      <p className="note">上架後，留言小卡的取景不能再更改。</p>
    </div>}
  </>;
}

/** Keep the two measurement accounts even when previewing a different signature. */
export function previewAccounts(owner: string | null) {
  const [short, long] = CHECK_ACCOUNTS;
  const choices = [
    { which: "short", account: short, label: `短的帳號（@${short}）` },
    { which: "long", account: long, label: `${long.length} 個字元的帳號（Threads 帳號的長度上限）` },
  ] as const;
  return owner && owner !== short && owner !== long
    ? [{ which: "owner" as const, account: owner, label: `@${owner}` }, ...choices]
    : choices;
}

type PreviewAccount = ReturnType<typeof previewAccounts>[number];

/** One account's card: live (drawn in HTML, with the contrast frames) or the PNG the server draws. */
function AccountPreview({ work, at, choice: { which, account, label }, switchable, live }: { work: Work; at: string; choice: PreviewAccount; switchable: boolean; live: boolean }) {
  const interactive = live || which === "owner";
  // The address of a preview changes with the work, so that a browser never shows the one before.
  const card = interactive
    ? html`${proofCard(checkWords(account), { face: faceOf(work), picturePath: `${at}/copy.png?picture=${work.pictureVersion}`, heading: "h2", lazy: true })}
${which === "owner" ? "" : html`<svg class="contrast-frames" viewBox="0 0 ${CARD_VIEW.width} ${CARD_VIEW.height}" aria-hidden="true">${previewFrames(work.contrasts, account)}</svg>`}`
    : html`<img src="${at}/${which}.png?v=${work.revision}" alt="用這張圖當卡面、帳號是 @${account} 的島民證明卡" width="${IMAGE_WIDTH}" height="${IMAGE_HEIGHT}"${switchable ? html` loading="lazy"` : ""}>`;
  return <figure className={`preview-${which}`}>
    <Marked content={card} classes={interactive ? "live-card" : "preview-png"} />
    {switchable ? null : <figcaption className="note">{which === "short" ? "短的帳號" : label}</figcaption>}
  </figure>;
}

/** The radio buttons that choose the account a preview shows. */
function AccountChoice({ accounts, owner, live }: { accounts: readonly PreviewAccount[]; owner: string | null; live: boolean }) {
  return <fieldset id="preview-account-choice">
    <legend>預覽用的帳號</legend>
    {accounts.map(({ which, account, label }) => <label key={which} className="check">
      <input name="preview" type="radio" value={which} data-account={account} autoComplete="off" defaultChecked={account === (owner ?? CHECK_ACCOUNTS[0])} />{` ${label}`}
    </label>)}
    {live ? <>
      <label className="check" id="preview-custom-choice" hidden><input name="preview" type="radio" value="custom" autoComplete="off" /> 自己輸入</label>
      <PreviewAccountField count={`0 / ${threadsFormat.max}`} />
    </> : null}
  </fieldset>;
}

/** Before and after a new picture, and the way back to the one before: only on this page, for as long as it is open (editor.js). */
function PictureHistory() {
  return <>
    <div id="picture-history" hidden>
      <Tool quiet id="picture-compare" aria-controls="picture-comparison" aria-expanded="false">比較換圖前後</Tool>
      <Tool quiet id="picture-restore" data-failed="無法確認是否已還原。請重新整理頁面，查看目前的圖。">還原成換圖前</Tool>
      <p className="note">只能還原成上一張圖。離開或重新整理這個頁面後，就無法還原。</p>
    </div>
    <div id="picture-comparison" hidden>
      <figure><figcaption>換圖前</figcaption><div id="picture-before"></div></figure>
      <figure><figcaption>換圖後</figcaption><div id="picture-after"></div></figure>
    </div>
  </>;
}

/** How large the card is shown: a listed work's one checkbox, or the editor's fit, actual size and steps. */
function Zoom({ listed }: { listed: boolean }) {
  if (listed) return <label id="preview-zoom-choice" className="check" hidden><input id="preview-zoom" type="checkbox" autoComplete="off" /> 放大檢視</label>;
  return <div id="preview-zoom-choice" hidden>
    <Tool quiet id="preview-fit">符合視窗</Tool>
    <Tool quiet id="preview-zoom">實際大小</Tool>
    <Tool quiet id="zoom-out">縮小</Tool>
    <output id="zoom-level"></output>
    <Tool quiet id="zoom-in">放大</Tool>
  </div>;
}

/** The previews of a work: the review page's fixed PNGs side by side, or one card at a time with the choices of account and context. */
function Previews({ work, at, switchable, live, owner }: { work: Work; at: string; switchable: boolean; live: boolean; owner: string | null }) {
  const contexts = work.listed ? LISTED_CONTEXTS : CANVAS_CONTEXTS;
  const accounts = previewAccounts(owner);
  const each = accounts.map((choice) => <AccountPreview key={choice.which} work={work} at={at} choice={choice} switchable={switchable} live={live} />);
  return <>
    <div className={`previews${switchable ? " preview-switch" : ""}`}>
      {switchable ? <AccountChoice accounts={accounts} owner={owner} live={live} /> : null}
      {live && !work.listed ? <PictureHistory /> : null}
      {live ? <>
        <fieldset id="preview-contexts" hidden>
          <legend className="sr">預覽情境</legend>
          <div className="preview-context-options">
            {contexts.map(([context, title]) => <label key={context}><input name="preview-context" type="radio" value={context} autoComplete="off" defaultChecked={context === "standard"} />{` ${title}`}</label>)}
          </div>
        </fieldset>
        <div id="preview-card-context" data-preview-part="standard">
          <Zoom listed={!!work.listed} />
          <div className="preview-card-window">
            <div className="preview-card-stage">
              {each}
              {work.listed ? <p className="preview-face-credit">{`卡面：${nameOf(work)}　繪：@${owner ?? CHECK_ACCOUNTS[0]}`}</p> : null}
            </div>
          </div>
          {work.listed ? <div className="preview-link-caption">
            <p className="note">示意</p>
            <p className="note">{`上次簽署距今未超過 90 天時，伺服器會依這個版面產生 ${IMAGE_WIDTH}×${IMAGE_HEIGHT} 像素的 PNG。`}</p>
          </div> : null}
        </div>
        <SmallCardPreview work={work} at={at} />
      </> : <>{each}
        {!switchable && <figure>
          <Marked classes="review-comment" content={html`<img src="${at}/small.png?v=${work.revision}" alt="">`} />
          <figcaption className="note">留言小卡</figcaption>
        </figure>}
      </>}
    </div>
    {!live || work.listed ? <p className="note">卡上的帳號、「第 N 張」和日期都是例子。</p> : null}
    {live && work.listed ? <p className="note">你輸入的帳號只用於預覽。</p> : null}
  </>;
}

/** Review shows the fixed PNGs together. Designers can also select their own signature without script. */
export function previews(work: Work, at: string, { switchable = false, live = false, owner = null }: {
  switchable?: boolean; live?: boolean; owner?: string | null;
} = {}): Promise<Html> {
  return fromReact(<Previews work={work} at={at} switchable={switchable} live={live} owner={owner} />);
}

/** Whether the last change is saved, and the way to try again (editor.js). */
export function SaveStatus({ problem, failed, onPhone = false }: { problem: string | null; failed: string; onPhone?: boolean }) {
  return <div className={`work-saving${onPhone ? "" : " desktop-only"}`}>
    <p id="work-save-status" role="status" data-failed="儲存失敗" data-pending="儲存中" data-saved="已儲存">{problem ? "儲存失敗" : "已儲存"}</p>
    <Tool quiet id="work-save-retry" hidden>重試</Tool>
    <p id="work-save-error" className="note" role="status" data-failed={failed} hidden={!problem}>{problem ?? ""}</p>
  </div>;
}

/** An appearance as the page names it. */
export const appearanceName = (appearance: Appearance) => appearance === "ink" ? "墨色字" : `白字・${SHADE_LEVELS[appearance].label}`;

/** The five words and shades, each a card drawn with it and the lowest contrast it measured. */
function AppearanceChoices({ work, owner, results }: { work: Work; owner: string | null; results: Readonly<Record<Appearance, string>> }) {
  const picturePath = `/works/${work.id}/copy.png?picture=${work.pictureVersion}`;
  return <fieldset id="work-appearance">
    <legend>字色和漸層</legend>
    <p className="note" hidden data-preview-hint="">滑鼠移到選項上或按方向鍵即可預覽。按一下或按 Enter 鍵即可選用並儲存。</p>
    <div className="appearance-options">
      {APPEARANCES.map((appearance) => <div key={appearance} className="appearance-option">
        <div className="appearance-art" aria-hidden="true">
          {previewAccounts(owner).map(({ which, account }) => <Marked key={which} classes={`live-card appearance-${which}`}
            content={proofCard(checkWords(account), { face: faceOf(wordsForAppearance(appearance)), picturePath, lazy: true })} />)}
        </div>
        <label>
          <input type="radio" name="appearance" value={appearance} form="work-editor" defaultChecked={appearance === appearanceOf(work)} required />
          <span className="appearance-name">{appearanceName(appearance)}</span>
          <span className="appearance-result">{results[appearance]}</span>
          <span className="appearance-selected" aria-hidden="true">已選用</span>
        </label>
      </div>)}
    </div>
    <noscript><Tool type="submit" form="work-editor">儲存作品</Tool></noscript>
  </fieldset>;
}

/** The form that replaces the picture and keeps the rest. */
function ReplacePart({ work }: { work: Work }) {
  return <section id="work-picture">
    <h2>換圖</h2>
    <p className="note">{`原圖：PNG，寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素`}</p>
    <p>換一張圖之後，名稱、字的顏色、漸層和分類都不變。</p>
    <form id="picture-form" method="post" action={`/works/${work.id}/picture?revision=${work.revision}`} encType="multipart/form-data" data-picture={work.pictureVersion}>
      <PictureField id="replacement-picture" />
      <Tool quiet type="submit" className="mt-3">換圖</Tool>
    </form>
  </section>;
}

/** What the page of a work hands in (work-pages.ts, workPage): pieces written with `html`, and what they were made from. */
export interface BenchPieces {
  /** The state under the name, as the list of works says it. */
  readonly state: string;
  /** What the page says of the work's state above the previews (work-pages.ts, statePart). */
  readonly statePart: Html;
  /** What went wrong, above the settings. */
  readonly problem: Html;
  /** The reason it was returned and the rules it cites, if it was. */
  readonly returned: Html | null;
  /** Whether a contrast rule is among the reasons. */
  readonly returnedForContrast: boolean;
  /** The automatic and manual checks (work-pages.ts, guidelineChecks). */
  readonly checks: Html;
  /** Of a work that cannot change: the list of works beside it, and what was submitted. */
  readonly list: Html | null;
  readonly submitted: Html | null;
  /** The lowest contrast of each appearance, as the choices say it. */
  readonly results: Readonly<Record<Appearance, string>>;
  readonly owner: string | null;
  /** The words of a save that failed and of a work changed elsewhere (work-pages.ts, WORK_PROBLEMS). */
  readonly words: { readonly failed: string; readonly changed: string };
}

const PHONE_NOTE = <p className="phone-only">請用電腦上傳和編輯</p>;

/**
 * A work's page that is not listed: the editor of a draft or a returned
 * work (a large canvas with the previews, the settings beside it), or the
 * read-only view of one in review with the designer's list.
 */
function WorkBench({ work, editable, pieces }: { work: Work; editable: boolean; pieces: BenchPieces & { readonly previews: Html } }) {
  const { state, statePart, problem, returned, returnedForContrast, checks, list, submitted, results, owner, words } = pieces;
  return <>
    <header className="work-toolbar">
      {raw(HOME_MARK)}
      <div className="work-identity">
        {editable ? <a href={`/#work-${work.id}`} data-back="">回到作品管理</a> : <a href={`/#work-${work.id}`}>回到設計師後台</a>}
        <h1>{nameOf(work)}</h1>
        <p className="note" id="current-work-state">{state}</p>
      </div>
      {editable ? <>
        <SaveStatus problem={null} failed={words.failed} />
        {raw(GUIDELINES_LINK)}
        <form className="desktop-only" id="work-submit" method="get" action={`/works/${work.id}/submit`}>
          <input type="hidden" name="revision" value={work.revision} />
          <Tool type="submit">填寫投稿資料</Tool>
        </form>
      </> : null}
    </header>
    <div className={`workspace${editable ? " canvas" : " readonly-work"}`}>
      {editable ? returned ? null : PHONE_NOTE : <aside className="work-list">{list ? raw(list) : null}</aside>}
      <div className={`work-preview${editable ? " desktop-only" : ""}`}>
        {editable ? <div id="picture-feedback">
          <p className="note" id="picture-drop-hint" hidden>放開即可換圖。</p>
          <p id="picture-status" role="status" data-pending="正在處理換圖。" data-saved="已換圖。" data-restored="已還原成換圖前的圖。"></p>
          <LiveProblem id="picture-error" data-unknown="無法確認是否已換圖。請重新整理頁面，查看目前的圖。" data-single="請一次拖放一張圖。"
            data-changed={words.changed} data-failed="無法換圖，請稍後再試。" />
        </div> : null}
        {editable ? <ConvertedPicture id="replacement-picture-preview" confirm={SOURCE_IMAGE_COPY.replace} /> : null}
        {raw(statePart)}
        {raw(pieces.previews)}
      </div>
      <div className={`work-settings${!editable || returned || problem.text ? "" : " desktop-only"}`}>
        {returned ? <section className="work-return">
          <h2>退回理由</h2>
          {raw(returned)}
          <p className="desktop-only">
            {returnedForContrast ? <><a href="#work-appearance">調整字的顏色和漸層</a>{" · "}</> : null}
            <a href="#work-picture">換圖</a>
          </p>
          <div className="phone-only"><a href={`/works/${work.id}/submit?revision=${work.revision}`}>填寫投稿資料</a></div>
          {work.state === "returned" ? <p>修改之後，可以再次送審。</p> : null}
        </section> : null}
        {raw(problem)}
        {submitted ? raw(submitted) : null}
        <div className="desktop-only">
          {editable ? <>
            <form id="work-editor" method="post" action={`/works/${work.id}`} autoComplete="off">
              <input type="hidden" name="revision" value={work.revision} />
              <input type="hidden" name="step" value="canvas" />
              <input type="hidden" name="crop" value={work.crop ?? ""} />
            </form>
            <CropTemplate comment />
            <AppearanceChoices work={work} owner={owner} results={results} />
          </> : null}
          <section className="work-guidelines">
            <h2>{editable ? "可讀性" : "規範檢查"}</h2>
            <div className="work-check">
              {editable ? <p id="work-checking" role="status" data-pending="正在更新對比結果。" data-failed="對比未能更新。">正在更新對比結果。</p> : null}
              <div id="work-contrast">{raw(checks)}</div>
              {editable ? <p className="note">{`送審的對比檢查固定使用 @${CHECK_ACCOUNTS[0]} 和 @${CHECK_ACCOUNTS[1]}。`}</p> : null}
            </div>
          </section>
          {editable ? <ReplacePart work={work} /> : null}
        </div>
      </div>
    </div>
  </>;
}

/** The body of a work's page that is not listed (work-pages.ts, workPage). */
export const workBench = (work: Work, editable: boolean, pieces: BenchPieces & { readonly previews: Html }): Promise<Html> =>
  fromReact(<WorkBench work={work} editable={editable} pieces={pieces} />);
