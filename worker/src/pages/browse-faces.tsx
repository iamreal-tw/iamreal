// The public gallery (design/copy/browse-faces.md). The row changes the
// order of the first five works only, never the contents of the gallery.
import { type Face, type FacesNow, byNumber } from "../face-list.ts";
import { mayOpenTopic } from "../studio-topics.ts";
import { DesignerCredit } from "./face-credit.tsx";
import { facePagePath } from "./face-links.ts";
import { thousands } from "./html.ts";
import type { Document } from "./layout.ts";
import { cardFace, fullCardFace, pictureFaceOf } from "./proof-card.ts";
import { fromReact, raw } from "./react.ts";

function Gallery({ faces, featured = false }: { faces: readonly Face[]; featured?: boolean }) {
  if (!faces.length) return null;
  return (
    <ul className={featured ? "featured" : undefined}>
      {faces.map((face, i) => {
        const picture = pictureFaceOf(face);
        return <li key={face.code}>
          <div className="art">
            {raw(featured && i === 0 ? fullCardFace(picture, { priority: true }) : cardFace(picture, { whole: true }))}
          </div>
          <div className="caption">
            <a href={facePagePath(face.code)}>{face.name}</a>
            <span>設計：<DesignerCredit credit={face.credit} designer={face.designer} /></span>
            {face.maxOrdinal !== undefined && <small>前 {thousands(face.maxOrdinal)} 張限定</small>}
          </div>
        </li>;
      })}
    </ul>
  );
}

export async function browseFacesPage({ faces, row, categories }: Pick<FacesNow, "faces" | "row" | "categories">, topic: string | null): Promise<Document> {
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
      <h1>{title}</h1>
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
