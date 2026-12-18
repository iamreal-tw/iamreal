// The page of one card face, with the words of design/copy/face-page.md.
// React written on the server (./react.ts); its buttons are links with the
// look of the shared main button (design/ui).
import { buttonVariants } from "iamreal-ui/button.tsx";
import type { ReactElement } from "react";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type Face, type FacesNow } from "../face-list.ts";
import { isSubmission } from "../face-hold.ts";
import { DesignerCredit } from "./face-credit.tsx";
import { APP_STORE, GOOGLE_PLAY } from "./face.ts";
import { facePagePath, findFaceInApp } from "./face-links.ts";
import { FaceThumbnails } from "./face-thumbnails.tsx";
import { thousands } from "./html.ts";
import type { Document } from "./layout.ts";
import { facePicturePath, fullCardFace, pictureFaceOf } from "./proof-card.ts";
import { fromReact, raw } from "./react.ts";

/** A main button of the page (pages.css, .face-use a: the outer space .button had). */
const BUTTON = buttonVariants({ size: "lg" });

function UseFace({ face, showStores, appHost, lastOrdinal }: { face: Face; showStores: boolean; appHost: string | null; lastOrdinal?: number }): ReactElement {
  if (face.maxOrdinal !== undefined && lastOrdinal !== undefined) {
    const limit = thousands(face.maxOrdinal);
    const remaining = face.maxOrdinal - lastOrdinal;
    return (
      <div className="face-use">
        <p>{remaining > 0 ? `前 ${limit} 張島民證明限定。還剩 ${thousands(remaining)} 張。` : `前 ${limit} 張島民證明限定，已經發完。`}</p>
        {face.name === "千島醬" && <p>千島醬是醬料，也是最早的一千個島民。「醬」，是對熟悉的人的叫法。謝謝你在島民證明剛起步的時候就來了。</p>}
        <p><a className={BUTTON} href="/">我也要一張</a></p>
      </div>
    );
  }
  if (showStores) {
    const facePath = facePagePath(face.code);
    return (
      <section className="face-use">
        <h2>我也要用這張</h2>
        {appHost === null ? null : <p><a className={BUTTON} href={`https://${appHost}${facePath}`}>在 app 中開啟</a></p>}
        <p className="face-stores">
          <a className={BUTTON} href={GOOGLE_PLAY} data-count="download_app_android">前往 Google Play</a>{"\n"}
          <a className={BUTTON} href={APP_STORE} data-count="download_app_ios">前往 App Store</a>
        </p>
        <p className="small">{findFaceInApp(face.name)}</p>
      </section>
    );
  }
  return <p className="face-use"><a className={BUTTON} href={`/proof#face=${face.code}`} data-count="start_card_proof">我也要用這張</a></p>;
}

/** Only submissions recommend other works, in the designer's order. */
function RelatedFaces({ face, now: { faces, stopped, designerOrder } }: { face: Face; now: Pick<FacesNow, "faces" | "stopped" | "designerOrder"> }): ReactElement | null {
  if (!isSubmission(face)) return null;
  const byCode = new Map(faces.map((f) => [f.code, f]));
  const candidates = designerOrder.map((code) => byCode.get(code)!).filter((other) => other.designer === face.designer);
  const others = candidates.filter((other) => other.unlistedAt === null && !stopped.includes(other.code) && other.code !== face.code && (face.unlistedAt === null || other.sha256 !== face.sha256));
  if (others.length === 0) return null;
  return (
    <section className="face-related">
      <h2>這位設計師的其他卡面</h2>
      <FaceThumbnails faces={others} />
    </section>
  );
}

/** A face whose offering is stopped keeps its picture, which the cards that have it still show; nobody else can choose it. */
export async function facePage(face: Face, now: Pick<FacesNow, "faces" | "stopped" | "designerOrder">, showStores: boolean, appHost: string | null, lastOrdinal?: number): Promise<Document> {
  const listed = face.unlistedAt === null;
  const offered = !now.stopped.includes(face.code);
  const content = await fromReact(
    <div className="face-columns">
      <section className="face-main">
        <h1>{face.name}</h1>
        {listed ? raw(fullCardFace(pictureFaceOf(face))) : null}
        <p className="face-credit small">設計：<DesignerCredit credit={face.credit} designer={face.designer} /></p>
        {!listed ? <p className="face-status">這張卡面已下架。</p> : offered ? <UseFace face={face} showStores={showStores} appHost={appHost} lastOrdinal={lastOrdinal} /> : <p className="face-status">這張卡面已停止提供，無法再選用。</p>}
        <p className="small"><a id="report-problem" href={`/feedback#${facePagePath(face.code)}`}>回報問題</a></p>
      </section>
      <RelatedFaces face={face} now={now} />
    </div>,
  );
  return {
    title: face.name,
    kind: "face-page",
    ...(listed ? { image: { path: facePicturePath(face.sha256), alt: face.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } } } : { preview: false }),
    content,
  };
}
