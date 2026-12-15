// Arrange mode in the designer’s works management (design/copy/studio.md).
import { Button } from "iamreal-ui/button.tsx";
import { html } from "../../worker/src/pages/html.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import { THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from "../../worker/src/face-list.ts";
import type { Account, Listed } from "./account.ts";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";
import { filterOf, wallQuery } from "./work-pages.ts";
import { nameOf } from "./work-editor.tsx";
import type { Work } from "./work.ts";
import { deskNavigation } from "./desk.tsx";

/** A face in the order: its code, whether the public page shows it now, and the studio's work of it, if the studio has one. */
export interface OrderItem {
  readonly code: string;
  readonly shown: boolean;
  readonly work: Work | null;
}

/** How a move is asked for: the face's code, and which way. */
export type Move = `${string} ${"up" | "down"}`;

/** What the page says above the list: moved and not saved; not saved, as the order or the works changed; not saved, as the back end did not answer. */
export type OrderNote = "moved" | "stale" | "unavailable";

export const ARRANGE_TITLE = "排列公開作品";
const UNSAVED = "還沒儲存。";

export function arrangeAddress(state: string | null): string {
  const query = wallQuery(state);
  return query ? `/${query}&arrange` : "/?arrange";
}

export function orderReturnAddress(state: string | null, result: "saved" | "cancelled"): string {
  return `/?state=${filterOf(state)}&order=${result}`;
}

function OrderCancel({ state }: { state: string | null }) {
  return <a href={orderReturnAddress(state, "cancelled")} className="inline-flex min-h-(--min-target) min-w-(--min-target) items-center">取消</a>;
}

export function OrderSaved({ publicPage }: { publicPage?: string }) {
  return <p role="status">已儲存順序。{publicPage ? <>{" "}<a href={publicPage}>查看公開的設計師頁面</a></> : null}</p>;
}

const NOTES: Readonly<Record<Exclude<OrderNote, "moved">, string>> = {
  stale: "順序沒有儲存：你排列的時候，作品或順序有了變動。以下是目前的順序，請再排一次。",
  unavailable: "目前無法儲存順序，請稍後再試。",
};

/** `order` moved by `move`, if it names a face of it that can go that way; null if it does not. */
export function moved(order: readonly string[], move: string): string[] | null {
  const [code, way] = move.split(" ");
  const from = order.indexOf(code ?? "");
  const to = way === "up" ? from - 1 : way === "down" ? from + 1 : -1;
  if (from < 0 || to < 0 || to >= order.length) return null;
  const result = [...order];
  [result[from], result[to]] = [result[to]!, result[from]!];
  return result;
}

const thumbnail = (work: Work | null) => work === null ? null
  : raw(html`<img src="/works/${work.id}/thumbnail.png" alt="" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}" loading="lazy" draggable="false" class="h-auto w-26 max-narrow:w-16 flex-none rounded-md">`);

/** The button that moves one face, with the focus if it is the one that was pressed (or the other of the face's, if that one is gone). */
function MoveButton({ code, name, way, focus, hidden }: { code: string; name: string; way: "up" | "down"; focus: boolean; hidden: boolean }) {
  const label = way === "up" ? "往上" : "往下";
  return <Button type="submit" variant="outline" size="sm" name="move" value={`${code} ${way}`} aria-label={`${label}：${name}`} autoFocus={focus} data-move={way} hidden={hidden} className="min-h-(--min-target)">{label}</Button>;
}

function OrderForm({ items, previous, note, focus, state }: { items: readonly OrderItem[]; previous: readonly string[]; note: OrderNote | null; focus: Move | null; state: string | null }) {
  const [focusCode, focusWay] = focus?.split(" ") ?? [];
  return <form method="post" action={arrangeAddress(state)} data-order-form>
    {previous.map((code) => <input key={code} type="hidden" name="previous" value={code} />)}
    <ol data-order-list className="m-0 mt-6 list-none border-t border-line p-0">
      {items.map(({ code, shown, work }, index) => {
        const name = work === null ? code : nameOf(work);
        const up = index > 0;
        const down = index < items.length - 1;
        const focused = (way: "up" | "down") => code === focusCode && (focusWay === way || (way === "up" ? !down : !up));
        return <li key={code} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
          <input type="hidden" name="face" value={code} />
          {shown ? null : <input type="hidden" name="hidden" value={code} />}
          <span data-position className="w-6 flex-none text-right tabular-nums">{String(index + 1)}</span>
          {thumbnail(work)}
          <div className="min-w-20 flex-1 wrap-anywhere">
            <p className="m-0 font-bold">{name}</p>
            {shown ? null : <p className="note m-0 mt-1">不在設計師頁面和卡面頁的推薦中顯示，排列的位置會保留。</p>}
          </div>
          {items.length > 1 ? <div className="ml-auto flex flex-none flex-wrap justify-end gap-2">
            <MoveButton code={code} name={name} way="up" focus={up && focused("up")} hidden={!up} />
            <MoveButton code={code} name={name} way="down" focus={down && focused("down")} hidden={!down} />
          </div> : null}
        </li>;
      })}
    </ol>
    <p role="status" data-order-unsaved={UNSAVED}>{note === "moved" ? UNSAVED : null}</p>
    <p className="mt-6 flex flex-wrap items-center gap-4">
      <Button type="submit" name="save" value="yes" className="min-h-(--min-target)">儲存順序</Button>
      <OrderCancel state={state} />
    </p>
  </form>;
}

/**
 * The page. `items` null: the order could not be read. `previous` is the
 * order as it was read, which a save is made of; `items` is the order on
 * the page, moved or not.
 */
export async function orderPage(
  setting: StudioSetting, account: Account | Listed,
  { items, previous, state, note = null, focus = null }: { items: readonly OrderItem[] | null; previous: readonly string[]; state: string | null; note?: OrderNote | null; focus?: Move | null },
): Promise<string> {
  const designer = "designer" in account ? account.designer : undefined;
  const publicPage = designer && items?.some((item) => item.shown) ? new URL(`designers/${designer}`, `https://${setting.site}/`).href : undefined;
  const body = await fromReact(
    <div className="wall">
      <header>
        <h2>{ARRANGE_TITLE}</h2>
        <p className="note">設計師頁面照這個順序列出你的作品，卡面頁推薦你的其他作品時也照這個順序。分享設計師頁面時，連結預覽圖會使用設計師頁面上排在最前面的作品。新上架的作品會排在最後。</p>
      </header>
      {items !== null && (note === "stale" || note === "unavailable") ? <p className="problem" role="alert">{NOTES[note]}</p> : null}
      {items === null ? <p className="problem" role="alert">目前無法讀取作品的順序，請稍後再試。</p>
        : items.length === 0 ? <p>還沒有上架過的作品。</p>
        : <OrderForm items={items} previous={previous} note={note} focus={focus} state={state} />}
      {!items?.length ? <OrderCancel state={state} /> : null}
    </div>
  );
  return page(setting, ARRANGE_TITLE, body, { desk: await deskNavigation(setting.host, account, "/", { publicPage }) });
}
