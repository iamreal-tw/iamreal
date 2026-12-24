// The public gallery (design/copy/browse-faces.md). The row changes the
// order of the first five works only, never the contents of the gallery.
import { type Face, type FacesNow, byNumber } from "../face-list.ts";
import { mayOpenTopic } from "../studio-topics.ts";
import { DesignerCredit } from "./face-credit.tsx";
import { FaceWork } from "./face-work.tsx";
import { thousands } from "./html.ts";
import type { Document } from "./layout.ts";
import { cardFace, fullCardFace, pictureFaceOf } from "./proof-card.ts";
import { fromReact } from "./react.ts";
import { studioLinks } from "./studio-links.ts";

function Gallery({ faces, featured = false }: { faces: readonly Face[]; featured?: boolean }) {
  if (!faces.length) return null;
  return (
    <ul className={featured ? "featured" : undefined}>
      {faces.map((face, i) => {
        const picture = pictureFaceOf(face);
        return <FaceWork key={face.code} face={face}
          art={featured && i === 0 ? fullCardFace(picture, { priority: true }) : cardFace(picture, { whole: true })}
          credit={<span>設計：<DesignerCredit credit={face.credit} designer={face.designer} /></span>} />;
      })}
    </ul>
  );
}

/** The two ways to start for whoever wants to design a face, folded beside the title. */
function DesignEntry({ testLog }: { testLog: boolean }) {
  const { signUp, trial } = studioLinks(testLog);
  return (
    <details className="design-entry">
      <summary>我也想設計卡面</summary>
      <div className="ways">
        <section>
          <h2><a href={trial}>試作卡面</a></h2>
          <p>不用登入，也不用先取得島民證明，就能用自己的圖預覽卡面。</p>
          <p>圖檔只在你的瀏覽器中使用，不會傳送到伺服器。離開試作頁後不會留下草稿。</p>
          <p>試作不是投稿。要投稿，請先註冊設計師帳號，再另行上傳圖檔。</p>
        </section>
        <section>
          <h2><a href={signUp}>註冊設計師帳號</a></h2>
          <p>準備好投稿時，可以直接註冊，不用先試作。不需要邀請，也不用提供作品集，只要有一個列在有效島民證明上的 Threads 帳號，就能註冊。</p>
          <ol>
            <li>填寫 Email 和這個 Threads 帳號，再輸入寄到 Email 的驗證碼。</li>
            <li>登入後，頁面會顯示一次性代碼。請用這個 Threads 帳號，把代碼私訊給 @iamreal.tw。</li>
            <li>我們核對帳號和代碼後，你就能上傳卡面。我們會逐件審核作品，通過後才上架。</li>
          </ol>
        </section>
      </div>
    </details>
  );
}

export async function browseFacesPage({ faces, row, categories }: Pick<FacesNow, "faces" | "row" | "categories">, topic: string | null, testLog: boolean): Promise<Document> {
  const byCode = new Map(faces.map(face => [face.code, face]));
  const limited = faces.filter(face => face.maxOrdinal !== undefined).map(face => face.code);
  const topics = [
    { code: "local:limited", name: "限定", faces: limited },
    ...categories.filter(category => mayOpenTopic(category.code)),
  ].filter(category => category.faces.some(code => byCode.has(code)));
  const newest = byNumber(faces, () => 0);
  const selected = new Set(topics.find(category => category.code === topic)?.faces);
  const split = topic === null ? 5 : 0;
  const first = [...new Set(row)].filter(code => byCode.has(code)).slice(0, split);
  const order = topic === null ? [...new Set([...first, ...newest])] : newest.filter(code => selected.has(code));
  const works = order.map(code => byCode.get(code)!);
  const title = "瀏覽卡面";
  const content = await fromReact(
    <>
      <div className="title-row"><h1>{title}</h1><DesignEntry testLog={testLog} /></div>
      <nav aria-label="卡面題材">
        <a aria-current={topic === null ? "page" : undefined} href="/faces">全部</a>
        {topics.map(({ code, name }) => (
          <a key={code} aria-current={topic === code ? "page" : undefined} href={`/faces?topic=${code}`}>{name}</a>
        ))}
        <span>{thousands(works.length)} 張卡面</span>
      </nav>
      {works.length === 0 && <p>{topic === null ? "目前沒有可供瀏覽的卡面。" : "這個題材目前沒有可供瀏覽的卡面。"}</p>}
      <Gallery faces={works.slice(0, split)} featured />
      <Gallery faces={works.slice(split)} />
    </>,
  );
  return { title, kind: "browse-faces", content };
}
